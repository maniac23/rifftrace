import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  expectScoreRefreshed,
  makeWavBuffer,
  openProjectFromLibrary,
  replaceProjectNotes,
  scoreMarkup,
  startBackend,
  stopBackend,
  uploadFixture,
  waitForHealth,
  waitForScoreRendered,
} from './support'

async function getProject(page: Page, projectId: string): Promise<Project> {
  const response = await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  expect(response.ok()).toBe(true)
  return (await response.json()) as Project
}

test('undoes and redoes edits with refreshed views, shortcuts, and restore mismatch protection', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-undo-edit-'))
  const wavPath = join(dataDir, 'undo-edit-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await uploadFixture(page, 'undo-edit-fixture.wav')

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const baseline = await replaceProjectNotes(page, projectId!, [
      { pitch: 64, startBeat: 0, durationBeats: 1 },
    ])
    const noteId = baseline.notes[0]?.id
    expect(noteId).toBeTruthy()

    await page.reload()
    await openProjectFromLibrary(page, projectId!)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    let previousScore = await scoreMarkup(viewport)

    const undoButton = page.getByTestId('undo-button')
    const redoButton = page.getByTestId('redo-button')
    await expect(undoButton).toBeDisabled()
    await expect(redoButton).toBeDisabled()

    const row = page.locator(`[data-testid="note-row"][data-note-id="${noteId}"]`)
    await row.click()
    await expect(page.getByTestId('note-editor')).toHaveAttribute('data-note-id', noteId!)
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('64')

    await page.getByTestId('note-editor-pitch').fill('67')
    await page.getByTestId('note-save-button').click()
    await expect(row.getByTestId('note-pitch')).toHaveText('G4')
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('67')
    await expect(undoButton).toBeEnabled()
    await expect(redoButton).toBeDisabled()
    previousScore = await expectScoreRefreshed(viewport, previousScore)
    expect((await getProject(page, projectId!)).notes[0]?.pitch).toBe(67)

    await undoButton.click()
    await expect(row.getByTestId('note-pitch')).toHaveText('E4')
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('64')
    await expect(page.getByTestId('score-selection')).toHaveAttribute('data-note-id', noteId!)
    await expect(undoButton).toBeDisabled()
    await expect(redoButton).toBeEnabled()
    previousScore = await expectScoreRefreshed(viewport, previousScore)
    expect((await getProject(page, projectId!)).notes[0]?.pitch).toBe(64)

    await redoButton.click()
    await expect(row.getByTestId('note-pitch')).toHaveText('G4')
    await expect(page.getByTestId('note-editor-pitch')).toHaveValue('67')
    await expect(undoButton).toBeEnabled()
    await expect(redoButton).toBeDisabled()
    previousScore = await expectScoreRefreshed(viewport, previousScore)
    expect((await getProject(page, projectId!)).notes[0]?.pitch).toBe(67)

    const numeratorInput = page.getByLabel('Time signature numerator')
    await numeratorInput.fill('3')
    await numeratorInput.press('Enter')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/4')
    await expect(undoButton).toBeEnabled()
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    const pitchInput = page.getByTestId('note-editor-pitch')
    await pitchInput.focus()
    await pitchInput.fill('68')
    await page.keyboard.press('ControlOrMeta+z')
    await page.waitForTimeout(100)
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/4')
    expect((await getProject(page, projectId!)).timeSignature).toEqual({
      numerator: 3,
      denominator: 4,
    })

    await page.getByTestId('editor-title').click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('4/4')
    await expect(redoButton).toBeEnabled()
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/4')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    await page.route(
      `**/api/projects/${projectId}`,
      async (route) => {
        if (route.request().method() !== 'PUT') {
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
              details: ['notes.0.position: rejected by test.'],
            },
          }),
        })
      },
      { times: 1 },
    )

    await undoButton.click()
    const historyError = page.getByTestId('undo-redo-error')
    await expect(historyError).toBeVisible()
    await expect(historyError).toContainText("Couldn't restore project")
    await expect(historyError).toContainText('notes.0.position: rejected by test.')
    await expect(historyError).toContainText('VALIDATION_ERROR')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/4')
    await expect(undoButton).toBeEnabled()
    await expect(redoButton).toBeDisabled()
    expect((await getProject(page, projectId!)).timeSignature).toEqual({
      numerator: 3,
      denominator: 4,
    })

    await undoButton.click()
    await expect(page.getByTestId('editor-time-signature')).toHaveText('4/4')
    await expect(historyError).toHaveCount(0)
    await expect(redoButton).toBeEnabled()
    expect((await getProject(page, projectId!)).timeSignature).toEqual({
      numerator: 4,
      denominator: 4,
    })
    await expectScoreRefreshed(viewport, previousScore)
  } finally {
    await stopBackend(backend)
  }
})

