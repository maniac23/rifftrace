import { expect, test } from '@playwright/test'
import {
  expectStudioSourceConsistent,
  fetchPracticeProjectSnapshot,
  gpFixture,
  importAndOpenStudioProject,
  importMidiAndOpenStudioProject,
  makeMidiBuffer,
  makeWavBuffer,
  openStudioProject,
  pinAndSaveSyncAlignment,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

const INITIAL_GRID_NOTES = [64, 60, 64, 67, 60, 64, 67, 72]
const COMPATIBLE_TAB_NOTES = [65, 62, 65, 69, 62, 65, 69, 72]
const CHANGED_GRID_NOTES = [62, 64, 65, 67]
const INITIAL_AUDIO_SECONDS = 4
const REPLACED_AUDIO_SECONDS = 7
const LONG_AUDIO_SECONDS = 8

let backend: TestBackend

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

test('replaces Source Audio after explicit reset confirmation, leaves project unchanged on cancel, and persists reset on reopen', async ({
  page,
}) => {
  const projectName = 'Audio Replace Flow'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    INITIAL_GRID_NOTES,
    INITIAL_AUDIO_SECONDS,
  )
  await pinAndSaveSyncAlignment(page)
  const before = await fetchPracticeProjectSnapshot(page, projectId)
  expect(before.alignment.anchorRevision).toBe(1)
  expect(before.alignment.anchors).toHaveLength(1)

  await page.getByTestId('studio-replace-audio').click()
  await expect(page.getByTestId('replace-dialog')).toBeVisible()
  await page.getByTestId('replace-audio-input').setInputFiles({
    name: 'lead-replacement.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(REPLACED_AUDIO_SECONDS, 330),
  })
  await expect(page.getByTestId('replace-audio-review')).toBeVisible()
  await expect(page.getByTestId('replace-alignment-notice')).toHaveAttribute(
    'data-alignment-mode',
    'reset',
  )

  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-reset-dialog')).toBeVisible()
  await page.getByTestId('replace-reset-cancel').click()
  await expect(page.getByTestId('replace-reset-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-dialog')).toBeVisible()

  const afterConfirmCancel = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterConfirmCancel.sourceAudio.originalFilename).toBe(
    before.sourceAudio.originalFilename,
  )
  expect(afterConfirmCancel.alignment).toEqual(before.alignment)

  await page.getByTestId('replace-cancel-button').click()
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  const afterDialogCancel = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterDialogCancel.sourceAudio).toEqual(before.sourceAudio)
  expect(afterDialogCancel.alignment).toEqual(before.alignment)

  await page.getByTestId('studio-replace-audio').click()
  await page.getByTestId('replace-audio-input').setInputFiles({
    name: 'lead-replacement.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(REPLACED_AUDIO_SECONDS, 330),
  })
  await expect(page.getByTestId('replace-audio-review')).toBeVisible()
  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-reset-dialog')).toBeVisible()
  await page.getByTestId('replace-reset-confirm').click()

  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await expect(page.getByTestId('studio-audio-duration')).toHaveText(
    `${REPLACED_AUDIO_SECONDS}.00s`,
  )
  await expect(page.getByTestId('studio-sync-marker')).toContainText('Sync Map r2')
  await expect(page.getByTestId('studio-sync-marker')).toContainText('provisional')
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 2')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Provisional')
  await expectStudioSourceConsistent(page)

  const afterCommit = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterCommit.sourceAudio.originalFilename).toBe('lead-replacement.wav')
  expect(afterCommit.sourceAudio.durationSec).toBeCloseTo(REPLACED_AUDIO_SECONDS, 1)
  expect(afterCommit.alignment.anchorRevision).toBe(2)
  expect(afterCommit.alignment.anchors).toEqual([])
  expect(afterCommit.alignment.tempoScale).toEqual({ numerator: 1, denominator: 1 })
  expect(afterCommit.importedTab.sourceSha256).toBe(before.importedTab.sourceSha256)
  expect(afterCommit.name).toBe(before.name)
  expect(afterCommit.createdAt).toBe(before.createdAt)

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-audio-duration')).toHaveText(
    `${REPLACED_AUDIO_SECONDS}.00s`,
  )
  await expect(page.getByTestId('studio-sync-marker')).toContainText('Sync Map r2')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Provisional')
  await expectStudioSourceConsistent(page)
  const reopened = await fetchPracticeProjectSnapshot(page, projectId)
  expect(reopened).toMatchObject({
    alignment: { anchorRevision: 2, anchors: [] },
    importedTab: { sourceSha256: before.importedTab.sourceSha256 },
  })
})

