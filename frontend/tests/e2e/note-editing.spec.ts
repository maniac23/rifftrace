import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import {
  BACKEND_URL,
  SCORE_SURFACE_SELECTOR,
  makeWavBuffer,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

async function scoreMarkup(viewport: Locator): Promise<string> {
  const surface = viewport.locator(SCORE_SURFACE_SELECTOR)
  if ((await surface.count()) === 0) return ''
  try {
    return await surface.evaluate((element) => element.innerHTML)
  } catch {
    return ''
  }
}

async function expectScoreRefreshed(
  viewport: Locator,
  previous: string,
  minPathCount = 1,
): Promise<string> {
  await expect
    .poll(async () => scoreMarkup(viewport), { timeout: 30_000 })
    .not.toBe(previous)
  await waitForScoreRendered(viewport, minPathCount)
  const next = await scoreMarkup(viewport)
  expect(next).not.toBe(previous)
  return next
}

test('adds, edits, positions, locks, unlocks, and deletes notes with score refresh', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-notes-'))
  const wavPath = join(dataDir, 'note-edit-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('note-edit-fixture', {
      timeout: 30_000,
    })

    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    let previousScore = await scoreMarkup(viewport)

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const initialProjectResponse = await page.request.get(
      `${BACKEND_URL}/api/projects/${projectId}`,
    )
    const initialProject = (await initialProjectResponse.json()) as {
      notes: Array<{ id: string }>
    }
    for (const existingNote of initialProject.notes) {
      const deleteResponse = await page.request.delete(
        `${BACKEND_URL}/api/projects/${projectId}/notes/${existingNote.id}`,
      )
      expect(deleteResponse.ok()).toBe(true)
    }

    await page.getByTestId('add-note-button').click()
    const row = page.getByTestId('note-row').first()
    await expect(row).toBeVisible()
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    const noteId = await row.getAttribute('data-note-id')
    expect(noteId).toBeTruthy()
    await expect(row.getByTestId('note-pitch')).toHaveText('E4')
    await expect(row).toContainText('MIDI 64')
    await expect(row.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(row.getByTestId('note-timing')).toHaveText('0 beat start · 1 beats')
    await expect(row.getByTestId('note-origin')).toHaveText('Edited by you')
    await expect(row.getByTestId('note-review')).toHaveText('Unreviewed')
    await expect(row.getByTestId('note-confidence')).toHaveText('—')

    await expect(page.getByTestId('note-editor')).toHaveAttribute('data-note-id', noteId!)
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('64')
    await expect(page.getByTestId('note-editor-start-beat')).toHaveValue('0')
    await expect(page.getByTestId('note-editor-duration')).toHaveValue('1')
    await expect(page.getByTestId('note-editor-velocity')).toHaveValue('100')
    await expect(page.getByTestId('position-string')).toHaveValue('1')
    await expect(page.getByTestId('position-fret')).toHaveValue('0')
    await expect(page.getByTestId('position-current')).toHaveText('String 1 · Fret 0')
    await expect(page.getByTestId('position-lock-toggle')).toHaveText('Unlocked')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute(
      'aria-label',
      'Lock position',
    )

    previousScore = await expectScoreRefreshed(viewport, previousScore)
    await expect(page.getByTestId('score-selection')).toHaveAttribute('data-note-id', noteId!)

    await page.route(
      `**/api/projects/${projectId}/notes/*`,
      async (route) => {
        if (route.request().method() !== 'PATCH') {
          await route.continue()
          return
        }
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid project settings.',
              details: ['pitch: rejected by test.'],
            },
          }),
        })
      },
      { times: 1 },
    )

    await page.getByTestId('note-editor-pitch').fill('65')
    await page.getByTestId('note-save-button').click()
    const errorBanner = page.getByTestId('note-editor-error')
    await expect(errorBanner).toContainText('Couldn\'t update the note')
    await expect(errorBanner).toContainText('pitch: rejected by test.')
    await expect(errorBanner).toContainText('VALIDATION_ERROR')
    await expect(row.getByTestId('note-pitch')).toHaveText('E4')
    await expect(row.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('64')

    await page.getByTestId('note-editor-start-beat').fill('1')
    await page.getByTestId('note-editor-duration').fill('2')
    await page.getByTestId('note-editor-velocity').fill('90')
    await page.getByTestId('note-save-button').click()
    await expect(errorBanner).toHaveCount(0)
    await expect(row.getByTestId('note-timing')).toHaveText('1 beat start · 2 beats')
    await expect(page.getByTestId('note-editor-velocity')).toHaveValue('90')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.getByTestId('position-string').selectOption('2')
    await page.getByTestId('position-fret').fill('5')
    await page.getByTestId('position-apply-button').click()
    await expect(row.getByTestId('note-position')).toHaveText('String 2 · Fret 5 · Locked')
    await expect(row.getByTestId('note-pitch')).toHaveText('E4')
    await expect(row).toContainText('MIDI 64')
    await expect(page.getByTestId('position-lock-toggle')).toHaveText('Locked')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute(
      'aria-label',
      'Unlock position',
    )
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('64')
    await expect(page.getByTestId('position-string')).toHaveValue('2')
    await expect(page.getByTestId('position-fret')).toHaveValue('5')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.getByTestId('position-string').selectOption('3')
    await page.getByTestId('position-fret').fill('7')
    await page.getByTestId('position-apply-button').click()
    await expect(row.getByTestId('note-pitch')).toHaveText('D4')
    await expect(row).toContainText('MIDI 62')
    await expect(row.getByTestId('note-position')).toHaveText('String 3 · Fret 7 · Locked')
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('62')
    await expect(page.getByTestId('position-string')).toHaveValue('3')
    await expect(page.getByTestId('position-fret')).toHaveValue('7')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.getByTestId('position-lock-toggle').click()
    await expect(row.getByTestId('note-position')).toHaveText('String 2 · Fret 3')
    await expect(page.getByTestId('position-lock-toggle')).toHaveText('Unlocked')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('position-string')).toHaveValue('2')
    await expect(page.getByTestId('position-fret')).toHaveValue('3')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.getByTestId('position-lock-toggle').click()
    await expect(row.getByTestId('note-position')).toHaveText('String 2 · Fret 3 · Locked')
    await expect(page.getByTestId('position-lock-toggle')).toHaveText('Locked')
    await expect(page.getByTestId('position-lock-toggle')).toHaveAttribute('aria-pressed', 'true')

    await page.getByTestId('note-editor-pitch').fill('67')
    await page.getByTestId('note-save-button').click()
    await expect(row.getByTestId('note-pitch')).toHaveText('G4')
    await expect(row).toContainText('MIDI 67')
    await expect(row.getByTestId('note-position')).toHaveText('String 1 · Fret 3')
    await expect(page.getByTestId('position-lock-toggle')).toHaveText('Unlocked')
    await expect(page.getByTestId('position-string')).toHaveValue('1')
    await expect(page.getByTestId('position-fret')).toHaveValue('3')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.getByTestId('note-review-toggle').click()
    await expect(row.getByTestId('note-review')).toHaveText('Confirmed')
    await expect(page.getByTestId('note-editor-review-status')).toHaveText('Confirmed')
    await expect(page.getByTestId('note-review-toggle')).toHaveText('Mark unreviewed')
    await expect(row.getByTestId('note-origin')).toHaveText('Edited by you')

    await page.setViewportSize({ width: 390, height: 844 })
    await waitForScoreRendered(viewport, 1)
    const hasPageHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(hasPageHorizontalOverflow).toBe(false)
    await expect(page.getByTestId('note-editor-pitch')).toBeVisible()
    await expect(page.getByTestId('position-apply-button')).toBeVisible()
    await expect(page.getByTestId('delete-note-button')).toBeVisible()

    await page.getByTestId('delete-note-button').click()
    await expect(page.getByTestId('note-row')).toHaveCount(0)
    await expect(page.getByTestId('note-editor')).toHaveCount(0)
    await expect(page.getByTestId('inspector-panel')).toContainText('No notes to inspect')
    previousScore = await expectScoreRefreshed(viewport, previousScore, 1)
    expect(previousScore.length).toBeGreaterThan(0)

    const storedResponse = await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    const stored = (await storedResponse.json()) as { notes: unknown[] }
    expect(stored.notes).toEqual([])
  } finally {
    await stopBackend(backend)
  }
})
