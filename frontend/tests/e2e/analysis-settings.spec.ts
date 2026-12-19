import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  expectScoreRefreshed,
  flagBadge,
  makeWavBuffer,
  scoreMarkup,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

const ANALYSIS_FAILED_ENVELOPE = {
  error: { code: 'ANALYSIS_FAILED', message: 'Audio analysis failed.' },
}

test('edits analysis settings and confirms a fresh re-run with failure feedback', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-analysis-'))
  const wavPath = join(dataDir, 'analysis-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')
    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('analysis-fixture', {
      timeout: 30_000,
    })

    const summaries = (await (
      await page.request.get(`${BACKEND_URL}/api/projects`)
    ).json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const stored = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    const seeded: Project = {
      ...stored,
      tempo: { bpm: 96, source: 'manual', confidence: null },
      analysis: {
        ...stored.analysis,
        onsetThreshold: 0.5,
        frameThreshold: 0.3,
        minimumNoteLengthMs: 125,
        lowConfidenceThreshold: 0.5,
      },
      measures: [{ index: 0, startBeat: 0, durationBeats: 4 }],
      notes: [
        {
          id: 'note_old_confirmed',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          velocity: 100,
          confidence: 0.4,
          source: 'detected',
          reviewStatus: 'confirmed',
          editedByUser: true,
          position: { string: 1, fret: 0, locked: true },
          bend: null,
          flags: [],
        },
        {
          id: 'note_old_low',
          pitch: 60,
          startBeat: 2,
          durationBeats: 1,
          velocity: 100,
          confidence: 0.3,
          source: 'detected',
          reviewStatus: 'unreviewed',
          editedByUser: false,
          position: { string: 5, fret: 3, locked: false },
          bend: null,
          flags: ['low-confidence'],
        },
        {
          id: 'note_old_user',
          pitch: 67,
          startBeat: 3,
          durationBeats: 1,
          velocity: 100,
          confidence: null,
          source: 'user',
          reviewStatus: 'confirmed',
          editedByUser: true,
          position: { string: 1, fret: 3, locked: false },
          bend: null,
          flags: [],
        },
      ],
    }
    writeFileSync(
      join(dataDir, 'projects', projectId, 'project.json'),
      JSON.stringify(seeded, null, 2),
    )

    await page.reload()
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('analysis-fixture')

    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    const panel = page.getByTestId('analysis-settings-panel')
    const toggle = page.getByTestId('analysis-settings-toggle')
    const summary = page.getByTestId('analysis-settings-summary')
    const body = panel.locator('#analysis-settings-body')
    const bodyWrapper = body.locator('..')

    await expect(panel).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Analysis settings' })).toBeVisible()
    await expect(summary).toHaveText(
      'Onset 0.5 · Frame 0.3 · Min note 125 ms · Low confidence 0.5',
    )
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle).toHaveAttribute('aria-controls', 'analysis-settings-body')
    await expect(body).toBeVisible()

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(bodyWrapper).toHaveAttribute('inert', '')
    await expect(summary).toBeVisible()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(bodyWrapper).not.toHaveAttribute('inert', '')
    await expectMinimumPointerTargets(panel)

    const onsetInput = page.getByTestId('analysis-onset-threshold')
    const frameInput = page.getByTestId('analysis-frame-threshold')
    const minimumLengthInput = page.getByTestId('analysis-minimum-note-length-ms')
    const lowConfidenceInput = page.getByTestId('analysis-low-confidence-threshold')
    await expect(onsetInput).toHaveValue('0.5')
    await expect(frameInput).toHaveValue('0.3')
    await expect(minimumLengthInput).toHaveValue('125')
    await expect(lowConfidenceInput).toHaveValue('0.5')

    await onsetInput.fill('2')
    await page.getByTestId('analysis-save').click()
    await expect(page.getByTestId('analysis-onset-threshold-error')).toHaveText(
      'Enter a number from 0 to 1.',
    )
    await expect(onsetInput).toHaveAttribute('aria-invalid', 'true')
    expect(
      (await (await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)).json()) as Project,
    ).toEqual(seeded)

    await onsetInput.fill('0.45')
    await frameInput.fill('0.25')
    await minimumLengthInput.fill('100')
    await lowConfidenceInput.fill('0.99')
    await page.getByTestId('analysis-save').click()

    await expect(page.getByTestId('analysis-status')).toHaveText('Analysis settings saved.')
    await expect(summary).toHaveText(
      'Onset 0.45 · Frame 0.25 · Min note 100 ms · Low confidence 0.99',
    )
    await expect(page.getByTestId('editor-analysis')).toContainText(
      'Onset 0.45 · Frame 0.25 · Min note 100 ms · Low confidence 0.99 · basic-pitch-0.4.0',
    )
    await expect(onsetInput).not.toHaveAttribute('aria-invalid', 'true')

    const afterSave = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterSave.analysis).toEqual({
      ...seeded.analysis,
      onsetThreshold: 0.45,
      frameThreshold: 0.25,
      minimumNoteLengthMs: 100,
      lowConfidenceThreshold: 0.99,
    })
    expect(afterSave.notes).toEqual(seeded.notes)
    expect(afterSave.measures).toEqual(seeded.measures)
    expect(afterSave.tempo).toEqual({ bpm: 96, source: 'manual', confidence: null })
    expect(afterSave.audio).toEqual(seeded.audio)
    expect(afterSave.tuning).toEqual(seeded.tuning)
    expect(afterSave.timeSignature).toEqual(seeded.timeSignature)
    expect(afterSave.quantization).toEqual(seeded.quantization)
    expect(afterSave.createdAt).toBe(seeded.createdAt)
    expect(afterSave.updatedAt).not.toBe(seeded.updatedAt)

    const scoreBeforeRerun = await scoreMarkup(viewport)
    const dialog = page.getByTestId('analysis-rerun-dialog')

    await page.getByTestId('analysis-rerun').click()
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading')).toHaveText('Re-run analysis?')
    await expect(page.getByTestId('analysis-rerun-description')).toContainText(
      'replaces all notes and measures with fresh results from the audio',
    )
    await expect(page.getByTestId('analysis-rerun-description')).toContainText(
      'manual edits, note positions, review statuses, and flags',
    )
    await page.getByTestId('analysis-rerun-cancel').click()
    await expect(dialog).toHaveCount(0)
    expect(
      (await (await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)).json()) as Project,
    ).toEqual(afterSave)

    let analyzeAttempts = 0
    await page.route(`**/api/projects/${projectId}/analyze`, async (route) => {
      analyzeAttempts += 1
      if (analyzeAttempts === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify(ANALYSIS_FAILED_ENVELOPE),
        })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
      await route.continue()
    })

    await page.getByTestId('analysis-rerun').click()
    await expect(dialog).toBeVisible()
    await page.getByTestId('analysis-rerun-confirm').click()
    await expect(dialog).toHaveCount(0)

    const errorBanner = page.getByTestId('analysis-settings-error')
    await expect(errorBanner).toBeVisible()
    await expect(errorBanner).toContainText('Audio analysis failed.')
    await expect(errorBanner).toContainText('ANALYSIS_FAILED · HTTP 500')
    await expect(errorBanner.getByTestId('analysis-retry')).toBeVisible()
    await expect(page.getByTestId('analysis-rerun')).toBeEnabled()
    expect(
      (await (await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)).json()) as Project,
    ).toEqual(afterSave)
    expect(await scoreMarkup(viewport)).toBe(scoreBeforeRerun)

    await page.getByTestId('analysis-retry').click()
    await expect(dialog).toBeVisible()
    await page.getByTestId('analysis-rerun-confirm').click()
    await expect(page.getByTestId('analysis-rerun-confirm')).toContainText('Re-running analysis')
    await expect(page.getByTestId('analysis-rerun-confirm')).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByTestId('analysis-rerun-cancel')).toBeDisabled()
    await expect(dialog).toHaveCount(0, { timeout: 30_000 })

    await expect(errorBanner).toHaveCount(0)
    await expect(page.getByTestId('analysis-status')).toContainText('Analysis re-run complete')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')

    const rerun = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(rerun.id).toBe(seeded.id)
    expect(rerun.title).toBe(seeded.title)
    expect(rerun.createdAt).toBe(seeded.createdAt)
    expect(rerun.updatedAt).not.toBe(afterSave.updatedAt)
    expect(rerun.audio).toEqual(seeded.audio)
    expect(rerun.tuning).toEqual(seeded.tuning)
    expect(rerun.timeSignature).toEqual(seeded.timeSignature)
    expect(rerun.quantization).toEqual(seeded.quantization)
    expect(rerun.tempo).toEqual({ bpm: 96, source: 'manual', confidence: null })
    expect(rerun.analysis).toEqual(afterSave.analysis)
    expect(rerun.notes.length).toBeGreaterThan(0)
    const oldNoteIds = new Set(seeded.notes.map((note) => note.id))
    for (const note of rerun.notes) {
      expect(oldNoteIds.has(note.id)).toBe(false)
      expect(note.source).toBe('detected')
      expect(note.reviewStatus).toBe('unreviewed')
      expect(note.editedByUser).toBe(false)
      expect(note.position).not.toBeNull()
      expect(note.confidence).not.toBeNull()
      expect(note.confidence as number).toBeLessThan(0.99)
      expect(note.flags).toContain('low-confidence')
    }
    expect(rerun.measures.length).toBeGreaterThan(0)

    const inspector = page.getByTestId('inspector-panel')
    await expect(inspector.getByTestId('note-row')).toHaveCount(rerun.notes.length)
    await expect(inspector.locator('[data-note-id="note_old_confirmed"]')).toHaveCount(0)
    await expect(inspector.locator('[data-note-id="note_old_low"]')).toHaveCount(0)
    const firstNote = inspector.getByTestId('note-row').first()
    await expect(firstNote).toContainText('A3')
    await expect(firstNote.getByTestId('note-origin')).toHaveText('Detected')
    await expect(firstNote.getByTestId('note-review')).toHaveText('Unreviewed')
    await expect(flagBadge(inspector, 'low-confidence')).toBeVisible()
    await expect(page.getByTestId('editor-notes')).toHaveText(String(rerun.notes.length))
    await expect(page.getByTestId('editor-measures')).toHaveText(String(rerun.measures.length))
    await expectScoreRefreshed(viewport, scoreBeforeRerun)
    await expect(summary).toHaveText(
      'Onset 0.45 · Frame 0.25 · Min note 100 ms · Low confidence 0.99',
    )
  } finally {
    await stopBackend(backend)
  }
})
