import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  BACKEND_URL,
  SCORE_SVG_SELECTOR,
  expectScoreRefreshed,
  makeWavBuffer,
  scoreMarkup,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

test('switches built-in tunings and creates a custom tuning with score and Inspector updates', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-tuning-'))
  const wavPath = join(dataDir, 'tuning-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('tuning-fixture', {
      timeout: 30_000,
    })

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

    const lockedHighResponse = await page.request.post(
      `${BACKEND_URL}/api/projects/${projectId}/notes`,
      {
        data: {
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: { string: 6, fret: 24 },
        },
      },
    )
    expect(lockedHighResponse.ok()).toBe(true)
    const lockedHighProject = (await lockedHighResponse.json()) as {
      notes: Array<{ id: string; pitch: number }>
    }
    const highNoteId = lockedHighProject.notes.find((note) => note.pitch === 64)?.id
    expect(highNoteId).toBeTruthy()

    const lowNoteResponse = await page.request.post(
      `${BACKEND_URL}/api/projects/${projectId}/notes`,
      {
        data: {
          pitch: 38,
          startBeat: 2,
          durationBeats: 1,
        },
      },
    )
    expect(lowNoteResponse.ok()).toBe(true)
    const lowNoteProject = (await lowNoteResponse.json()) as {
      notes: Array<{ id: string; pitch: number }>
    }
    const lowNoteId = lowNoteProject.notes.find((note) => note.pitch === 38)?.id
    expect(lowNoteId).toBeTruthy()

    await page.reload()
    await page.locator(`[data-project-id="${projectId}"]`).click()

    const viewport = page.getByTestId('tablature-viewport')
    const inspector = page.getByTestId('inspector-panel')
    await page.getByTestId('note-filter-all').click()
    const highRow = page.locator(`[data-testid="note-row"][data-note-id="${highNoteId}"]`)
    const lowRow = page.locator(`[data-testid="note-row"][data-note-id="${lowNoteId}"]`)

    await expect(page.getByTestId('editor-tuning')).toContainText('Standard E')
    await expect(inspector.getByTestId('inspector-out-of-range-warning')).toBeVisible()
    await expect(lowRow.getByTestId('note-position')).toHaveText('Unpositioned')
    await expect(highRow.getByTestId('note-position')).toHaveText(
      'String 6 · Fret 24 · Locked',
    )
    await expect(viewport.getByTestId('score-omitted-warning')).toContainText(
      '1 note cannot be shown in the tablature',
    )
    await waitForScoreRendered(viewport, 1)
    let previousScore = await scoreMarkup(viewport)
    expect(previousScore).not.toBe('')

    const picker = page.getByTestId('tuning-picker')
    await expect(picker).toBeVisible()
    await expect(picker.locator('option')).toHaveText([
      'Standard E',
      'Drop D',
      'Half-step down',
      'DADGAD',
      'Open G',
      'Custom tuning…',
    ])

    await picker.selectOption('drop-d')
    await expect(page.getByTestId('editor-tuning')).toContainText('Drop D')
    await expect(page.getByTestId('editor-tuning')).toContainText('D A D G B E')
    await expect(inspector.getByTestId('inspector-out-of-range-warning')).toHaveCount(0)
    await expect(lowRow.getByTestId('note-position')).toHaveText('String 6 · Fret 0')
    await expect(highRow.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(viewport.getByTestId('score-omitted-warning')).toHaveCount(0)
    previousScore = await expectScoreRefreshed(viewport, previousScore)
    await expect(viewport.locator(SCORE_SVG_SELECTOR).first()).toBeVisible()
    await expect(picker).toHaveValue('drop-d')

    await picker.selectOption('custom')
    const dialog = page.getByTestId('custom-tuning-dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('custom-tuning-name')).toHaveValue('Custom tuning')
    await expect(page.getByTestId('custom-tuning-open-pitch-6')).toHaveValue('38')
    await expect(page.getByTestId('custom-tuning-open-pitch-1')).toHaveValue('64')

    await page.getByTestId('custom-tuning-name').fill('   ')
    await page.getByTestId('custom-tuning-open-pitch-6').fill('128')
    await page.getByTestId('custom-tuning-submit').click()
    await expect(page.getByTestId('custom-tuning-name-error')).toBeVisible()
    await expect(page.getByTestId('custom-tuning-pitch-error-6')).toBeVisible()
    await expect(dialog).toBeVisible()

    await page.getByTestId('custom-tuning-name').fill('  Stage Custom  ')
    await page.getByTestId('custom-tuning-open-pitch-6').fill('37')
    await expect(page.getByTestId('custom-tuning-preview-6')).toHaveText('C#2')
    await page.getByTestId('custom-tuning-submit').click()

    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('editor-tuning')).toContainText('Stage Custom')
    await expect(page.getByTestId('editor-tuning')).toContainText('C# A D G B E')
    await expect(lowRow.getByTestId('note-position')).toHaveText('String 6 · Fret 1')
    await expect(highRow.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(inspector.getByTestId('inspector-out-of-range-warning')).toHaveCount(0)
    await expect(picker).toHaveValue('custom')
    await expect(page.getByTestId('tuning-edit-custom')).toBeVisible()
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    const savedProjectResponse = await page.request.get(
      `${BACKEND_URL}/api/projects/${projectId}`,
    )
    const savedProject = (await savedProjectResponse.json()) as {
      tuning: { id: string; name: string; strings: Array<{ string: number; openPitch: number }> }
      notes: Array<{ id: string }>
    }
    expect(savedProject.tuning).toEqual({
      id: 'custom',
      name: 'Stage Custom',
      strings: [
        { string: 6, openPitch: 37 },
        { string: 5, openPitch: 45 },
        { string: 4, openPitch: 50 },
        { string: 3, openPitch: 55 },
        { string: 2, openPitch: 59 },
        { string: 1, openPitch: 64 },
      ],
    })
    expect(savedProject.notes.map((note) => note.id).sort()).toEqual(
      [highNoteId, lowNoteId].sort(),
    )

    await picker.selectOption('standard')
    await expect(page.getByTestId('editor-tuning')).toContainText('Standard E')
    await expect(inspector.getByTestId('inspector-out-of-range-warning')).toBeVisible()
    await expect(lowRow.getByTestId('note-position')).toHaveText('Unpositioned')
    await expect(highRow.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(viewport.getByTestId('score-omitted-warning')).toContainText(
      '1 note cannot be shown in the tablature',
    )
    await expect(viewport.getByTestId('score-omitted-warning')).toContainText(
      'remains in the Note List and Inspector',
    )
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await picker.selectOption('drop-d')
    await expect(page.getByTestId('editor-tuning')).toContainText('Drop D')
    await expect(inspector.getByTestId('inspector-out-of-range-warning')).toHaveCount(0)
    await expect(lowRow.getByTestId('note-position')).toHaveText('String 6 · Fret 0')
    await expect(highRow.getByTestId('note-position')).toHaveText('String 1 · Fret 0')
    await expect(viewport.getByTestId('score-omitted-warning')).toHaveCount(0)
    await expectScoreRefreshed(viewport, previousScore)
  } finally {
    await stopBackend(backend)
  }
})
