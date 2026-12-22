import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { expect, test } from '@playwright/test'
import {
  BACKEND_URL,
  deleteProjectFromLibrary,
  gpFixture,
  importGuitarProProject,
  makeMidiBuffer,
  makeWavBuffer,
  openImportDialog,
  openStudioProject,
  PLAYBACK_SPEED_LABELS,
  readStudioSourceSeconds,
  seekStudioWaveform,
  selectPlaybackSpeed,
  startBackend,
  stopBackend,
  waitForHealth,
} from './support'

const AUDIO_DURATION_SECONDS = 2
const AUDIO_FREQUENCY_HZ = 220
const PROJECT_NAME = 'E2E Practice'
const RENAMED_PROJECT_NAME = 'Renamed Practice'
const FIXTURE_AUDIO_NAME = 'riff.wav'
const FIXTURE_TAB_NAME = 'riff.mid'

let backend: ChildProcess
let dataDir: string

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-'))
  backend = startBackend(dataDir)
  await waitForHealth()
})

test.afterAll(async () => {
  await stopBackend(backend)
  rmSync(dataDir, { recursive: true, force: true })
})

test('creates, reopens, renames, and deletes an audio + MIDI practice project', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill(PROJECT_NAME)
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await expect(page.getByText('Derived · unlocked').first()).toBeVisible()
  await expect(page.getByTestId('import-unmapped-warning')).toHaveCount(0)

  await expect(page.getByTestId('import-commit-button')).toBeDisabled()
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(PROJECT_NAME)
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()

  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('command-bar-project-name')).toHaveText(PROJECT_NAME)
  await expect(page.getByTestId('studio-source-audio')).toBeVisible()
  await expect(page.getByTestId('studio-waveform')).toBeVisible()
  await expect(page.getByTestId('studio-score-title')).toBeVisible()
  await expect(page.getByTestId('studio-active-track')).toBeVisible()
  await expect(page.getByTestId('studio-score-measures')).toContainText('unrolled')
  await expect(page.getByTestId('studio-inspector')).toBeVisible()

  await page.getByTestId('command-bar-rename-project').click()
  await expect(page.getByTestId('rename-dialog')).toBeVisible()
  await page.getByTestId('rename-input').fill(RENAMED_PROJECT_NAME)
  await page.getByTestId('rename-submit').click()
  await expect(page.getByTestId('command-bar-project-name')).toHaveText(RENAMED_PROJECT_NAME)

  await page.getByTestId('command-bar-delete-project').click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await expect(page.locator(`[data-project-id="${projectId}"]`)).toHaveCount(0)
})

test('cancelling an import leaves no partial project behind', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await page.getByTestId('import-name-input').fill('Cancelled Project')
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await page.getByTestId('import-cancel').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  await expect(page.getByText('Cancelled Project')).toHaveCount(0)
})

test('unmapped notes block commit until explicitly excluded', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await page.getByTestId('import-name-input').fill('Unmapped Practice')
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer([24]),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-unmapped-warning')).toBeVisible()
  await page.getByTestId('import-confirm-mapping').check()
  await expect(page.getByTestId('import-commit-button')).toBeDisabled()

  await page.getByTestId('import-exclude-note-midi-track-2-1').check()
  await expect(page.getByTestId('import-unmapped-warning')).toHaveCount(0)
  await page.getByTestId('import-confirm-mapping').check()
  await expect(page.getByTestId('import-commit-button')).toBeEnabled()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText('Unmapped Practice')
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-measures')).toContainText('1 unrolled')
  await expect(page.getByTestId('studio-source-audio')).toBeVisible()
  await page.getByTestId('back-to-library').click()
  await page.getByTestId(`delete-project-${projectId}`).click()
  await page.getByTestId('delete-confirm').click()
  await expect(page.locator(`[data-project-id="${projectId}"]`)).toHaveCount(0)
})

