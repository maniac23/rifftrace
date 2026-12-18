import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { BACKEND_PORT } from '../../playwright.config'
import type { Flag, Note, Project } from '../../app/lib/schemas'

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
export const SCORE_SURFACE_SELECTOR = '.at-surface'
export const SCORE_SVG_SELECTOR = '.at-surface-svg'
const BACKEND_DIR = resolve(process.cwd(), '../backend')
const BACKEND_PORT_CHECK_TIMEOUT_MS = 2_000
const DEFAULT_FIXTURE_FREQUENCY_HZ = 220
const FIXTURE_DURATION_SECONDS = 4
const SCORE_RENDER_TIMEOUT_MS = 30_000
const MIN_SCORE_SURFACE_WIDTH_PX = 120
const MIN_SCORE_PATH_COUNT = 10
const MINIMUM_POINTER_TARGET_PX = 24
const SCORE_LOADING_TEXT = 'Engraving tablature…'
const SCORE_STABLE_MARKUP_MIN_LENGTH = 200
const SCORE_STABLE_SAMPLE_DELAY_MS = 100
const INTERACTIVE_CONTROL_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[role="button"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

export function makeWavBuffer(durationSeconds: number, frequency: number): Buffer {
  const sampleRate = 44100
  const frameCount = Math.floor(sampleRate * durationSeconds)
  const dataSize = frameCount * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let index = 0; index < frameCount; index += 1) {
    const sample = Math.round(12000 * Math.sin((2 * Math.PI * frequency * index) / sampleRate))
    buffer.writeInt16LE(sample, 44 + index * 2)
  }
  return buffer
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
  if (result.error) {
    throw new Error(
      `Unable to verify backend port ${BACKEND_PORT}: ${result.error.message}`,
    )
  }
  if (result.status !== 0) {
    throw new Error(
      `Backend port ${BACKEND_PORT} is already in use. Stop the stale process before running e2e tests ` +
        `(for example: lsof -ti tcp:${BACKEND_PORT} -sTCP:LISTEN | xargs kill).`,
    )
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

export async function uploadFixture(
  page: Page,
  name: string,
  frequency = DEFAULT_FIXTURE_FREQUENCY_HZ,
): Promise<void> {
  await page.goto('/')
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(FIXTURE_DURATION_SECONDS, frequency),
  })
  await expect(page.getByTestId('editor-title')).toHaveText(name.replace(/\.wav$/, ''), {
    timeout: 30_000,
  })
}

export async function writePatchedProject(
  page: Page,
  dataDir: string,
  projectId: string,
  patch: Partial<Project>,
): Promise<Project> {
  const storedProject = (await (
    await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  ).json()) as Project
  const project: Project = { ...storedProject, ...patch }
  writeFileSync(
    join(dataDir, 'projects', projectId, 'project.json'),
    JSON.stringify(project, null, 2),
  )
  return project
}

export async function openProjectFromLibrary(page: Page, projectId: string): Promise<void> {
  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('editor-title')).toBeVisible()
}

export type ProjectNoteSeed = Pick<Note, 'pitch' | 'startBeat' | 'durationBeats'> & {
  position?: Pick<NonNullable<Note['position']>, 'string' | 'fret'> & { locked?: boolean }
}

export async function replaceProjectNotes(
  page: Page,
  projectId: string,
  notes: ProjectNoteSeed[],
): Promise<Project> {
  const initialResponse = await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  expect(initialResponse.ok()).toBe(true)
  const initialProject = (await initialResponse.json()) as Project
  for (const existingNote of initialProject.notes) {
    const deleteResponse = await page.request.delete(
      `${BACKEND_URL}/api/projects/${projectId}/notes/${existingNote.id}`,
    )
    expect(deleteResponse.ok()).toBe(true)
  }

  for (const note of notes) {
    const createResponse = await page.request.post(
      `${BACKEND_URL}/api/projects/${projectId}/notes`,
      { data: note },
    )
    expect(createResponse.ok()).toBe(true)
  }

  const updatedResponse = await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  expect(updatedResponse.ok()).toBe(true)
  return (await updatedResponse.json()) as Project
}

export async function openProjectInEditorWithPatch(
  page: Page,
  patch: Partial<Project>,
): Promise<{ projectId: string; project: Project }> {
  const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
  const summaries = (await summariesResponse.json()) as Array<{ id: string }>
  const projectId = summaries[0]?.id
  if (!projectId) throw new Error('No project available to open in the editor')

  const storedProject = (await (
    await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  ).json()) as Project
  const project: Project = { ...storedProject, ...patch }

  await page.route(`**/api/projects/${projectId}`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(project),
    })
  })

  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('editor-title')).toHaveText(project.title)
  return { projectId, project }
}

export function flagBadge(scope: Locator, flag: Flag): Locator {
  return scope.locator(`[data-testid="flag-badge"][data-flag="${flag}"]`)
}

export function flagSummaryItem(scope: Locator, flag: Flag): Locator {
  return scope.locator(`[data-testid="flag-summary-item"][data-flag="${flag}"]`)
}

