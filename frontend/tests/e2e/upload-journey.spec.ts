import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { expect, test } from '@playwright/test'
import { BACKEND_PORT } from '../../playwright.config'

const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
const BACKEND_DIR = resolve(process.cwd(), '../backend')

function makeWavBuffer(durationSeconds: number, frequency: number): Buffer {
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

function startBackend(dataDir: string): ChildProcess {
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

async function waitForHealth(): Promise<void> {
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

async function stopBackend(child: ChildProcess): Promise<void> {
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

test('uploads audio, opens it in the Editor, and survives a backend restart', async ({ page }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-'))
  const wavPath = join(dataDir, 'e2e-riff.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))

  let backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
    await expect(page.getByText('No projects yet')).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles(wavPath)

    await expect(page.getByTestId('editor-title')).toHaveText('e2e-riff', { timeout: 30_000 })
    await expect(page.getByTestId('editor-source-audio')).toContainText('e2e-riff.wav')
    await expect(page.getByTestId('editor-normalized-audio')).toContainText(
      '44.1 kHz · Mono · source.wav',
    )
    await expect(page.getByTestId('editor-duration')).toContainText('s')
    await expect(page.getByTestId('editor-tempo')).toContainText('BPM')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('4/4')
    await expect(page.getByTestId('editor-tuning')).toContainText('Standard E')
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/16 grid')
    await expect(page.getByTestId('editor-measures')).toHaveText('1')
    await expect(page.getByTestId('editor-notes')).toHaveText('0')

    await stopBackend(backend)
    backend = startBackend(dataDir)
    await waitForHealth()

    await page.reload()
    const projectCard = page.locator('[data-project-id]').first()
    await expect(projectCard).toContainText('e2e-riff')
    await projectCard.click()
    await expect(page.getByTestId('editor-title')).toHaveText('e2e-riff')
    await expect(page.getByTestId('editor-source-audio')).toContainText('e2e-riff.wav')
  } finally {
    await stopBackend(backend)
    backend.kill('SIGKILL')
  }
})

test('shows the canonical rejection message and lets the player choose another file', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-error-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not audio'),
    })

    const errorBanner = page.getByTestId('upload-error')
    await expect(errorBanner).toContainText(
      'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
    )
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')
    await expect(page.getByTestId('upload-retry')).toBeVisible()

    const chooserPromise = page.waitForEvent('filechooser')
    await page.getByTestId('upload-choose-another').click()
    const chooser = await chooserPromise
    await chooser.setFiles({
      name: 'fixed-take.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(0.5, 330),
    })

    await expect(page.getByTestId('editor-title')).toHaveText('fixed-take', { timeout: 30_000 })
  } finally {
    await stopBackend(backend)
  }
})

test('rejects corrupt, empty, too-large, and too-long audio through the browser UI', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-limits-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    const input = page.locator('input[type="file"]')
    const errorBanner = page.getByTestId('upload-error')

    await input.setInputFiles({
      name: 'broken.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('not real audio'),
    })
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')
    await expect(errorBanner).toContainText(
      'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
    )

    await input.setInputFiles({
      name: 'empty.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(0),
    })
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')

    await input.setInputFiles({
      name: 'huge.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(25 * 1024 * 1024 + 1),
    })
    await expect(errorBanner).toContainText('AUDIO_TOO_LARGE · HTTP 413')
    await expect(errorBanner).toContainText('Audio files must be 25 MB or smaller.')

    await input.setInputFiles({
      name: 'long.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(61, 110),
    })
    await expect(errorBanner).toContainText('AUDIO_TOO_LONG · HTTP 413', { timeout: 30_000 })
    await expect(errorBanner).toContainText('Audio must be 60 seconds or shorter.')
  } finally {
    await stopBackend(backend)
  }
})