test('coalesces rapid edits and clears Undo History on reload and Project switch', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-undo-history-'))
  const wavPath = join(dataDir, 'undo-project-a.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await uploadFixture(page, 'undo-project-a.wav')

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectAId = summaries[0]?.id
    expect(projectAId).toBeTruthy()

    await replaceProjectNotes(page, projectAId!, [
      { pitch: 64, startBeat: 0, durationBeats: 1 },
    ])

    await page.getByRole('button', { name: 'Back to library', exact: true }).click()
    await expect(page.getByTestId('upload-input')).toBeVisible()
    await uploadFixture(page, 'undo-project-b.wav')

    const allSummariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const allSummaries = (await allSummariesResponse.json()) as Array<{ id: string }>
    const projectBId = allSummaries.find((summary) => summary.id !== projectAId)?.id
    expect(projectBId).toBeTruthy()

    await page.getByRole('button', { name: 'Back to library', exact: true }).click()
    await openProjectFromLibrary(page, projectAId!)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    const undoButton = page.getByTestId('undo-button')
    const redoButton = page.getByTestId('redo-button')
    const tempoInput = page.getByTestId('tempo-input')
    const baseline = await getProject(page, projectAId!)
    const baselineBpm = baseline.tempo.bpm
    const firstBpm = baselineBpm + 7
    const secondBpm = firstBpm + 5
    await expect(undoButton).toBeDisabled()
    await expect(redoButton).toBeDisabled()

    await tempoInput.fill(String(firstBpm))
    await tempoInput.press('Enter')
    await expect(page.getByTestId('editor-tempo')).toContainText(`${firstBpm} BPM · Manual`)
    await tempoInput.fill(String(secondBpm))
    await tempoInput.press('Enter')
    await expect(page.getByTestId('editor-tempo')).toContainText(`${secondBpm} BPM · Manual`)

    await undoButton.click()
    await expect(tempoInput).toHaveValue(String(baselineBpm))
    await expect(undoButton).toBeDisabled()
    await expect(redoButton).toBeEnabled()
    expect((await getProject(page, projectAId!)).tempo.bpm).toBe(baselineBpm)

    await redoButton.click()
    await expect(tempoInput).toHaveValue(String(secondBpm))
    await expect(undoButton).toBeEnabled()
    await expect(redoButton).toBeDisabled()
    expect((await getProject(page, projectAId!)).tempo.bpm).toBe(secondBpm)

    await page.reload()
    await openProjectFromLibrary(page, projectAId!)
    await expect(page.getByTestId('editor-title')).toBeVisible()
    await expect(page.getByTestId('undo-button')).toBeDisabled()
    await expect(page.getByTestId('redo-button')).toBeDisabled()
    await expect(page.getByTestId('tempo-input')).toHaveValue(String(secondBpm))

    const switchedBpm = baselineBpm + 30
    await page.getByTestId('tempo-input').fill(String(switchedBpm))
    await page.getByTestId('tempo-input').press('Enter')
    await expect(page.getByTestId('editor-tempo')).toContainText(`${switchedBpm} BPM · Manual`)
    await expect(page.getByTestId('undo-button')).toBeEnabled()

    await page.getByRole('button', { name: 'Back to library', exact: true }).click()
    await openProjectFromLibrary(page, projectBId!)
    await expect(page.getByTestId('undo-button')).toBeDisabled()
    await expect(page.getByTestId('redo-button')).toBeDisabled()

    await page.getByRole('button', { name: 'Back to library', exact: true }).click()
    await openProjectFromLibrary(page, projectAId!)
    await expect(page.getByTestId('undo-button')).toBeDisabled()
    await expect(page.getByTestId('redo-button')).toBeDisabled()
  } finally {
    await stopBackend(backend)
  }
})
