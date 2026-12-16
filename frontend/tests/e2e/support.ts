import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { BACKEND_PORT } from '../../playwright.config'
import type { Project } from '../../app/lib/schemas'

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
export const SCORE_SURFACE_SELECTOR = '.at-surface'
export const SCORE_SVG_SELECTOR = '.at-surface-svg'
const BACKEND_DIR = resolve(process.cwd(), '../backend')
const SCORE_RENDER_TIMEOUT_MS = 30_000
const MIN_SCORE_SURFACE_WIDTH_PX = 120
const MIN_SCORE_PATH_COUNT = 10
const SCORE_LOADING_TEXT = 'Engraving tablature…'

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

export function startBackend(dataDir: string): ChildProcess {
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
