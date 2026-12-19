import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Note, Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  flagBadge,
  flagSummaryItem,
  makeWavBuffer,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

function reviewNote(
  input: Pick<
    Note,
    'id' | 'pitch' | 'startBeat' | 'confidence' | 'source' | 'editedByUser' | 'position' | 'flags'
  > &
    Partial<Pick<Note, 'durationBeats' | 'velocity' | 'reviewStatus'>>,
): Note {
  return {
    durationBeats: 1,
    velocity: 100,
    reviewStatus: 'unreviewed',
    bend: null,
    ...input,
  }
}

test('confirms, reopens, filters flagged notes, and explains flags', async ({ page }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-review-'))
  const wavPath = join(dataDir, 'review-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')
    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('review-fixture', {
      timeout: 30_000,
    })

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const storedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    const reviewProject: Project = {
      ...storedProject,
      analysis: { ...storedProject.analysis, lowConfidenceThreshold: 0.5 },
      measures: [
        { index: 0, startBeat: 0, durationBeats: 4 },
        { index: 1, startBeat: 4, durationBeats: 4 },
        { index: 2, startBeat: 8, durationBeats: 4 },
      ],
      notes: [
        reviewNote({
          id: 'note_low',
          pitch: 64,
          startBeat: 0,
          confidence: 0.2,
          source: 'detected',
          editedByUser: false,
          position: { string: 1, fret: 0, locked: false },
          flags: ['low-confidence'],
        }),
        reviewNote({
          id: 'note_overlap',
          pitch: 40,
          startBeat: 2,
          confidence: 0.9,
          source: 'detected',
          editedByUser: false,
          position: { string: 6, fret: 0, locked: true },
          flags: ['string-overlap'],
        }),
        reviewNote({
          id: 'note_partner',
          pitch: 41,
          startBeat: 2,
          confidence: 0.9,
          source: 'detected',
          editedByUser: false,
          position: { string: 6, fret: 1, locked: true },
          flags: [],
        }),
        reviewNote({
          id: 'note_out',
          pitch: 5,
          startBeat: 4,
          confidence: 0.9,
          source: 'detected',
          editedByUser: false,
          position: null,
          flags: ['out-of-range'],
        }),
        reviewNote({
          id: 'note_clean',
          pitch: 67,
          startBeat: 6,
          confidence: 0.9,
          source: 'detected',
          editedByUser: false,
          position: { string: 1, fret: 3, locked: false },
          flags: [],
        }),
        reviewNote({
          id: 'note_user',
          pitch: 69,
          startBeat: 8,
          confidence: null,
          source: 'user',
          editedByUser: true,
          position: { string: 1, fret: 5, locked: false },
          flags: [],
        }),
      ],
    }
    writeFileSync(
      join(dataDir, 'projects', projectId, 'project.json'),
      JSON.stringify(reviewProject, null, 2),
    )

    await page.goto('/')
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('review-fixture')
    await waitForScoreRendered(page.getByTestId('tablature-viewport'), 1)

    const inspector = page.getByTestId('inspector-panel')
    const inspectorSummary = page.getByTestId('inspector-flag-summary')
    await expect(inspectorSummary.getByTestId('flag-summary-item')).toHaveCount(3)
    await expect(flagSummaryItem(inspectorSummary, 'low-confidence')).toContainText(
      'Low confidence',
    )
    await expect(
      flagSummaryItem(inspectorSummary, 'low-confidence').getByTestId('flag-summary-count'),
    ).toHaveText('×1')
    await expect(flagSummaryItem(inspectorSummary, 'out-of-range')).toContainText(
      'Out of range',
    )
    await expect(flagSummaryItem(inspectorSummary, 'string-overlap')).toContainText(
      'String overlap',
    )

    const commandBarSummary = page.getByTestId('command-bar-flag-summary')
    await expect(commandBarSummary).toBeHidden()
    await page.setViewportSize({ width: 1600, height: 1000 })
    await expect(commandBarSummary).toBeVisible()
    await expect(commandBarSummary.getByTestId('flag-summary-item')).toHaveCount(3)
    await expect(flagSummaryItem(commandBarSummary, 'out-of-range')).toContainText(
      'Out of range',
    )

    const filterAll = page.getByTestId('note-filter-all')
    const filterFlagged = page.getByTestId('note-filter-flagged')
    await expect(filterFlagged).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('note-row')).toHaveCount(3)

    const editor = page.getByTestId('note-editor')
    const lowRow = page.locator('[data-testid="note-row"][data-note-id="note_low"]')
    await lowRow.click()
    await expect(editor).toHaveAttribute('data-note-id', 'note_low')
    await expect(editor.getByTestId('note-editor-origin')).toHaveText('Detected')
    await expect(editor.getByTestId('note-editor-confidence')).toHaveText('20%')
    await expect(editor.getByTestId('note-editor-confidence-detail')).toContainText(
      'below the 50% low-confidence threshold',
    )
    await expect(editor.getByTestId('note-review-reasons')).toContainText(
      'Detected with 20% confidence, below the 50% review threshold.',
    )
    await expectMinimumPointerTargets(inspector)
    await editor.getByTestId('confirm-note-button').click()
    await expect(editor.getByTestId('note-editor-review-status')).toHaveText('Confirmed')
    await expect(editor.getByTestId('reopen-note-button')).toBeVisible()
    await expect(editor.getByTestId('confirm-note-button')).toHaveCount(0)
    await expect(editor.getByTestId('note-review-reasons')).toHaveCount(0)
    await expect(filterAll).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('note-row')).toHaveCount(6)
    await expect(lowRow.getByTestId('note-review')).toHaveText('Confirmed')
    await expect(lowRow.getByTestId('note-flags')).toHaveCount(0)
    await expect(flagSummaryItem(inspectorSummary, 'low-confidence')).toHaveCount(0)
    await expect(inspectorSummary.getByTestId('flag-summary-item')).toHaveCount(2)

    const confirmedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    const confirmedNote = confirmedProject.notes.find((note) => note.id === 'note_low')
    expect(confirmedNote).toMatchObject({
      pitch: 64,
      startBeat: 0,
      durationBeats: 1,
      reviewStatus: 'confirmed',
      editedByUser: false,
      position: { string: 1, fret: 0, locked: false },
      flags: [],
    })

    await editor.getByTestId('reopen-note-button').click()
    await expect(editor.getByTestId('note-editor-review-status')).toHaveText('Unreviewed')
    await expect(editor.getByTestId('confirm-note-button')).toBeVisible()
    await expect(lowRow.getByTestId('note-review')).toHaveText('Unreviewed')
    await expect(flagBadge(lowRow, 'low-confidence')).toContainText('Low confidence')
    await expect(flagSummaryItem(inspectorSummary, 'low-confidence')).toContainText(
      'Low confidence',
    )

    await filterFlagged.click()
    await expect(page.getByTestId('note-row')).toHaveCount(3)
    const outRow = page.locator('[data-testid="note-row"][data-note-id="note_out"]')
    await outRow.click()
    await expect(editor.getByTestId('note-review-reasons')).toContainText(
      'No string and fret in the current tuning can play this pitch, so it has no position.',
    )

    const overlapRow = page.locator('[data-testid="note-row"][data-note-id="note_overlap"]')
    await overlapRow.click()
    await expect(editor.getByTestId('note-review-reasons')).toContainText(
      'Overlaps another note on String 6 at the same time.',
    )
    await expect(editor.getByTestId('overlap-partner-note_partner')).toHaveText('F2 · beat 2')
    await expectMinimumPointerTargets(inspector)
    await editor.getByTestId('overlap-partner-note_partner').click()
    await expect(editor).toHaveAttribute('data-note-id', 'note_partner')
    await expect(filterAll).toHaveAttribute('aria-pressed', 'true')

    await filterFlagged.click()
    await expect(page.getByTestId('note-row')).toHaveCount(3)
    await filterAll.click()
    await expect(page.getByTestId('note-row')).toHaveCount(6)

    const userRow = page.locator('[data-testid="note-row"][data-note-id="note_user"]')
    await userRow.click()
    await expect(editor.getByTestId('note-editor-origin')).toHaveText('Added by you')
    await expect(editor.getByTestId('note-editor-confidence')).toHaveText('—')
    await expect(editor.getByTestId('note-editor-confidence-detail')).toContainText(
      'Added by you',
    )
  } finally {
    await stopBackend(backend)
  }
})
