import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { BACKEND_PORT } from '../../playwright.config'

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
const BACKEND_DIR = resolve(process.cwd(), '../backend')
const BACKEND_PORT_CHECK_TIMEOUT_MS = 2_000
const SAMPLE_RATE = 44100
const WAV_HEADER_BYTES = 44
const WAV_FORMAT_CHUNK_BYTES = 16
const BITS_PER_SAMPLE = 16
const BYTES_PER_SAMPLE = BITS_PER_SAMPLE / 8
const MIDI_TICKS_PER_BEAT = 480
const MIDI_VELOCITY = 90
const MIDI_TEMPO_US = 500_000
const SECONDS_PER_MINUTE = 60
const DEFAULT_AUDIO_DURATION_SECONDS = 2
export const PLAYBACK_SPEED_LABELS = {
  '0.5': '50%',
  '0.65': '65%',
  '0.8': '80%',
  '1': '100%',
} as const
const DEFAULT_AUDIO_FREQUENCY_HZ = 220
const FIXTURE_AUDIO_NAME = 'riff.wav'
const DRAFT_DATABASE_NAME = 'rifftrace-import-draft'
const DRAFT_STORE_NAME = 'importDraft'

export interface PersistedImportDraftSnapshot {
  metadata: Record<string, unknown> | null
  hasAudioFile: boolean
  hasTabFile: boolean
}

export async function readPersistedImportDraft(
  page: Page,
): Promise<PersistedImportDraftSnapshot> {
  return page.evaluate(async ({ databaseName, storeName }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName)
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const transaction = database.transaction(storeName, 'readonly')
      const store = transaction.objectStore(storeName)
      const metadataRequest = store.get('metadata')
      const filesRequest = store.get('files')
      const metadataRaw = await new Promise<unknown>((resolve, reject) => {
        metadataRequest.onsuccess = () => resolve(metadataRequest.result)
        metadataRequest.onerror = () => reject(metadataRequest.error)
      })
      const filesRaw = await new Promise<unknown>((resolve, reject) => {
        filesRequest.onsuccess = () => resolve(filesRequest.result)
        filesRequest.onerror = () => reject(filesRequest.error)
      })
      const metadata = typeof metadataRaw === 'string'
        ? JSON.parse(metadataRaw) as Record<string, unknown>
        : null
      const files = typeof filesRaw === 'object' && filesRaw !== null
        ? filesRaw as { audioFile?: unknown; tabFile?: unknown }
        : null
      return {
        metadata,
        hasAudioFile: Boolean(files?.audioFile),
        hasTabFile: Boolean(files?.tabFile),
      }
    } finally {
      database.close()
    }
  }, { databaseName: DRAFT_DATABASE_NAME, storeName: DRAFT_STORE_NAME })
}

export function makeWavBuffer(durationSeconds: number, frequency: number): Buffer {
  const frameCount = Math.floor(SAMPLE_RATE * durationSeconds)
  const dataSize = frameCount * BYTES_PER_SAMPLE
  const buffer = Buffer.alloc(WAV_HEADER_BYTES + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(WAV_FORMAT_CHUNK_BYTES, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(SAMPLE_RATE, 24)
  buffer.writeUInt32LE(SAMPLE_RATE * BYTES_PER_SAMPLE, 28)
  buffer.writeUInt16LE(BYTES_PER_SAMPLE, 32)
  buffer.writeUInt16LE(BITS_PER_SAMPLE, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let index = 0; index < frameCount; index += 1) {
    const sample = Math.round(
      12000 * Math.sin((2 * Math.PI * frequency * index) / SAMPLE_RATE),
    )
    buffer.writeInt16LE(sample, WAV_HEADER_BYTES + index * BYTES_PER_SAMPLE)
  }
  return buffer
}

function midiTrackChunk(events: number[]): Buffer {
  const header = Buffer.from('MTrk')
  const length = Buffer.alloc(4)
  const body = Buffer.from(events)
  length.writeUInt32BE(body.length, 0)
  return Buffer.concat([header, length, body])
}

function midiHeader(format: number, trackCount: number): Buffer {
  const header = Buffer.alloc(14)
  header.write('MThd', 0)
  header.writeUInt32BE(6, 4)
  header.writeUInt16BE(format, 8)
  header.writeUInt16BE(trackCount, 10)
  header.writeUInt16BE(MIDI_TICKS_PER_BEAT, 12)
  return header
}

export function makeMidiBuffer(notes: number[] = [64, 60]): Buffer {
  const tempoHigh = (MIDI_TEMPO_US >> 16) & 0xff
  const tempoMid = (MIDI_TEMPO_US >> 8) & 0xff
  const tempoLow = MIDI_TEMPO_US & 0xff
  const conductorTrack = midiTrackChunk([
    0x00,
    0xff,
    0x51,
    0x03,
    tempoHigh,
    tempoMid,
    tempoLow,
    0x00,
    0xff,
    0x2f,
    0x00,
  ])
  const noteEvents: number[] = []
  for (const note of notes) {
    noteEvents.push(
      0x00,
      0x90,
      note,
      MIDI_VELOCITY,
      0x83,
      0x60,
      0x80,
      note,
      0,
    )
  }
  noteEvents.push(0x00, 0xff, 0x2f, 0x00)
  const noteTrack = midiTrackChunk(noteEvents)
  return Buffer.concat([midiHeader(1, 2), conductorTrack, noteTrack])
}

export function gpFixture(name: string): string {
  return fileURLToPath(new URL(`../fixtures/guitar-pro/${name}`, import.meta.url))
}

export async function openImportDialog(
  page: Page,
  name: string,
  audioDurationSeconds: number = DEFAULT_AUDIO_DURATION_SECONDS,
): Promise<void> {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill(name)
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(audioDurationSeconds, DEFAULT_AUDIO_FREQUENCY_HZ),
  })
}

