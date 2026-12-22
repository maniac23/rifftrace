import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { makeMidiBuffer, makeWavBuffer, startBackend, stopBackend, waitForHealth } from './support'

const AUDIO_DURATION_SECONDS = 2
const AUDIO_FREQUENCY_HZ = 220
const PROJECT_NAME = 'E2E Practice'
const RENAMED_PROJECT_NAME = 'Renamed Practice'
const FIXTURE_AUDIO_NAME = 'riff.wav'
const FIXTURE_TAB_NAME = 'riff.mid'

function gpFixture(name: string): string {
  return fileURLToPath(new URL(`../fixtures/guitar-pro/${name}`, import.meta.url))
}

async function openImportDialog(page: Page, name: string): Promise<void> {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill(name)
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
}

async function deleteProjectFromLibrary(page: Page, name: string): Promise<void> {
  const card = page.locator('[data-project-id]').filter({ hasText: name }).first()
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  await page.getByTestId(`delete-project-${projectId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.locator(`[data-project-id="${projectId}"]`)).toHaveCount(0)
}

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
  await expect(page.getByTestId('project-landing')).toBeVisible()
  await expect(page.getByTestId('project-landing-name')).toHaveText(PROJECT_NAME)
  await expect(page.getByTestId('project-audio-meta')).toBeVisible()
  await expect(page.getByTestId('project-tab-meta')).toBeVisible()
  await page.getByTestId('back-to-library').click()

  await page.getByTestId(`rename-project-${projectId}`).click()
  await page.getByTestId('rename-input').fill(RENAMED_PROJECT_NAME)
  await page.getByTestId('rename-submit').click()
  await expect(page.locator(`[data-project-id="${projectId}"]`)).toContainText(RENAMED_PROJECT_NAME)

  await page.getByTestId(`delete-project-${projectId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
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
  await expect(page.getByTestId('project-import-report')).toContainText('1 excluded')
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
  await expect(page.getByTestId('project-landing')).toBeVisible()
  await expect(page.getByTestId('project-tab-meta')).toContainText('GP8 · complex-gp8.gp')
  await expect(page.getByTestId('project-tab-meta')).toContainText('alphatab v1.9.0')
  await expect(page.getByTestId('project-import-report')).toContainText('Encoding: utf-8')
  await expect(page.getByTestId('project-import-report')).toContainText('5 source → 6 expanded')
  await expect(page.getByTestId('project-import-report')).toContainText('Repeat fallback: no')
  await expect(page.getByTestId('project-import-report')).toContainText('whammy')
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
  await expect(page.getByTestId('project-tab-meta')).toContainText('GP6 · multi-track-gpx.gpx')
  await expect(page.locator('[data-track-id="track-1"]')).toContainText('Lead Guitar')
  await expect(page.locator('[data-track-id="track-2"]')).toContainText('Rhythm Guitar')
  await expect(page.locator('[data-track-id="track-2"]')).toContainText('Active')
  await expect(page.getByTestId('project-import-report')).toContainText('Bass')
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
  await expect(page.getByTestId('project-tab-meta')).toContainText('GP5 · legacy-gp5.gp5')
  await expect(page.getByTestId('project-import-report')).toContainText('Encoding: utf-8')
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
  await expect(page.getByTestId('project-import-report')).toContainText('Repeat fallback: yes')
  await expect(page.getByTestId('project-import-report')).toContainText('repeat-structure-invalid')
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