test('replaces Imported Tab via MIDI review and preserves alignment on identical grid and Written Tempo Map including reopen', async ({
  page,
}) => {
  const projectName = 'MIDI Preserve Flow'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    INITIAL_GRID_NOTES,
    LONG_AUDIO_SECONDS,
  )
  await pinAndSaveSyncAlignment(page)
  const before = await fetchPracticeProjectSnapshot(page, projectId)
  expect(before.alignment.anchorRevision).toBe(1)
  expect(before.alignment.anchors).toHaveLength(1)

  await page.getByTestId('studio-replace-tab').click()
  await expect(page.getByTestId('replace-dialog')).toBeVisible()
  await page.getByTestId('replace-tab-input').setInputFiles({
    name: 'drop-d-variation.mid',
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(COMPATIBLE_TAB_NOTES),
  })
  await expect(page.getByTestId('replace-preview-button')).toBeDisabled()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-eye')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-upload')).toHaveCount(0)
  await page.getByTestId('replace-tuning-select').selectOption('drop-d')
  await page.getByTestId('replace-preview-button').click()

  await expect(page.getByTestId('replace-preview')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-refresh-cw')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-eye')).toHaveCount(0)
  await expect(page.getByTestId('replace-unmapped-warning')).toHaveCount(0)
  await expect(page.getByTestId('replace-commit-button')).toBeDisabled()
  await page.getByTestId('replace-confirm-mapping').check()
  await expect(page.getByTestId('replace-commit-button')).toBeEnabled()
  await expect(page.getByTestId('replace-alignment-notice')).toHaveAttribute(
    'data-alignment-mode',
    'preserve',
  )

  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-reset-dialog')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-tuning')).toContainText('Drop D')
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 1')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Pinned')
  await expect(page.getByTestId('studio-score-loading')).toHaveCount(0)
  await expectStudioSourceConsistent(page)

  const afterCommit = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterCommit.alignment).toEqual(before.alignment)
  expect(afterCommit.importedTab.sourceSha256).not.toBe(before.importedTab.sourceSha256)
  expect(afterCommit.importedTab.originalFilename).toBe('drop-d-variation.mid')
  expect(afterCommit.importedTab.measures).toHaveLength(before.importedTab.measures.length)
  expect(afterCommit.sourceAudio).toEqual(before.sourceAudio)

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-score-tuning')).toContainText('Drop D')
  await expect(page.getByTestId('studio-sync-marker')).toContainText('Sync Map r1')
  await expect(page.getByTestId('studio-sync-marker')).toContainText('1 anchor')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Pinned')
  await expectStudioSourceConsistent(page)
  const reopened = await fetchPracticeProjectSnapshot(page, projectId)
  expect(reopened.alignment).toEqual(before.alignment)
  expect(reopened.importedTab.sourceSha256).toBe(afterCommit.importedTab.sourceSha256)
})