export async function importGuitarProProject(
  page: Page,
  name: string,
  fixtureName: string,
  audioDurationSeconds: number = DEFAULT_AUDIO_DURATION_SECONDS,
): Promise<void> {
  await openImportDialog(page, name, audioDurationSeconds)
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture(fixtureName))
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-gp-preview')).toBeVisible()
  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
}

export async function openStudioProject(page: Page, projectName: string): Promise<void> {
  await page.locator('[data-project-id]').filter({ hasText: projectName }).first().click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-loading')).toHaveCount(0)
}

export async function readRenderedScoreSurfaceWidth(page: Page): Promise<number> {
  return page.getByTestId('studio-score-renderer').evaluate((element) => {
    const surface = element.querySelector<SVGSVGElement>('.at-surface')
    return surface?.getBoundingClientRect().width ?? 0
  })
}

export async function importAndOpenStudioProject(
  page: Page,
  name: string,
  fixtureName: string,
  audioDurationSeconds: number = DEFAULT_AUDIO_DURATION_SECONDS,
): Promise<string> {
  await importGuitarProProject(page, name, fixtureName, audioDurationSeconds)
  const projectId = await page
    .locator('[data-project-id]')
    .filter({ hasText: name })
    .first()
    .getAttribute('data-project-id')
  if (!projectId) throw new Error(`Missing project ID for ${name}`)
  await openStudioProject(page, name)
  return projectId
}

export interface PracticeAlignmentSnapshot {
  anchorRevision: number
  tempoScale: { numerator: number; denominator: number }
  anchors: Array<{
    scoreBeat: { numerator: number; denominator: number }
    sourceSeconds: number
  }>
}

export interface PracticeProjectSnapshot {
  name: string
  createdAt: string
  updatedAt: string
  sourceAudio: { originalFilename: string; durationSec: number }
  importedTab: {
    originalFilename: string
    sourceSha256: string
    activeTrackId: string
    measures: Array<{ startBeat: { numerator: number; denominator: number } }>
  }
  alignment: PracticeAlignmentSnapshot
}

const SYNC_PIN_WAVEFORM_FRACTION = 0.1

