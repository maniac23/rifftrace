import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { makeMidiBuffer, makeWavBuffer, startBackend, stopBackend, waitForHealth } from './support'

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
