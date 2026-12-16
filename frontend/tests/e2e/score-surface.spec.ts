import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { makeNote, makePosition, makeProject } from '../fixtures/projects'
import {
  SCORE_SVG_SELECTOR,
  makeWavBuffer,
  openProjectInEditorWithPatch,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

test('renders real alphaTab tablature, warns about unpositioned notes, and syncs selection', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-score-'))
  const wavPath = join(dataDir, 'score-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('score-fixture', {
      timeout: 30_000,
    })
    await page.getByRole('button', { name: 'Back to Library', exact: true }).click()

    const fixture = makeProject({
      title: 'Score Surface Fixture',
      notes: [
        makeNote({
          id: 'note_open_high',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'note_open_b',
          pitch: 59,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(2, 0),
        }),
        makeNote({
          id: 'note_tied_g',
          pitch: 55,
          startBeat: 0,
          durationBeats: 2,
          position: makePosition(3, 0),
        }),
        makeNote({
          id: 'note_low_e',
          pitch: 52,
          startBeat: 2,
          durationBeats: 1,
          position: makePosition(4, 2),
        }),
        makeNote({
          id: 'note_unpositioned',
          pitch: 24,
          startBeat: 0,
          durationBeats: 1,
          position: null,
        }),
      ],
    })

    await openProjectInEditorWithPatch(page, {
      title: fixture.title,
      tempo: fixture.tempo,
      timeSignature: fixture.timeSignature,
      tuning: fixture.tuning,
      measures: fixture.measures,
      notes: fixture.notes,
    })

    const viewport = page.getByTestId('tablature-viewport')
    await expect(viewport.getByTestId('score-omitted-warning')).toContainText(
      '1 note cannot be shown in the tablature',
    )
    await expect(viewport.getByTestId('score-omitted-warning')).toContainText('Score Surface')

    const scoreSurface = await waitForScoreRendered(viewport)
    const scoreSvgs = scoreSurface.locator(SCORE_SVG_SELECTOR)
    await expect(scoreSvgs.filter({ hasText: 'Score Surface Fixture' })).toBeVisible()
    await expect(scoreSvgs.filter({ hasText: 'Guitar Standard Tuning' })).toBeVisible()
    await expect(scoreSvgs.locator('text').filter({ hasText: /^2$/ }).first()).toBeVisible()

    const firstScoreFill = () =>
      scoreSvgs.locator('path').first().evaluate((el) => getComputedStyle(el).fill)
    const darkScoreFill = await firstScoreFill()
    await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
    await waitForScoreRendered(viewport)
    await expect.poll(firstScoreFill).not.toBe(darkScoreFill)

    await expect(page.locator('[data-note-id="note_unpositioned"]')).toBeVisible()

    const highRow = page.locator('[data-testid="note-row"][data-note-id="note_open_high"]')
    const lowRow = page.locator('[data-testid="note-row"][data-note-id="note_low_e"]')

    await highRow.click()
    await expect(highRow).toHaveAttribute('aria-pressed', 'true')
    const selection = page.getByTestId('score-selection')
    await expect(selection).toBeVisible()
    await expect(selection).toHaveAttribute('data-note-id', 'note_open_high')
    const highNoteBox = await selection.boundingBox()
    const initialSurfaceBox = await scoreSurface.boundingBox()
    expect(highNoteBox).not.toBeNull()
    expect(initialSurfaceBox).not.toBeNull()
    const highNoteOffset = {
      x: highNoteBox!.x - initialSurfaceBox!.x + highNoteBox!.width / 2,
      y: highNoteBox!.y - initialSurfaceBox!.y + highNoteBox!.height / 2,
    }

    await lowRow.click()
    await expect(lowRow).toHaveAttribute('aria-pressed', 'true')
    await expect(selection).toHaveAttribute('data-note-id', 'note_low_e')

    await scoreSurface.scrollIntoViewIfNeeded()
    const scrolledSurfaceBox = await scoreSurface.boundingBox()
    expect(scrolledSurfaceBox).not.toBeNull()
    await page.mouse.click(
      scrolledSurfaceBox!.x + highNoteOffset.x,
      scrolledSurfaceBox!.y + highNoteOffset.y,
    )
    await expect(highRow).toHaveAttribute('aria-pressed', 'true')
    await expect(selection).toHaveAttribute('data-note-id', 'note_open_high')

    await page.setViewportSize({ width: 390, height: 844 })
    await waitForScoreRendered(viewport)
    const hasPageHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(hasPageHorizontalOverflow).toBe(false)
  } finally {
    await stopBackend(backend)
  }
})