export async function importMidiAndOpenStudioProject(
  page: Page,
  name: string,
  notes: number[],
  audioDurationSeconds: number = DEFAULT_AUDIO_DURATION_SECONDS,
): Promise<string> {
  await openImportDialog(page, name, audioDurationSeconds)
  await page.getByTestId('import-tab-input').setInputFiles({
    name: 'riff.mid',
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(notes),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  const projectId = await page
    .locator('[data-project-id]')
    .filter({ hasText: name })
    .first()
    .getAttribute('data-project-id')
  if (!projectId) throw new Error(`Missing project ID for ${name}`)
  await openStudioProject(page, name)
  return projectId
}

export async function pinAndSaveSyncAlignment(page: Page): Promise<void> {
  await seekStudioWaveform(page, SYNC_PIN_WAVEFORM_FRACTION)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  await page.getByTestId('studio-sync-save').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Pinned')
  await expectStudioSourceConsistent(page)
}

export async function fetchPracticeProjectSnapshot(
  page: Page,
  projectId: string,
): Promise<PracticeProjectSnapshot> {
  const response = await page.request.get(`${BACKEND_URL}/api/v2/projects/${projectId}`)
  expect(response.ok()).toBe(true)
  return (await response.json()) as PracticeProjectSnapshot
}

export async function selectPlaybackSpeed(
  page: Page,
  value: keyof typeof PLAYBACK_SPEED_LABELS,
): Promise<void> {
  await page.getByTestId('studio-speed-trigger').click()
  const popover = page.getByTestId('studio-speed-popover')
  await expect(popover).toBeVisible()
  await page.getByTestId(`studio-speed-option-${value}`).click()
  await expect(popover).toHaveCount(0)
  await expect(page.getByTestId('studio-speed-trigger')).toContainText(
    PLAYBACK_SPEED_LABELS[value],
  )
}

export async function seekStudioWaveform(page: Page, fraction: number): Promise<void> {
  const waveform = page.getByTestId('studio-waveform')
  const box = await waveform.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.click(box!.x + box!.width * fraction, box!.y + box!.height / 2)
}

export async function readStudioSourceSeconds(page: Page): Promise<number> {
  const text = (await page.getByTestId('studio-source-time').textContent()) ?? '0:00.00'
  return parseStudioClock(text)
}

function parseStudioClock(text: string): number {
  const [minutes, seconds] = text.trim().split(':')
  return Number(minutes) * SECONDS_PER_MINUTE + Number(seconds)
}

export async function expectStudioSourceConsistent(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const sourceClock = ((await page.getByTestId('studio-source-time').textContent()) ?? '').trim()
      const transportClock = (
        (await page.getByTestId('studio-transport-source-time').textContent()) ?? ''
      ).trim()
      const scoreSelection = (
        (await page.getByTestId('studio-score-selection').textContent()) ?? ''
      ).trim()
      const durationText = (
        (await page.getByTestId('studio-audio-duration').textContent()) ?? ''
      ).trim()
      const waveform = page.getByTestId('studio-waveform')
      const waveformValueText = (await waveform.getAttribute('aria-valuetext')) ?? ''
      const waveformValueNow = Number(await waveform.getAttribute('aria-valuenow'))
      const sourceSeconds = parseStudioClock(sourceClock)
      const transportSeconds = parseStudioClock(transportClock)
      const durationSeconds = Number.parseFloat(durationText)
      const playheadPercent = await page
        .getByTestId('studio-waveform-playhead')
        .evaluate((element) => Number.parseFloat((element as HTMLElement).style.left))
      const expectedPercent =
        durationSeconds > 0
          ? Math.min(100, Math.max(0, (waveformValueNow / durationSeconds) * 100))
          : 0

      return (
        Math.abs(transportSeconds - sourceSeconds) <= 0.011 &&
        Math.abs(waveformValueNow - sourceSeconds) <= 0.011 &&
        waveformValueText.includes(`${sourceClock} Source Time`) &&
        waveformValueText.includes(scoreSelection) &&
        durationSeconds > 0 &&
        Math.abs(playheadPercent - expectedPercent) <= 0.05
      )
    })
    .toBe(true)
}

export async function deleteProjectFromLibrary(page: Page, name: string): Promise<void> {
  const card = page.locator('[data-project-id]').filter({ hasText: name }).first()
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  await page.getByTestId(`project-actions-${projectId}`).click()
  await page.getByTestId(`delete-project-${projectId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.locator(`[data-project-id="${projectId}"]`)).toHaveCount(0)
}

function assertBackendPortAvailable(): void {
  const script = [
    "const net = require('node:net')",
    'const server = net.createServer()',
    'server.once("error", () => process.exit(1))',
    `server.listen(${BACKEND_PORT}, "127.0.0.1", () => server.close(() => process.exit(0)))`,
  ].join(';')
  const result = spawnSync(process.execPath, ['-e', script], {
    timeout: BACKEND_PORT_CHECK_TIMEOUT_MS,
  })
  if (result.status !== 0) {
    throw new Error(`Port ${BACKEND_PORT} is already in use`)
  }
}

export function startBackend(dataDir: string): ChildProcess {
  assertBackendPortAvailable()
  const child = spawn(
    'uv',
    ['run', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
    {
      cwd: BACKEND_DIR,
      env: { ...process.env, RIFFTRACE_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  child.stderr?.on('data', (chunk: Buffer) => {
    if (process.env.CI) process.stderr.write(chunk)
  })
  return child
}

export async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 30_000
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BACKEND_URL}/api/health`)
      if (response.ok) return
    } catch (error) {
      lastError = error
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200))
  }
  throw new Error(`Backend did not become healthy: ${String(lastError)}`)
}

export async function stopBackend(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  child.kill('SIGTERM')
  const exited = once(child, 'exit')
  const timeout = new Promise((resolvePromise) => setTimeout(resolvePromise, 5_000))
  await Promise.race([exited, timeout])
  if (child.exitCode === null) {
    child.kill('SIGKILL')
    await once(child, 'exit')
  }
}

export interface TestBackend {
  backend: ChildProcess
  dataDir: string
}

export async function startTestBackend(): Promise<TestBackend> {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-'))
  const backend = startBackend(dataDir)
  await waitForHealth()
  return { backend, dataDir }
}