export async function expectMinimumPointerTargets(scope: Locator): Promise<void> {
  const controls = scope.locator(INTERACTIVE_CONTROL_SELECTOR)
  const controlCount = await controls.count()
  for (let index = 0; index < controlCount; index += 1) {
    const control = controls.nth(index)
    if (!(await control.isVisible())) continue
    const box = await control.boundingBox()
    if (!box) continue
    const ariaLabel = (await control.getAttribute('aria-label'))?.trim()
    const textContent = (await control.textContent())?.trim()
    const label = ariaLabel || textContent || `control ${index}`
    expect(
      box.width,
      `Pointer target width for ${label} is below ${MINIMUM_POINTER_TARGET_PX}px`,
    ).toBeGreaterThanOrEqual(MINIMUM_POINTER_TARGET_PX)
    expect(
      box.height,
      `Pointer target height for ${label} is below ${MINIMUM_POINTER_TARGET_PX}px`,
    ).toBeGreaterThanOrEqual(MINIMUM_POINTER_TARGET_PX)
  }
}

// alphaTab 1.9 renders a `.at-surface` wrapper div with `.at-surface-svg` children; no `.at-viewport`.
export async function waitForScoreRendered(
  viewport: Locator,
  minPathCount = MIN_SCORE_PATH_COUNT,
): Promise<Locator> {
  const scoreSurface = viewport.locator(SCORE_SURFACE_SELECTOR)
  await expect(viewport).toBeVisible()
  await expect(scoreSurface).toBeVisible({ timeout: SCORE_RENDER_TIMEOUT_MS })
  await expect
    .poll(async () => (await scoreSurface.boundingBox())?.width ?? 0, {
      timeout: SCORE_RENDER_TIMEOUT_MS,
    })
    .toBeGreaterThan(MIN_SCORE_SURFACE_WIDTH_PX)
  await expect(viewport.getByText(SCORE_LOADING_TEXT)).toHaveCount(0, {
    timeout: SCORE_RENDER_TIMEOUT_MS,
  })
  await expect
    .poll(async () => viewport.locator('path').count(), { timeout: SCORE_RENDER_TIMEOUT_MS })
    .toBeGreaterThan(minPathCount)
  return scoreSurface
}

export async function waitForPrintPreviewRendered(
  page: Page,
  minPathCount = 1,
): Promise<Locator> {
  const scoreSurface = page.locator(SCORE_SURFACE_SELECTOR)
  await expect(scoreSurface).toBeVisible({ timeout: SCORE_RENDER_TIMEOUT_MS })
  await expect
    .poll(async () => (await scoreSurface.boundingBox())?.width ?? 0, {
      timeout: SCORE_RENDER_TIMEOUT_MS,
    })
    .toBeGreaterThan(MIN_SCORE_SURFACE_WIDTH_PX)
  await expect
    .poll(async () => scoreSurface.locator('path').count(), {
      timeout: SCORE_RENDER_TIMEOUT_MS,
    })
    .toBeGreaterThan(minPathCount)
  return scoreSurface
}

export async function scoreMarkup(viewport: Locator): Promise<string> {
  const surface = viewport.locator(SCORE_SURFACE_SELECTOR)
  if ((await surface.count()) === 0) return ''
  try {
    return await surface.evaluate((element) => element.innerHTML)
  } catch {
    return ''
  }
}

export async function expectScoreRefreshed(
  viewport: Locator,
  previous: string,
  minPathCount = 1,
): Promise<string> {
  let stableMarkup = ''
  await expect
    .poll(
      async () => {
        // Require the rendered markup to be non-trivial and unchanged across two samples
        // so a half-finished alphaTab re-render is not mistaken for the refreshed score.
        const first = await scoreMarkup(viewport)
        await new Promise((resolvePromise) =>
          setTimeout(resolvePromise, SCORE_STABLE_SAMPLE_DELAY_MS),
        )
        const second = await scoreMarkup(viewport)
        if (
          !first ||
          first !== second ||
          first === previous ||
          first.length < SCORE_STABLE_MARKUP_MIN_LENGTH
        ) {
          return false
        }
        stableMarkup = second
        return true
      },
      { timeout: SCORE_RENDER_TIMEOUT_MS, intervals: [SCORE_STABLE_SAMPLE_DELAY_MS] },
    )
    .toBe(true)
  await waitForScoreRendered(viewport, minPathCount)
  const next = await scoreMarkup(viewport)
  expect(next).toBe(stableMarkup)
  expect(next).not.toBe(previous)
  return next
}

export async function expectScoreUnchanged(
  viewport: Locator,
  expected: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const first = await scoreMarkup(viewport)
        await new Promise((resolvePromise) =>
          setTimeout(resolvePromise, SCORE_STABLE_SAMPLE_DELAY_MS),
        )
        const second = await scoreMarkup(viewport)
        return (
          expected.length >= SCORE_STABLE_MARKUP_MIN_LENGTH &&
          first === expected &&
          second === expected
        )
      },
      { timeout: SCORE_RENDER_TIMEOUT_MS, intervals: [SCORE_STABLE_SAMPLE_DELAY_MS] },
    )
    .toBe(true)
}
