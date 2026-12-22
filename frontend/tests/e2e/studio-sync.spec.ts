import { expect, test } from '@playwright/test'
import {
  BACKEND_URL,
  deleteProjectFromLibrary,
  expectStudioSourceConsistent,
  importAndOpenStudioProject,
  openStudioProject,
  readStudioSourceSeconds,
  seekStudioWaveform,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

let backend: TestBackend

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

test('Studio Sync pins via playhead and Sync-mode waveform click, nudges, warns on leave, saves, resets, and restores alignment', async ({
  page,
}) => {
  const projectName = 'Studio Sync Manual GP'
  const projectId = await importAndOpenStudioProject(page, projectName, 'complex-gp8.gp', 30)
  const initialProjectResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId}`,
  )
  expect(initialProjectResponse.ok()).toBe(true)
  const initialProject = (await initialProjectResponse.json()) as {
    importedTab: { measures: { startBeat: { numerator: number; denominator: number } }[] }
  }
  const measure3StartBeat = initialProject.importedTab.measures[2]!.startBeat

  const sourceTime = page.getByTestId('studio-source-time')
  const state = page.getByTestId('studio-sync-state')
  const dirty = page.getByTestId('studio-sync-dirty')
  const revision = page.getByTestId('studio-inspector-sync-revision')
  const tempoScale = page.getByTestId('studio-inspector-tempo-scale')
  const anchors = page.getByTestId('studio-sync-anchors')
  const save = page.getByTestId('studio-sync-save')
  const reset = page.getByTestId('studio-sync-reset')
  const offsetPlus100 = page.getByTestId('studio-sync-offset-plus-100')
  const offsetPlus10 = page.getByTestId('studio-sync-offset-plus-10')
  const scalePlus1 = page.getByTestId('studio-sync-scale-plus-1')

  await expect(state).toHaveText('Provisional')
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 0')
  await expect(tempoScale).toContainText('1')
  await expect(anchors).toContainText('No manual anchor recorded')
  await expect(save).toBeDisabled()
  await expect(offsetPlus100).toBeDisabled()
  await expect(scalePlus1).toBeDisabled()

  await seekStudioWaveform(page, 0.05)
  const playheadPinSource = await readStudioSourceSeconds(page)
  expect(playheadPinSource).toBeGreaterThan(1)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(state).toHaveText('Pinned')
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 1')
  await expect(anchors).toContainText('Beat 0')
  await expect(save).toBeEnabled()
  await expect(offsetPlus100).toBeEnabled()
  await expect(scalePlus1).toBeEnabled()
  await expectStudioSourceConsistent(page)

  const popoverTrigger = page.getByTestId('studio-sync-popover-trigger')
  await popoverTrigger.click()
  await expect(page.getByTestId('studio-sync-popover')).toBeVisible()
  await expect(page.getByTestId('studio-sync-popover-state')).toHaveText('Pinned')
  await expect(page.getByTestId('studio-sync-popover-dirty')).toHaveText('Unsaved')
  await expect(page.getByTestId('studio-sync-popover-sync-revision')).toContainText('Revision 1')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-sync-popover')).toHaveCount(0)
  await expect(popoverTrigger).toBeFocused()

  const marker = page.getByTestId('studio-sync-anchor-marker').first()
  const markerLabel = marker.locator('span').last()
  await page.getByTestId('studio-measure-3').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 3')
  const selectedBeatLabel =
    ((await page.getByTestId('studio-inspector-beat').textContent()) ?? '').match(
      /Beat\s+([^\s]+)/,
    )?.[1] ?? ''
  expect(selectedBeatLabel).not.toBe('')
  await expect(markerLabel).toHaveCSS('opacity', '0')
  await marker.focus()
  await expect(markerLabel).toHaveCSS('opacity', '1')
  await expect(marker).toHaveAttribute('aria-label', /Beat 0/)
  await expect(markerLabel).toContainText('Beat 0')

  const syncMode = page.getByTestId('studio-sync-sync-mode')
  await syncMode.click()
  await expect(syncMode).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('studio-sync-mode-indicator')).toBeVisible()
  await seekStudioWaveform(page, 0.4)
  const syncClickSource = await readStudioSourceSeconds(page)
  expect(syncClickSource).toBeGreaterThan(playheadPinSource)
  await expect(revision).toContainText('Revision 2')
  await expect(anchors).toContainText(`Beat ${selectedBeatLabel}`)
  await expect(markerLabel).toHaveCSS('opacity', '1')
  await expect(markerLabel).toContainText(`Beat ${selectedBeatLabel}`)
  await expectStudioSourceConsistent(page)

  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  const laterMeasureBefore = await readStudioSourceSeconds(page)
  const laterMeasureTarget = laterMeasureBefore + 0.11
  await offsetPlus100.click()
  await offsetPlus10.click()
  await expect(revision).toContainText('Revision 4')
  await expect.poll(() => readStudioSourceSeconds(page)).toBeCloseTo(laterMeasureTarget, 2)
  await expectStudioSourceConsistent(page)

  await page.getByTestId('studio-measure-3').click()
  const anchorSourceText = await sourceTime.textContent()
  const anchorSourceSeconds = await readStudioSourceSeconds(page)
  expect(anchorSourceSeconds).toBeCloseTo(syncClickSource + 0.11, 2)
  await expectStudioSourceConsistent(page)
  await page.getByTestId('studio-measure-5').click()
  const laterMeasureBeforeScale = await readStudioSourceSeconds(page)
  await scalePlus1.click()
  await expect(revision).toContainText('Revision 5')
  await expect(tempoScale).toContainText('1.01')
  await expect.poll(() => readStudioSourceSeconds(page)).not.toBeCloseTo(laterMeasureBeforeScale, 2)
  await expectStudioSourceConsistent(page)
  await page.getByTestId('studio-measure-3').click()
  await expect(sourceTime).toHaveText(anchorSourceText ?? '')
  await expectStudioSourceConsistent(page)

  await popoverTrigger.click()
  await expect(page.getByTestId('studio-sync-popover-state')).toHaveText('Pinned')
  await expect(page.getByTestId('studio-sync-popover-sync-revision')).toContainText('Revision 5')
  await expect(page.getByTestId('studio-sync-popover-tempo-scale')).toContainText('1.01')
  await page.keyboard.press('Escape')

  await page.getByTestId('back-to-library').click()
  const leaveDialog = page.getByTestId('alignment-leave-dialog')
  await expect(leaveDialog).toBeVisible()
  await page.getByTestId('alignment-leave-cancel').click()
  await expect(leaveDialog).toHaveCount(0)
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(dirty).toHaveText('Unsaved')

  await save.click()
  await expect(dirty).toHaveText('Saved')
  await expect(save).toBeDisabled()
  await expect(state).toHaveText('Pinned')
  await expect(revision).toContainText('Revision 5')
  const savedResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId}`,
  )
  expect(savedResponse.ok()).toBe(true)
  const savedProject = (await savedResponse.json()) as {
    alignment: {
      anchorRevision: number
      tempoScale: { numerator: number; denominator: number }
      anchors: { scoreBeat: { numerator: number; denominator: number }; sourceSeconds: number }[]
    }
  }
  expect(savedProject.alignment.anchorRevision).toBe(5)
  expect(savedProject.alignment.tempoScale).toEqual({ numerator: 101, denominator: 100 })
  expect(savedProject.alignment.anchors).toHaveLength(1)
  expect(savedProject.alignment.anchors[0]!.scoreBeat).toEqual(measure3StartBeat)
  expect(savedProject.alignment.anchors[0]!.sourceSeconds).toBeCloseTo(anchorSourceSeconds, 2)

  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await openStudioProject(page, projectName)
  await expect(state).toHaveText('Pinned')
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 5')
  await expect(tempoScale).toContainText('1.01')
  await expect(anchors).toContainText(`Beat ${selectedBeatLabel}`)
  await expect(syncMode).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('studio-sync-edit-error')).toHaveCount(0)
  await expect(page.getByTestId('studio-sync-save-error')).toHaveCount(0)
  await expectStudioSourceConsistent(page)

  await reset.click()
  const resetDialog = page.getByTestId('alignment-reset-dialog')
  await expect(resetDialog).toBeVisible()
  await page.getByTestId('studio-sync-reset-cancel').click()
  await expect(resetDialog).toHaveCount(0)
  await expect(state).toHaveText('Pinned')
  await expect(dirty).toHaveText('Saved')

  await reset.click()
  await expect(resetDialog).toBeVisible()
  await page.getByTestId('studio-sync-reset-confirm').click()
  await expect(resetDialog).toHaveCount(0)
  await expect(state).toHaveText('Provisional')
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 6')
  await expect(tempoScale).toContainText('1')
  await expect(anchors).toContainText('No manual anchor recorded')
  await save.click()
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 6')

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, projectName)
  await expect(state).toHaveText('Provisional')
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 6')
  await expect(anchors).toContainText('No manual anchor recorded')
  await expectStudioSourceConsistent(page)
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Sync recovers from failed save retries and stale alignment conflicts', async ({
  page,
}) => {
  const projectName = 'Studio Sync Conflict GP'
  const projectId = await importAndOpenStudioProject(page, projectName, 'complex-gp8.gp', 30)

  const state = page.getByTestId('studio-sync-state')
  const dirty = page.getByTestId('studio-sync-dirty')
  const revision = page.getByTestId('studio-inspector-sync-revision')
  const save = page.getByTestId('studio-sync-save')
  const saveError = page.getByTestId('studio-sync-save-error')
  const retrySave = page.getByTestId('studio-sync-retry-save')
  const reloadAlignment = page.getByTestId('studio-sync-reload-alignment')

  let shouldFailSave = true
  await page.route('**/api/v2/projects/*/alignment', async (route) => {
    if (route.request().method() !== 'PUT' || !shouldFailSave) {
      await route.continue()
      return
    }
    shouldFailSave = false
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'INTERNAL_ERROR', message: 'Simulated save outage.' },
      }),
    })
  })

  await seekStudioWaveform(page, 0.04)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 1')
  await expectStudioSourceConsistent(page)

  await save.click()
  await expect(saveError).toBeVisible()
  await expect(saveError).toContainText('Could not save Sync Map')
  await expect(saveError).toContainText('Simulated save outage.')
  await expect(dirty).toHaveText('Unsaved')
  await expect(state).toHaveText('Pinned')
  await expect(save).toBeEnabled()

  await retrySave.click()
  await expect(saveError).toHaveCount(0)
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 1')

  await page.getByTestId('studio-sync-offset-plus-10').click()
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 2')
  await expectStudioSourceConsistent(page)

  const externalUpdate = await page.request.put(
    `${BACKEND_URL}/api/v2/projects/${projectId}/alignment`,
    {
      data: {
        expectedAnchorRevision: 1,
        alignment: {
          anchorRevision: 2,
          tempoScale: { numerator: 1, denominator: 1 },
          anchors: [],
        },
      },
    },
  )
  expect(externalUpdate.ok()).toBe(true)

  await save.click()
  await expect(saveError).toBeVisible()
  await expect(saveError).toContainText('Sync Map changed elsewhere')
  await expect(dirty).toHaveText('Unsaved')
  await expect(state).toHaveText('Pinned')

  await reloadAlignment.click()
  await expect(saveError).toHaveCount(0)
  await expect(state).toHaveText('Provisional')
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 2')
  await expectStudioSourceConsistent(page)

  await seekStudioWaveform(page, 0.05)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(state).toHaveText('Pinned')
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 3')
  await save.click()
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 3')
  await expectStudioSourceConsistent(page)

  const persistedResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId}`,
  )
  expect(persistedResponse.ok()).toBe(true)
  const persistedProject = (await persistedResponse.json()) as {
    alignment: { anchorRevision: number; anchors: unknown[] }
  }
  expect(persistedProject.alignment.anchorRevision).toBe(3)
  expect(persistedProject.alignment.anchors).toHaveLength(1)

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})