export async function stopTestBackend({ backend, dataDir }: TestBackend): Promise<void> {
  await stopBackend(backend)
  rmSync(dataDir, { recursive: true, force: true })
}

const FIELD_DESK_TOKENS = {
  canvas: '--rt-surface-canvas',
  surfaceDefault: '--rt-surface-default',
  surfaceOverlay: '--rt-surface-overlay',
  surfaceRaised: '--rt-surface-raised',
  surfaceSunken: '--rt-surface-sunken',
  borderDefault: '--rt-border-default',
  textMuted: '--rt-text-muted',
  accent: '--rt-accent',
  accentFill: '--rt-accent-fill',
  accentFillHover: '--rt-accent-fill-hover',
  onAccent: '--rt-on-accent',
  focus: '--rt-focus',
  focusOnHardware: '--rt-focus-on-hardware',
  hardware: '--rt-surface-hardware',
  hardwareRaised: '--rt-surface-hardware-raised',
  hardwareOverlay: '--rt-surface-hardware-overlay',
  borderHardware: '--rt-border-hardware',
  borderHardwareSubtle: '--rt-border-hardware-subtle',
  textOnHardware: '--rt-text-on-hardware',
  textOnHardwareMuted: '--rt-text-on-hardware-muted',
  scoreSurface: '--rt-score-surface',
  scoreInk: '--rt-score-ink',
  scoreLine: '--rt-score-line',
  scoreCursor: '--rt-score-cursor',
  flagOutBase: '--rt-flag-out-base',
  flagOutText: '--rt-flag-out-text',
  fontUi: '--rt-font-ui',
  fontMono: '--rt-font-mono',
  radiusXs: '--rt-radius-xs',
  radiusSm: '--rt-radius-sm',
  radiusMd: '--rt-radius-md',
  radiusLg: '--rt-radius-lg',
  space1: '--rt-space-1',
  space2: '--rt-space-2',
  space3: '--rt-space-3',
  space4: '--rt-space-4',
  space6: '--rt-space-6',
  space8: '--rt-space-8',
  space12: '--rt-space-12',
  motionFast: '--rt-motion-fast',
  motionCollapse: '--rt-motion-collapse',
} as const

export type FieldDeskTokenName = keyof typeof FIELD_DESK_TOKENS

export async function readFieldDeskTokens(
  page: Page,
): Promise<Record<FieldDeskTokenName, string>> {
  return page.evaluate((tokenMap) => {
    const rootStyle = getComputedStyle(document.documentElement)
    const entries = Object.entries(tokenMap).map(([key, cssName]) => [
      key,
      rootStyle.getPropertyValue(cssName).trim().toLowerCase(),
    ])
    return Object.fromEntries(entries) as Record<string, string>
  }, FIELD_DESK_TOKENS) as Promise<Record<FieldDeskTokenName, string>>
}

export async function expectFieldDeskChromeAbsent(page: Page): Promise<void> {
  await expect(page.locator('#pdock, .pdock')).toHaveCount(0)
  await expect(page.locator('#pdock-tabs, #pdock-state, #pdock-motion, #pdock-params')).toHaveCount(0)
  await expect(page.locator('#ptoast, .p-toast')).toHaveCount(0)
  await expect(
    page.locator(
      '[data-variant], [data-action="prev-variant"], [data-action="next-variant"], [data-action="toggle-motion"]',
    ),
  ).toHaveCount(0)
  await expect(page.getByLabel('Variant preview controls')).toHaveCount(0)
  await expect(page.getByLabel('Project preview controls')).toHaveCount(0)
  await expect(page.getByLabel('Library variants')).toHaveCount(0)
  await expect(page.getByLabel('Project variants')).toHaveCount(0)
  await expect(page.locator('svg use')).toHaveCount(0)
  for (const text of [
    'Project studies',
    'Library studies',
    'Motion on',
    '1–5 switch · T theme',
    'Midnight Riff — Take 04',
    'Slow Burn Verse',
    'Clean Bridge Study',
    'DADGAD Drone',
    'Row density',
    'Hardware detail',
  ]) {
    await expect(page.locator('body')).not.toContainText(text)
  }
}

export function cssHexToRgb(hex: string): string {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16))
  return `rgb(${channels.join(', ')})`
}

export function parseCssTimeToMs(value: string): number {
  const trimmed = value.trim()
  if (trimmed.endsWith('ms')) return Number.parseFloat(trimmed)
  if (trimmed.endsWith('s')) return Number.parseFloat(trimmed) * 1000
  return 0
}

export function trackProjectMutations(page: Page): string[] {
  const mutations: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.includes('/api/v2/')) return
    const method = request.method()
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push(`${method} ${url}`)
    }
  })
  return mutations
}

export async function expectStudioNotDirty(page: Page): Promise<void> {
  // Alignment is clean; session-only transport controls never dirty Sync Map.
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
}