test('reviews, commits, and reopens GP8 import with loss report and recoverable failure', async ({
  page,
}) => {
  const projectName = 'Complex GP Import'
  await openImportDialog(page, projectName)
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('complex-gp8.gp'))
  await page.getByTestId('import-preview-button').click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(gpPreview).toContainText('Complex Fixture')
  await expect(gpPreview).toContainText('GP8')
  await expect(gpPreview).toContainText('alphatab 1.9.0')
  await expect(gpPreview).toContainText('Encoding used: utf-8')
  await expect(gpPreview).toContainText('5 source → 6 expanded')
  await expect(gpPreview).toContainText('1 repeat expansion')
  await expect(gpPreview).toContainText('Measures: 5 source → 6 expanded')
  await expect(page.getByTestId('import-repeat-fallback')).toHaveCount(0)
  await expect(page.getByTestId('import-warnings')).toHaveCount(0)
  await expect(page.getByTestId('import-losses')).toContainText('whammy')
  await expect(page.getByTestId('import-commit-button')).toBeDisabled()

  await page.getByTestId('import-confirm-gp-review').check()
  await expect(page.getByTestId('import-commit-button')).toBeEnabled()

  // A failed commit keeps the Library unchanged and the reviewed dialog recoverable.
  await page.route('**/api/v2/projects', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'STORAGE_ERROR',
            message: 'The project could not be written to local storage.',
          },
        }),
      })
      return
    }
    await route.continue()
  })
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-error')).toContainText('could not be written')
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await expect(page.locator('[data-project-id]')).toHaveCount(0)
  await page.unroute('**/api/v2/projects')

  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(projectName)
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()

  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-measures')).toContainText('6 unrolled')
  await expect(page.getByTestId('studio-score-surface')).toBeVisible()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 1')
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('reviews multi-track GP6 warning, chooses active track, and preserves tracks', async ({
  page,
}) => {
  const projectName = 'Multi Guitar GP Import'
  await openImportDialog(page, projectName)
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('multi-track-gpx.gpx'))
  await page.getByTestId('import-preview-button').click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(gpPreview).toContainText('Multi Track GPX')
  await expect(gpPreview).toContainText('GPX')
  await expect(page.getByTestId('import-warnings')).toContainText('Bass')
  await expect(page.getByTestId('import-warnings')).toContainText('unsupported string count')
  await expect(gpPreview).toContainText('Supported six-string guitar tracks: 2')

  const activeTrack = page.getByTestId('import-active-track-select')
  await expect(activeTrack.locator('option')).toHaveCount(2)
  await activeTrack.selectOption('track-2')
  await expect(activeTrack).toHaveValue('track-2')
  await expect(gpPreview).toContainText('Encoding used: utf-8')

  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(projectName)
  await card.click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-active-track')).toContainText('Rhythm Guitar')
  await expect(page.getByTestId('studio-score-measures')).toContainText('unrolled')
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('legacy GP5 encoding defaults to windows-1252 and allows override before commit', async ({
  page,
}) => {
  const projectName = 'Legacy Encoding GP'
  await openImportDialog(page, projectName)
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('legacy-gp5.gp5'))
  const encodingSelect = page.getByTestId('import-encoding-select')
  await expect(encodingSelect).toHaveValue('windows-1252')
  await page.getByTestId('import-preview-button').click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(gpPreview).toContainText('Café GP5')
  await expect(gpPreview).toContainText('Encoding used: windows-1252')

  await encodingSelect.selectOption('utf-8')
  await expect(gpPreview).toContainText('Encoding used: utf-8')
  await expect(gpPreview).not.toContainText('Encoding used: windows-1252')

  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(projectName)
  await card.click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-title')).toContainText('GP5')
  await expect(page.getByTestId('studio-score-measures')).toContainText('unrolled')
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('malformed repeat GP6 falls back with explicit warning before commit', async ({ page }) => {
  const projectName = 'Malformed Repeat GP'
  await openImportDialog(page, projectName)
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('malformed-repeat-gpx.gpx'))
  await page.getByTestId('import-preview-button').click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(page.getByTestId('import-repeat-fallback')).toBeVisible()
  await expect(page.getByTestId('import-warnings')).toContainText('repeat-structure-invalid')
  await expect(gpPreview).toContainText('2 source → 2 expanded')
  await expect(gpPreview).toContainText('0 repeat expansion')

  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(projectName)
  await card.click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-measures')).toContainText('2 unrolled')
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('expansion cap failure blocks GP8 import with proposed count and no partial project', async ({
  page,
}) => {
  await openImportDialog(page, 'Over Limit GP Import')
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('over-limit-gp8.gp'))
  await page.getByTestId('import-preview-button').click()

  await expect(page.getByTestId('import-error')).toBeVisible()
  await expect(page.getByTestId('import-error')).toContainText('exceeding the limit of 5000')
  await expect(page.getByTestId('import-error')).toContainText('Proposed count: 10000')
  await expect(page.getByTestId('import-gp-preview')).toHaveCount(0)
  await page.getByTestId('import-cancel').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  await expect(page.getByText('Over Limit GP Import')).toHaveCount(0)
})

test('corrupt GP parse failure is recoverable and leaves no partial project', async ({ page }) => {
  const projectName = 'Recoverable GP Import'
  await openImportDialog(page, projectName)
  await page.getByTestId('import-tab-input').setInputFiles({
    name: 'broken.gp5',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([1, 2, 3, 4]),
  })
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-error')).toBeVisible()
  await expect(page.getByTestId('import-error')).toContainText(/parse|Guitar Pro/i)
  await expect(page.getByTestId('import-gp-preview')).toHaveCount(0)

  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('standard-gp7.gp'))
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-gp-preview')).toBeVisible()
  await expect(page.getByTestId('import-gp-preview')).toContainText('Standard GP7')
  expect(await page.locator('[data-project-id]').count()).toBe(0)

  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  await expect(page.locator('[data-project-id]').first()).toContainText(projectName)
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Desk shares score and Source Time selection, themes, keyboard, and session Inspector state', async ({
  page,
}) => {
  const projectName = 'Studio Desk Shared GP'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)

  const card = page.locator('[data-project-id]').filter({ hasText: projectName }).first()
  await card.click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-score-loading')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-renderer').locator('svg').first()).toBeVisible()
  await expect(page.getByTestId('studio-score-measures')).toContainText('6 unrolled')
  await expect(page.getByTestId('studio-score-tuning')).toContainText('E4 B3 G3 D3 A2 E2')
  await expect(page.getByTestId('studio-score-tempo')).toContainText('BPM')
  await expect(page.getByTestId('studio-score-meter')).toContainText('/')
  await expect(page.getByTestId('studio-active-track')).not.toBeEmpty()
  await expect(page.getByTestId('studio-sync-anchor-marker').first()).toBeVisible()
  await expect(page.getByTestId('studio-score-tempo-changes')).toBeVisible()
  await expect(page.getByTestId('studio-score-tempo-changes')).toContainText('changes')
  await expect(page.getByTestId('studio-score-measure-highlight')).toBeVisible()
  await expect(page.getByTestId('studio-score-cursor')).toBeVisible()

  const commandBar = page.locator('header').first()
  await expect(commandBar.getByTestId('command-bar-project-name')).toHaveText(projectName)
  await expect(commandBar.getByTestId('command-bar-rename-project')).toBeVisible()
  await expect(commandBar.getByTestId('command-bar-delete-project')).toBeVisible()
  await expect(commandBar.getByTestId('studio-theme-toggle')).toHaveCount(0)

  const barBox = await commandBar.boundingBox()
  const sourceBox = await page.getByTestId('studio-source-audio').boundingBox()
  const scoreBox = await page.getByTestId('studio-score').boundingBox()
  expect(barBox).not.toBeNull()
  expect(sourceBox).not.toBeNull()
  expect(scoreBox).not.toBeNull()
  expect(sourceBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height - 1)
  expect(scoreBox!.y).toBeGreaterThanOrEqual(sourceBox!.y + sourceBox!.height - 1)

  const dock = page.getByTestId('studio-inspector-dock')
  await expect(dock).toBeVisible()
  await expect(page.getByTestId('studio-inspector-sync')).toBeVisible()
  await expect(page.getByTestId('studio-inspector').getByRole('tab')).toHaveCount(0)
  await expect(dock).not.toContainText('Checks')
  await expect(dock).not.toContainText('Verification Findings')
  await expect(dock).not.toContainText('Tab Synth')
  await expect(dock).not.toContainText('A/B')
  await expect(commandBar.getByRole('button', { name: /^(play|pause|resume|record|mute|solo)\b/i })).toHaveCount(0)
  await expect(page.getByTestId('studio-transport')).toBeVisible()
  await expect(page.getByTestId('studio-transport-play')).toBeEnabled()
  await expect(page.getByRole('button', { name: /^(record|mute|solo)\b/i })).toHaveCount(0)
  const dockBox = await dock.boundingBox()
  expect(dockBox).not.toBeNull()
  expect(Math.round(dockBox!.width)).toBe(360)

  const score = page.getByTestId('studio-score-surface')
  await score.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 2 · Beat 1')
  await expect(page.getByTestId('studio-source-time')).not.toHaveText('0:00.00')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 1 · Beat 1')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 2')
  const measureHighlightBox = await page.getByTestId('studio-score-measure-highlight').boundingBox()
  expect(measureHighlightBox).not.toBeNull()
  await page.mouse.click(
    measureHighlightBox!.x + measureHighlightBox!.width * 0.5,
    measureHighlightBox!.y + measureHighlightBox!.height * 0.5,
  )
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 2')
  await expect(page.getByTestId('studio-score-selection')).not.toHaveText('Measure 2 · Beat 1')
  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  await expect(page.getByTestId('studio-measure-5')).toHaveAttribute('aria-pressed', 'true')

  const waveform = page.getByTestId('studio-waveform')
  const waveformBox = await waveform.boundingBox()
  expect(waveformBox).not.toBeNull()
  const beforeClickSelection = await page.getByTestId('studio-score-selection').textContent()
  await page.mouse.click(
    waveformBox!.x + waveformBox!.width * 0.1,
    waveformBox!.y + waveformBox!.height / 2,
  )
  await expect(page.getByTestId('studio-source-time')).toHaveText(/^0:0[23]\.\d\d$/)
  await expect(waveform).toHaveAttribute('aria-valuetext', /0:0[23]\.\d\d Source Time/)
  await expect(page.getByTestId('studio-score-selection')).not.toHaveText(
    beforeClickSelection ?? '',
  )
  const playheadCenterX = async (): Promise<number> => {
    const box = await page.getByTestId('studio-waveform-playhead').boundingBox()
    return box === null ? 0 : box.x + box.width / 2
  }
  await expect.poll(playheadCenterX).toBeGreaterThan(waveformBox!.x + waveformBox!.width * 0.08)
  expect(await playheadCenterX()).toBeLessThan(waveformBox!.x + waveformBox!.width * 0.12)

  await waveform.focus()
  await page.keyboard.press('Home')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 1 · Beat 1')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.25')
  await expect(waveform).toHaveAttribute('aria-valuenow', '0.25')
  await page.keyboard.press('End')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:30.00')
  await expect(page.getByTestId('studio-inspector-beat')).toContainText('Clamped to last beat')
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 6')

  const scoreCard = page.getByTestId('studio-score-card')
  const darkBackground = await scoreCard.evaluate((element) => getComputedStyle(element).backgroundColor)
  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const lightBackground = await scoreCard.evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(lightBackground).not.toBe(darkBackground)
  await expect(page.getByTestId('studio-theme-toggle')).toHaveAttribute(
    'aria-label',
    'Switch to dark theme',
  )

  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await expect(dock).toHaveAttribute('aria-hidden', 'true')
  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await page.locator('[data-project-id]').filter({ hasText: projectName }).first().click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await expect(page.getByTestId('studio-inspector-dock')).toHaveAttribute('aria-hidden', 'true')

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  await page.locator('[data-project-id]').filter({ hasText: projectName }).first().click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-inspector')).toBeVisible()
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Desk Inspector opens as a modal drawer below 1280px with Escape and focus return', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const projectName = 'Studio Desk Narrow GP'
  await importGuitarProProject(page, projectName, 'standard-gp7.gp')

  await page.locator('[data-project-id]').filter({ hasText: projectName }).first().click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('studio-inspector-dock')).toHaveCount(0)
  await expect(page.getByTestId('studio-inspector-drawer')).toHaveCount(0)
  const toggle = page.getByTestId('studio-inspector-toggle')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')

  await toggle.click()
  const drawer = page.getByTestId('studio-inspector-drawer')
  await expect(drawer).toBeVisible()
  await expect(drawer).toHaveAttribute('role', 'dialog')
  await expect(drawer).toHaveAttribute('aria-modal', 'true')
  await expect(page.getByTestId('studio-inspector-sync')).toBeVisible()
  expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  expect(await toggle.evaluate((element) => element.closest('[inert]') !== null)).toBe(true)
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press('Tab')
    expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }

  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(toggle).toBeFocused()

  await toggle.click()
  await expect(drawer).toBeVisible()
  await page.getByTestId('studio-inspector-backdrop').click({ position: { x: 5, y: 5 } })
  await expect(drawer).toHaveCount(0)
  await expect(toggle).toBeFocused()

  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await page.locator('[data-project-id]').filter({ hasText: projectName }).first().click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Transport plays, pauses, resumes, stops, seeks, and responds to Space without backend writes', async ({
  page,
}) => {
  const projectName = 'Studio Transport GP'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)
  await openStudioProject(page, projectName)

  const playButton = page.getByTestId('studio-transport-play')
  const stopButton = page.getByTestId('studio-transport-stop')
  const sourceTime = page.getByTestId('studio-source-time')
  const transportTime = page.getByTestId('studio-transport-source-time')
  const scoreSelection = page.getByTestId('studio-score-selection')
  const transportScore = page.getByTestId('studio-transport-score-position')
  const score = page.getByTestId('studio-score-surface')
  const waveform = page.getByTestId('studio-waveform')
  await expect(playButton).toBeEnabled()
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(sourceTime).toHaveText('0:00.00')
  await expect(transportTime).toHaveText('0:00.00')
  await expect(scoreSelection).toHaveText('Measure 1 · Beat 1')
  await expect(transportScore).toHaveText('Measure 1 · Beat 1')
  await expect(stopButton).toBeDisabled()

  const mutations: string[] = []
  page.on('request', (request) => {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
      && request.url().includes('/api/v2/projects/')
    ) {
      mutations.push(`${request.method()} ${request.url()}`)
    }
  })

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect(sourceTime).not.toHaveText('0:00.00')
  await expect(transportTime).not.toHaveText('0:00.00')
  await expect(scoreSelection).not.toHaveText('Measure 1 · Beat 1')
  await expect.poll(async () => (await transportScore.textContent()) === (await scoreSelection.textContent())).toBe(true)
  await expect(waveform).toHaveAttribute('aria-valuetext', /^0:\d\d\.\d\d Source Time/)
  await expect(stopButton).toBeEnabled()

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')
  const pausedTime = await sourceTime.textContent()
  const pausedSelection = await scoreSelection.textContent()
  await page.waitForTimeout(250)
  await expect(sourceTime).toHaveText(pausedTime ?? '')
  await expect(scoreSelection).toHaveText(pausedSelection ?? '')

  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')
  const resumedPauseTime = await sourceTime.textContent()
  expect(resumedPauseTime).not.toBe(pausedTime)

  await seekStudioWaveform(page, 0.5)
  await expect(sourceTime).toHaveText('0:15.00')
  await expect(transportTime).toHaveText('0:15.00')
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(async () => (await sourceTime.textContent()) ?? '').not.toBe('0:15.00')
  const resumedFromSeek = await sourceTime.textContent()
  expect(resumedFromSeek ?? '').not.toMatch(/^0:00\./)

  await stopButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(sourceTime).toHaveText('0:00.00')
  await expect(transportTime).toHaveText('0:00.00')
  await expect(scoreSelection).toHaveText('Measure 1 · Beat 1')
  await expect(stopButton).toBeDisabled()

  await score.focus()
  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')
  await expect(stopButton).toBeEnabled()
  await stopButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(sourceTime).toHaveText('0:00.00')

  await page.getByTestId('command-bar-rename-project').click()
  const renameInput = page.getByTestId('rename-input')
  await expect(renameInput).toBeFocused()
  await renameInput.press('End')
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(sourceTime).toHaveText('0:00.00')
  expect(await renameInput.inputValue()).toMatch(/ $/)
  await page.getByTestId('rename-cancel').click()

  expect(mutations).toEqual([])
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Desk offers each Playback Speed, changes speed during playback without resetting Source Time, and returns popover focus on Escape', async ({
  page,
}) => {
  const projectName = 'Studio Playback Speed GP'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)
  await openStudioProject(page, projectName)

  const playButton = page.getByTestId('studio-transport-play')
  const stopButton = page.getByTestId('studio-transport-stop')
  const sourceTime = page.getByTestId('studio-source-time')
  const transportTime = page.getByTestId('studio-transport-source-time')
  const scoreSelection = page.getByTestId('studio-score-selection')
  const transportScore = page.getByTestId('studio-transport-score-position')
  const speedTrigger = page.getByTestId('studio-speed-trigger')
  const popover = page.getByTestId('studio-speed-popover')

  await expect(playButton).toBeEnabled()
  await expect(speedTrigger).toContainText('100%')
  await expect(page.getByTestId('studio-transport-compatibility')).toHaveCount(0)

  await speedTrigger.click()
  await expect(popover).toBeVisible()
  await expect(page.getByTestId('studio-speed-popover')).toHaveCount(1)
  await expect(popover.getByRole('radio')).toHaveCount(4)
  await expect(page.getByTestId('studio-speed-option-1')).toHaveAttribute('aria-checked', 'true')
  await expect(popover).toContainText('50%')
  await expect(popover).toContainText('65%')
  await expect(popover).toContainText('80%')
  await expect(popover).toContainText('100%')

  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(speedTrigger).toBeFocused()

  for (const value of Object.keys(PLAYBACK_SPEED_LABELS) as Array<
    keyof typeof PLAYBACK_SPEED_LABELS
  >) {
    await selectPlaybackSpeed(page, value)

    await playButton.click()
    await expect(playButton).toHaveAttribute('aria-label', 'Pause')
    await expect.poll(() => readStudioSourceSeconds(page)).toBeGreaterThan(0)
    await playButton.click()
    await expect(playButton).toHaveAttribute('aria-label', 'Resume')
    await stopButton.click()
    await expect(playButton).toHaveAttribute('aria-label', 'Play')
    await expect(sourceTime).toHaveText('0:00.00')
  }

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(() => readStudioSourceSeconds(page)).toBeGreaterThan(0.2)
  const beforeSpeedChange = await readStudioSourceSeconds(page)
  await selectPlaybackSpeed(page, '0.5')
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(() => readStudioSourceSeconds(page)).toBeGreaterThanOrEqual(
    beforeSpeedChange - 0.05,
  )
  await expect.poll(() => readStudioSourceSeconds(page)).toBeGreaterThan(beforeSpeedChange)
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(async () => (await transportTime.textContent()) === (await sourceTime.textContent())).toBe(true)
  await expect.poll(async () => (await transportScore.textContent()) === (await scoreSelection.textContent())).toBe(true)

  await playButton.click()
  await seekStudioWaveform(page, 0.5)
  await expect(sourceTime).toHaveText('0:15.00')
  await expect(transportTime).toHaveText('0:15.00')
  await expect(transportScore).toHaveText((await scoreSelection.textContent()) ?? '')

  await stopButton.click()
  await expect(page.getByTestId('back-to-library')).toBeVisible()
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Desk keeps pitch-preserved media compatibility playback, speed, seek, Source Time, and score cursor available with a notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'AudioWorkletNode', { configurable: true, value: undefined })
  })
  const projectName = 'Studio Compatibility Audio'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)
  await openStudioProject(page, projectName)

  const compatibility = page.getByTestId('studio-transport-compatibility')
  await expect(compatibility).toBeVisible()
  await expect(compatibility).toContainText('Compatibility mode')
  await expect(compatibility).toContainText('pitch-preserved media playback')
  await expect(page.getByTestId('studio-transport-unavailable')).toHaveCount(0)
  await expect(page.getByTestId('studio-transport-loading')).toHaveCount(0)

  const playButton = page.getByTestId('studio-transport-play')
  const stopButton = page.getByTestId('studio-transport-stop')
  const sourceTime = page.getByTestId('studio-source-time')
  const transportTime = page.getByTestId('studio-transport-source-time')
  const scoreSelection = page.getByTestId('studio-score-selection')
  const transportScore = page.getByTestId('studio-transport-score-position')
  await expect(playButton).toBeEnabled()

  await selectPlaybackSpeed(page, '0.5')
  await expect(compatibility).toBeVisible()

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(async () => (await sourceTime.textContent()) ?? '').not.toBe('0:00.00')
  await expect(compatibility).toBeVisible()
  await expect.poll(async () => (await transportTime.textContent()) === (await sourceTime.textContent())).toBe(true)
  await expect.poll(async () => (await transportScore.textContent()) === (await scoreSelection.textContent())).toBe(true)

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')
  await seekStudioWaveform(page, 0.5)
  await expect(sourceTime).toHaveText('0:15.00')
  await expect(transportTime).toHaveText('0:15.00')
  await expect.poll(async () => (await transportScore.textContent()) === (await scoreSelection.textContent())).toBe(true)

  await playButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await expect.poll(async () => (await sourceTime.textContent()) ?? '').not.toBe('0:15.00')
  await stopButton.click()
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(sourceTime).toHaveText('0:00.00')
  await expect(compatibility).toBeVisible()

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Desk shows an unavailable-audio state without silent fallback or fake playhead movement', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'AudioWorkletNode', { configurable: true, value: undefined })
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: undefined })
    Object.defineProperty(window, 'webkitAudioContext', { configurable: true, value: undefined })
  })
  const projectName = 'Studio Unavailable Audio'
  await importGuitarProProject(page, projectName, 'standard-gp7.gp')
  await openStudioProject(page, projectName)

  const unavailable = page.getByTestId('studio-transport-unavailable')
  await expect(unavailable).toBeVisible()
  await expect(unavailable).toContainText('Audio playback is unavailable in this browser.')
  await expect(unavailable).toContainText('Web Audio is not supported in this browser.')
  await expect(page.getByTestId('studio-transport-loading')).toHaveCount(0)
  const playButton = page.getByTestId('studio-transport-play')
  const stopButton = page.getByTestId('studio-transport-stop')
  await expect(playButton).toBeDisabled()
  await expect(stopButton).toBeDisabled()
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-waveform-playhead')).toBeVisible()
  const playheadBefore = await page.getByTestId('studio-waveform-playhead').boundingBox()

  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-transport-source-time')).toHaveText('0:00.00')
  const waveform = page.getByTestId('studio-waveform')
  await seekStudioWaveform(page, 0.5)
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-transport-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 1 · Beat 1')

  await waveform.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 1 · Beat 1')

  const scoreSurface = page.getByTestId('studio-score-surface')
  const scoreBox = await scoreSurface.boundingBox()
  expect(scoreBox).not.toBeNull()
  await page.mouse.click(scoreBox!.x + scoreBox!.width / 2, scoreBox!.y + scoreBox!.height / 2)
  await expect(page.getByTestId('studio-score-selection')).toHaveText('Measure 1 · Beat 1')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  const playheadAfter = await page.getByTestId('studio-waveform-playhead').boundingBox()
  expect(playheadAfter).toEqual(playheadBefore)

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Sync pins via playhead and Sync-mode waveform click, nudges, warns on leave, saves, resets, and restores alignment', async ({
  page,
}) => {
  const projectName = 'Studio Sync Manual GP'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)
  const card = page.locator('[data-project-id]').filter({ hasText: projectName }).first()
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  await openStudioProject(page, projectName)
  const initialProjectResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId ?? ''}`,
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

  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  const laterMeasureBefore = await readStudioSourceSeconds(page)
  const laterMeasureTarget = laterMeasureBefore + 0.11
  await offsetPlus100.click()
  await offsetPlus10.click()
  await expect(revision).toContainText('Revision 4')
  await expect.poll(() => readStudioSourceSeconds(page)).toBeCloseTo(laterMeasureTarget, 2)

  await page.getByTestId('studio-measure-3').click()
  const anchorSourceText = await sourceTime.textContent()
  const anchorSourceSeconds = await readStudioSourceSeconds(page)
  expect(anchorSourceSeconds).toBeCloseTo(syncClickSource + 0.11, 2)
  await page.getByTestId('studio-measure-5').click()
  const laterMeasureBeforeScale = await readStudioSourceSeconds(page)
  await scalePlus1.click()
  await expect(revision).toContainText('Revision 5')
  await expect(tempoScale).toContainText('1.01')
  await expect.poll(() => readStudioSourceSeconds(page)).not.toBeCloseTo(laterMeasureBeforeScale, 2)
  await page.getByTestId('studio-measure-3').click()
  await expect(sourceTime).toHaveText(anchorSourceText ?? '')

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
    `${BACKEND_URL}/api/v2/projects/${projectId ?? ''}`,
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
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Studio Sync recovers from failed save retries and stale alignment conflicts', async ({
  page,
}) => {
  const projectName = 'Studio Sync Conflict GP'
  await importGuitarProProject(page, projectName, 'complex-gp8.gp', 30)
  const card = page.locator('[data-project-id]').filter({ hasText: projectName }).first()
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  await openStudioProject(page, projectName)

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

  const externalUpdate = await page.request.put(
    `${BACKEND_URL}/api/v2/projects/${projectId ?? ''}/alignment`,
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

  await seekStudioWaveform(page, 0.05)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(state).toHaveText('Pinned')
  await expect(dirty).toHaveText('Unsaved')
  await expect(revision).toContainText('Revision 3')
  await save.click()
  await expect(dirty).toHaveText('Saved')
  await expect(revision).toContainText('Revision 3')

  const persistedResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId ?? ''}`,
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
