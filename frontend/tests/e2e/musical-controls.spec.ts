import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  expectScoreRefreshed,
  makeWavBuffer,
  scoreMarkup,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

interface GlobalKeyWindow extends Window {
  __rifftraceTestKeys?: string[]
}

test('overrides tempo and time signature with validation, note preservation, and score updates', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-musical-'))
  const wavPath = join(dataDir, 'musical-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('musical-fixture', {
      timeout: 30_000,
    })

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const initialProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    for (const existingNote of initialProject.notes) {
      const deleteResponse = await page.request.delete(
        `${BACKEND_URL}/api/projects/${projectId}/notes/${existingNote.id}`,
      )
      expect(deleteResponse.ok()).toBe(true)
    }

    const firstNoteResponse = await page.request.post(
      `${BACKEND_URL}/api/projects/${projectId}/notes`,
      { data: { pitch: 64, startBeat: 0, durationBeats: 1 } },
    )
    expect(firstNoteResponse.ok()).toBe(true)
    const secondNoteResponse = await page.request.post(
      `${BACKEND_URL}/api/projects/${projectId}/notes`,
      { data: { pitch: 60, startBeat: 6, durationBeats: 1 } },
    )
    expect(secondNoteResponse.ok()).toBe(true)
    const baselineProject = (await secondNoteResponse.json()) as Project
    expect(baselineProject.notes).toHaveLength(2)
    const notesBefore = baselineProject.notes

    await page.reload()
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('musical-fixture')

    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    let previousScore = await scoreMarkup(viewport)
    expect(previousScore).not.toBe('')

    const header = page.locator('header')
    await expectMinimumPointerTargets(header)

    const tempoInput = page.getByLabel('Tempo (BPM)')
    const numeratorInput = page.getByLabel('Time signature numerator')
    const denominatorSelect = page.getByLabel('Time signature denominator')
    await expect(tempoInput).toBeVisible()
    await expect(numeratorInput).toBeVisible()
    await expect(denominatorSelect).toBeVisible()
    await expect(tempoInput).toHaveValue(String(baselineProject.tempo.bpm))
    await expect(numeratorInput).toHaveValue('4')
    await expect(denominatorSelect).toHaveValue('4')
    await expect(denominatorSelect.locator('option')).toHaveText(['2', '4', '8', '16'])
    const denominatorValues = await denominatorSelect
      .locator('option')
      .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))
    expect(denominatorValues).toEqual(['2', '4', '8', '16'])

    await page.evaluate(() => {
      const testWindow = window as GlobalKeyWindow
      testWindow.__rifftraceTestKeys = []
      window.addEventListener('keydown', (event) => {
        testWindow.__rifftraceTestKeys?.push(event.key)
      })
    })

    const detectedBpm = baselineProject.tempo.bpm
    await tempoInput.fill(String(detectedBpm))
    await tempoInput.press('Enter')
    await expect(page.getByTestId('editor-tempo')).toContainText(
      `${detectedBpm} BPM · Manual`,
    )
    const sameTempoProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(sameTempoProject.tempo).toEqual({
      bpm: detectedBpm,
      source: 'manual',
      confidence: null,
    })
    expect(Date.parse(sameTempoProject.updatedAt)).toBeGreaterThan(
      Date.parse(baselineProject.updatedAt),
    )
    expect(sameTempoProject.notes).toEqual(notesBefore)
    expect(sameTempoProject.measures).toEqual(baselineProject.measures)

    const targetBpm = detectedBpm === 96 ? 97 : 96
    await tempoInput.click()
    await tempoInput.press('ControlOrMeta+a')
    await tempoInput.pressSequentially(String(targetBpm))
    await tempoInput.press('Enter')

    await expect(page.getByTestId('editor-tempo')).toContainText(
      `${targetBpm} BPM · Manual`,
    )
    await expect(page.getByTestId('tempo-input')).toHaveValue(String(targetBpm))
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    const tempoUpdated = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(tempoUpdated.tempo).toEqual({
      bpm: targetBpm,
      source: 'manual',
      confidence: null,
    })
    expect(Date.parse(tempoUpdated.updatedAt)).toBeGreaterThan(
      Date.parse(sameTempoProject.updatedAt),
    )
    expect(tempoUpdated.notes).toEqual(notesBefore)
    expect(tempoUpdated.measures).toEqual(baselineProject.measures)
    const updatedSummaries = (await (
      await page.request.get(`${BACKEND_URL}/api/projects`)
    ).json()) as Array<{ id: string; tempoBpm: number; updatedAt: string }>
    const updatedSummary = updatedSummaries.find((summary) => summary.id === projectId)
    expect(updatedSummary?.tempoBpm).toBe(targetBpm)
    expect(updatedSummary?.updatedAt).toBe(tempoUpdated.updatedAt)

    await tempoInput.fill('0')
    await tempoInput.press('Enter')
    const tempoError = page.getByTestId('tempo-error')
    await expect(tempoError).toBeVisible()
    await expect(tempoError).toContainText('Enter a tempo greater than 0 BPM.')
    await expect(tempoInput).toHaveAttribute('aria-invalid', 'true')
    await expect(tempoInput).toHaveAttribute('aria-describedby', 'tempo-error')
    const afterInvalidTempo = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterInvalidTempo).toEqual(tempoUpdated)
    await tempoInput.press('Escape')
    await expect(tempoError).toHaveCount(0)
    await expect(tempoInput).toHaveValue(String(targetBpm))

    await numeratorInput.fill('0')
    await numeratorInput.press('Enter')
    const timeSignatureError = page.getByTestId('time-signature-error')
    await expect(timeSignatureError).toBeVisible()
    await expect(timeSignatureError).toContainText(
      'Enter a whole-number numerator from 1 to 16.',
    )
    await expect(numeratorInput).toHaveAttribute('aria-invalid', 'true')
    await expect(numeratorInput).toHaveAttribute('aria-describedby', 'time-signature-error')
    const afterInvalidMeter = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterInvalidMeter).toEqual(tempoUpdated)
    await numeratorInput.press('Escape')
    await expect(timeSignatureError).toHaveCount(0)
    await expect(numeratorInput).toHaveValue('4')

    await numeratorInput.fill('3')
    await numeratorInput.press('Enter')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/4')
    await expect(page.getByTestId('editor-measures')).toHaveText('3')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    const threeFourProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(threeFourProject.timeSignature).toEqual({ numerator: 3, denominator: 4 })
    expect(threeFourProject.measures).toEqual([
      { index: 0, startBeat: 0, durationBeats: 3 },
      { index: 1, startBeat: 3, durationBeats: 3 },
      { index: 2, startBeat: 6, durationBeats: 3 },
    ])
    expect(threeFourProject.notes).toEqual(notesBefore)
    expect(Date.parse(threeFourProject.updatedAt)).toBeGreaterThan(
      Date.parse(tempoUpdated.updatedAt),
    )

    await denominatorSelect.selectOption('8')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('3/8')
    await expect(page.getByTestId('editor-measures')).toHaveText('5')
    previousScore = await expectScoreRefreshed(viewport, previousScore)

    const threeEightProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(threeEightProject.timeSignature).toEqual({ numerator: 3, denominator: 8 })
    expect(threeEightProject.measures).toEqual([
      { index: 0, startBeat: 0, durationBeats: 1.5 },
      { index: 1, startBeat: 1.5, durationBeats: 1.5 },
      { index: 2, startBeat: 3, durationBeats: 1.5 },
      { index: 3, startBeat: 4.5, durationBeats: 1.5 },
      { index: 4, startBeat: 6, durationBeats: 1.5 },
    ])
    expect(threeEightProject.notes).toEqual(notesBefore)
    expect(threeEightProject.tempo).toEqual(tempoUpdated.tempo)

    const observedGlobalKeys = await page.evaluate(() => {
      const testWindow = window as GlobalKeyWindow
      return testWindow.__rifftraceTestKeys ?? []
    })
    expect(observedGlobalKeys).toEqual([])
  } finally {
    await stopBackend(backend)
  }
})