test('conflicts via confirmation before resetting alignment when replacement tab changes structure and resets on confirm', async ({
  page,
}) => {
  const projectName = 'MIDI Structure Reset Flow'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    INITIAL_GRID_NOTES,
    LONG_AUDIO_SECONDS,
  )
  await pinAndSaveSyncAlignment(page)
  const before = await fetchPracticeProjectSnapshot(page, projectId)

  await page.getByTestId('studio-replace-tab').click()
  await page.getByTestId('replace-tab-input').setInputFiles({
    name: 'shortened.mid',
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(CHANGED_GRID_NOTES),
  })
  await page.getByTestId('replace-tuning-select').selectOption('standard')
  await page.getByTestId('replace-preview-button').click()
  await expect(page.getByTestId('replace-preview')).toBeVisible()
  await expect(page.getByTestId('replace-alignment-notice')).toHaveAttribute(
    'data-alignment-mode',
    'reset',
  )

  await page.getByTestId('replace-confirm-mapping').check()
  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-reset-dialog')).toBeVisible()
  await page.getByTestId('replace-reset-cancel').click()
  await expect(page.getByTestId('replace-reset-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-dialog')).toBeVisible()

  const unchanged = await fetchPracticeProjectSnapshot(page, projectId)
  expect(unchanged.importedTab).toEqual(before.importedTab)
  expect(unchanged.alignment).toEqual(before.alignment)

  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-reset-dialog')).toBeVisible()
  await page.getByTestId('replace-reset-confirm').click()

  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await expect(page.getByTestId('studio-measure-1')).toBeVisible()
  await expect(page.getByTestId('studio-measure-2')).toHaveCount(0)
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 2')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Provisional')
  await expectStudioSourceConsistent(page)

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-measure-1')).toBeVisible()
  await expect(page.getByTestId('studio-measure-2')).toHaveCount(0)
  await expect(page.getByTestId('studio-sync-marker')).toContainText('Sync Map r2')
  await expectStudioSourceConsistent(page)
  const reopened = await fetchPracticeProjectSnapshot(page, projectId)
  expect(reopened.importedTab.measures).toHaveLength(1)
  expect(reopened.alignment.anchorRevision).toBe(2)
  expect(reopened.alignment.anchors).toEqual([])
})

test('protects dirty unsaved alignment edits before replacement with cancel, discard, and save choices', async ({
  page,
}) => {
  const projectName = 'Dirty Guard Replace'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    INITIAL_GRID_NOTES,
    LONG_AUDIO_SECONDS,
  )
  const original = await fetchPracticeProjectSnapshot(page, projectId)

  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  await expectStudioSourceConsistent(page)

  await page.getByTestId('studio-replace-audio').click()
  await expect(page.getByTestId('replace-dirty-dialog')).toBeVisible()
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await page.getByTestId('replace-dirty-cancel').click()
  await expect(page.getByTestId('replace-dirty-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  expect((await fetchPracticeProjectSnapshot(page, projectId)).alignment.anchorRevision).toBe(0)

  await page.getByTestId('studio-replace-audio').click()
  await expect(page.getByTestId('replace-dirty-dialog')).toBeVisible()
  await page.getByTestId('replace-dirty-discard').click()
  await expect(page.getByTestId('replace-dirty-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-dialog')).toBeVisible()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
  await expectStudioSourceConsistent(page)
  await page.getByTestId('replace-cancel-button').click()
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  expect((await fetchPracticeProjectSnapshot(page, projectId)).alignment.anchorRevision).toBe(0)

  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  await expectStudioSourceConsistent(page)
  await page.getByTestId('studio-replace-tab').click()
  await expect(page.getByTestId('replace-dirty-dialog')).toBeVisible()
  await page.getByTestId('replace-dirty-save').click()

  await expect(page.getByTestId('replace-dirty-dialog')).toHaveCount(0)
  await expect(page.getByTestId('replace-dialog')).toBeVisible()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
  const afterSave = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterSave.alignment.anchorRevision).toBe(1)
  expect(afterSave.importedTab.sourceSha256).toBe(original.importedTab.sourceSha256)

  await page.getByTestId('replace-cancel-button').click()
  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  const finalSnapshot = await fetchPracticeProjectSnapshot(page, projectId)
  expect(finalSnapshot.importedTab).toEqual(original.importedTab)
  expect(finalSnapshot.sourceAudio).toEqual(original.sourceAudio)
  expect(finalSnapshot.alignment.anchorRevision).toBe(1)
})

