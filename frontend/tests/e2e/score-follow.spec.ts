import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  makeWavBuffer,
  openProjectInEditorWithPatch,
  replaceProjectNotes,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

async function expectCursorVisible(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const beatCursor = page.locator('.at-cursor-beat')
      if ((await beatCursor.count()) === 0) return false
      const box = await beatCursor.first().boundingBox()
      const viewport = page.viewportSize()
      if (!box || !viewport) return false
      const margin = 4
      return box.y >= margin && box.y + box.height <= viewport.height - margin
    }, { timeout: 2_000 })
    .toBe(true)
}

test('keeps the tablature cursor in view while seeking and playing a long score', async ({ page }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-follow-'))
  const wavPath = join(dataDir, 'long-score.wav')
  writeFileSync(wavPath, makeWavBuffer(12, 220))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')
    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('long-score', { timeout: 30_000 })

    const summaries = (await (await page.request.get(`${BACKEND_URL}/api/projects`)).json()) as Array<{ id: string }>
    const projectId = summaries[0]!.id
    await replaceProjectNotes(
      page,
      projectId,
      Array.from({ length: 48 }, (_, beat) => ({
        pitch: 64 + (beat % 12),
        startBeat: beat,
        durationBeats: 0.5,
        position: { string: 1, fret: (beat % 12) + 1 },
      })),
    )

    await page.goto('/')
    await openProjectInEditorWithPatch(page, {
      tempo: { bpm: 240, source: 'manual', confidence: null },
    })
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    const transport = page.getByTestId('transport-controls')
    await expect(transport).toHaveAttribute('data-synth-ready', 'true')
    const waveform = page.getByTestId('waveform-player')
    await expect(waveform).toHaveAttribute('data-ready', 'true')
    await expectMinimumPointerTargets(transport)

    const surface = page.getByTestId('waveform-surface')
    const box = await surface.boundingBox()
    expect(box).not.toBeNull()
    if (!box) throw new Error('Waveform surface is missing')
    await page.mouse.click(box.x + box.width * 0.67, box.y + box.height / 2)
    await expect(transport).toHaveAttribute('data-current-time-ms', /^[6-9]\d{3}$/)
    await expectCursorVisible(page)

    const editorScroll = page.getByTestId('editor-scroll')
    const scrollBeforePlay = await editorScroll.evaluate((element) => element.scrollTop)
    await page.getByTestId('transport-play-pause').click()
    await expect(transport).toHaveAttribute('data-playing', 'true')
    await page.waitForTimeout(1_200)
    await expectCursorVisible(page)
    await expect
      .poll(() => editorScroll.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(scrollBeforePlay)
    const cursorBox = await page.locator('.at-cursor-beat').first().boundingBox()
    const viewportSize = page.viewportSize()
    expect(cursorBox).not.toBeNull()
    expect(viewportSize).not.toBeNull()
    if (!cursorBox || !viewportSize) throw new Error('Cursor or viewport missing')
    expect(cursorBox.y).toBeGreaterThanOrEqual(0)
    expect(cursorBox.y + cursorBox.height).toBeLessThanOrEqual(viewportSize.height)
  } finally {
    await stopBackend(backend)
  }
})