test('replaces Imported Tab via Guitar Pro review with encoding, track, warnings and loss review before commit and reopen', async ({
  page,
}) => {
  const projectName = 'GP Replace Flow'
  const projectId = await importAndOpenStudioProject(
    page,
    projectName,
    'complex-gp8.gp',
    30,
  )
  await pinAndSaveSyncAlignment(page)
  const before = await fetchPracticeProjectSnapshot(page, projectId)

  await page.getByTestId('studio-replace-tab').click()
  await page.getByTestId('replace-tab-input').setInputFiles(gpFixture('legacy-gp5.gp5'))
  await expect(page.getByTestId('replace-encoding-select')).toHaveValue('windows-1252')
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-list-checks')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-upload')).toHaveCount(0)
  await page.getByTestId('replace-preview-button').click()
  await expect(page.getByTestId('replace-gp-preview')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-refresh-cw')).toBeVisible()
  await expect(page.getByTestId('replace-preview-button').locator('svg.lucide-list-checks')).toHaveCount(0)
  await expect(page.getByTestId('replace-gp-preview')).toContainText('Encoding used: windows-1252')
  await page.getByTestId('replace-encoding-select').selectOption('utf-8')
  await expect(page.getByTestId('replace-preview-button')).toBeEnabled()
  await expect(page.getByTestId('replace-gp-preview')).toContainText('Encoding used: utf-8')

  await page.getByTestId('replace-tab-input').setInputFiles(gpFixture('multi-track-gpx.gpx'))
  await expect(page.getByTestId('replace-gp-preview')).toHaveCount(0)
  await page.getByTestId('replace-preview-button').click()
  await expect(page.getByTestId('replace-gp-preview')).toBeVisible()
  await expect(page.getByTestId('replace-gp-preview')).toContainText('Multi Track GPX')
  await expect(page.getByTestId('replace-warnings')).toContainText('Bass')
  await expect(page.getByTestId('replace-commit-button')).toBeDisabled()

  await page.getByTestId('replace-active-track-select').selectOption('track-2')
  await expect(page.getByTestId('replace-preview-button')).toBeEnabled()
  await expect(page.getByTestId('replace-active-track-select')).toHaveValue('track-2')
  await page.getByTestId('replace-confirm-gp-review').check()
  await expect(page.getByTestId('replace-commit-button')).toBeEnabled()
  await expect(page.getByTestId('replace-alignment-notice')).toHaveAttribute(
    'data-alignment-mode',
    'reset',
  )

  await page.getByTestId('replace-commit-button').click()
  await expect(page.getByTestId('replace-reset-dialog')).toBeVisible()
  await page.getByTestId('replace-reset-confirm').click()

  await expect(page.getByTestId('replace-dialog')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-title')).toContainText('Multi Track GPX')
  await expect(page.getByTestId('studio-active-track')).toContainText('Rhythm Guitar')
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 2')
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Provisional')
  await expect(page.getByTestId('studio-score-loading')).toHaveCount(0)
  await expectStudioSourceConsistent(page)

  const afterCommit = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterCommit.importedTab.originalFilename).toBe('multi-track-gpx.gpx')
  expect(afterCommit.importedTab.activeTrackId).toBe('track-2')
  expect(afterCommit.alignment.anchorRevision).toBe(2)
  expect(afterCommit.alignment.anchors).toEqual([])
  expect(afterCommit.sourceAudio).toEqual(before.sourceAudio)

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-score-title')).toContainText('Multi Track GPX')
  await expect(page.getByTestId('studio-active-track')).toContainText('Rhythm Guitar')
  await expect(page.getByTestId('studio-sync-marker')).toContainText('Sync Map r2')
  await expectStudioSourceConsistent(page)
  const reopened = await fetchPracticeProjectSnapshot(page, projectId)
  expect(reopened.alignment).toEqual(afterCommit.alignment)
  expect(reopened.importedTab.sourceSha256).toBe(afterCommit.importedTab.sourceSha256)
})
