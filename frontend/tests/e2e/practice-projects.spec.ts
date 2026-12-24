import { expect, test } from '@playwright/test'
import {
  deleteProjectFromLibrary,
  gpFixture,
  importGuitarProProject,
  makeMidiBuffer,
  makeWavBuffer,
  openImportDialog,
  readPersistedImportDraft,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

const AUDIO_DURATION_SECONDS = 2
const AUDIO_FREQUENCY_HZ = 220
const PROJECT_NAME = 'E2E Practice'
const RENAMED_PROJECT_NAME = 'Renamed Practice'
const FIXTURE_AUDIO_NAME = 'riff.wav'
const FIXTURE_TAB_NAME = 'riff.mid'

let backend: TestBackend

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

test('creates, reopens, renames, and deletes an audio + MIDI practice project', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  const previewButton = page.getByTestId('import-preview-button')
  const changeAudio = page.getByTestId('import-change-audio')
  const changeTab = page.getByTestId('import-change-tab')
  const commitButton = page.getByTestId('import-commit-button')
  await expect(previewButton).toContainText('Add riff audio')
  await expect(previewButton).toHaveClass(/bg-accent-fill/)
  await expect(previewButton.locator('svg.lucide-upload')).toBeVisible()
  await expect(changeAudio).toHaveCount(0)
  await expect(changeTab).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose audio' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose tab' })).toHaveCount(0)
  await expect(commitButton).toBeDisabled()
  await expect(commitButton).not.toHaveClass(/bg-accent-fill/)
  await expect(commitButton).toHaveClass(/bg-surface-raised/)
  await expect(page.getByTestId('import-dialog').getByText('up to 60 seconds and 25 MB')).toHaveCount(1)
  await expect(page.getByTestId('import-footer-hint')).toHaveText('Choose a riff audio file to get started.')
  await expect(page.getByTestId('import-preview-hint')).toHaveCount(0)
  await page.getByTestId('import-name-input').fill(PROJECT_NAME)
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await expect(previewButton).toContainText('Add tab')
  await expect(previewButton.locator('svg.lucide-upload')).toBeVisible()
  await expect(changeAudio).toBeVisible()
  await expect(changeAudio).toHaveAccessibleName('Change audio')
  await expect(page.getByRole('button', { name: 'Choose audio' })).toHaveCount(0)
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await expect(changeTab).toBeVisible()
  await expect(changeTab).toHaveAccessibleName('Change tab')
  await expect(changeAudio).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose tab' })).toHaveCount(0)
  await expect(previewButton).toContainText('Choose tuning')
  await expect(previewButton.locator('svg.lucide-chevron-down')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-upload')).toHaveCount(0)
  await expect(page.getByTestId('import-footer-hint')).toHaveText('Choose a tuning for this MIDI tab.')
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await expect(previewButton).toContainText('Preview notes')
  await expect(previewButton.locator('svg.lucide-eye')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-upload')).toHaveCount(0)
  await expect(page.getByTestId('import-footer-hint')).toHaveText('Preview the notes to check string and fret positions.')
  await previewButton.click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-refresh-cw')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-eye')).toHaveCount(0)
  await expect(page.getByTestId('import-preview-heading')).toBeFocused()
  await expect(page.getByTestId('import-preview').getByText('Preview ready')).toBeVisible()
  await expect(page.getByTestId('import-preview')).toContainText('Note track 1 (2 notes)')
  await expect(page.getByTestId('import-preview').locator('.rt-mapping-table__status-value').first()).toHaveText('Mapped')
  await expect(page.getByTestId('import-unmapped-warning')).toHaveCount(0)
  await expect(page.getByTestId('import-preview-button')).toContainText('Preview again')
  await expect(page.getByTestId('import-footer-hint')).toHaveText('Tick the review confirmation to create the practice project.')

  await expect(commitButton).toBeDisabled()
  await expect(commitButton).not.toHaveClass(/bg-accent-fill/)
  const desktopConfirmMetrics = await page.getByTestId('import-confirm-mapping').evaluate((checkbox) => {
    const row = checkbox.closest<HTMLElement>('.rt-confirm-row')
    const style = getComputedStyle(checkbox)
    return {
      rowHeight: row?.getBoundingClientRect().height ?? 0,
      checkboxWidth: Number.parseFloat(style.width),
      checkboxHeight: Number.parseFloat(style.height),
    }
  })
  expect(desktopConfirmMetrics.rowHeight).toBeGreaterThanOrEqual(28)
  expect(desktopConfirmMetrics.rowHeight).toBeLessThanOrEqual(32)
  expect(desktopConfirmMetrics.checkboxWidth).toBe(16)
  expect(desktopConfirmMetrics.checkboxHeight).toBe(16)
  await page.getByTestId('import-confirm-mapping').check()
  await expect(page.getByTestId('import-footer-hint')).toHaveText(
    'Ready to save — create the practice project to add it to your Library.',
  )
  await expect(page.getByTestId('import-preview-button')).toHaveClass(/bg-surface-raised/)
  await expect(commitButton).toHaveClass(/bg-accent-fill/)
  await expect(commitButton).toContainText('Create practice project')
  await commitButton.click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const announcement = page.getByTestId('library-announcement')
  const card = page.locator('[data-project-id]').first()
  await expect(card).toContainText(PROJECT_NAME)
  await expect(card).toBeFocused()
  await expect(announcement).toHaveText(`Practice project “${PROJECT_NAME}” created.`)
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
  await expect(announcement).toHaveText(`Practice project “${RENAMED_PROJECT_NAME}” deleted.`)
  await expect(page.getByTestId('new-project-button')).toBeFocused()
})

test('aligns metadata under one header at desktop and keeps a compact strip below 1081px', async ({ page }) => {
  const projectName = 'Responsive Metadata Row'
  await page.goto('/')
  await importGuitarProProject(page, projectName, 'standard-gp7.gp')
  await expect(page.getByTestId('project-list-head')).toBeVisible()

  const readMetrics = () => page.evaluate(() => {
    const head = document.querySelector<HTMLElement>('[data-testid="project-list-head"]')
    const row = document.querySelector<HTMLElement>('.rt-project-row')
    const view = document.querySelector<HTMLElement>('[data-testid="library-view"]')
    if (!head || !row || !view) throw new Error('Missing Library row or header')
    const headLabels = Array.from(head.querySelectorAll<HTMLElement>(':scope > span'))
    const meta = Array.from(row.querySelectorAll<HTMLElement>('.rt-project-row__meta > span'))
    const small = row.querySelector<HTMLElement>('.rt-project-row__meta small')
    if (!small) throw new Error('Missing metadata label')
    return {
      headDisplay: getComputedStyle(head).display,
      smallDisplay: getComputedStyle(small).display,
      rowHeight: row.getBoundingClientRect().height,
      headLefts: headLabels.map((element) => element.getBoundingClientRect().left),
      metaLefts: meta.map((element) => element.getBoundingClientRect().left),
      metaTops: meta.map((element) => element.getBoundingClientRect().top),
      overflow: view.scrollWidth - view.clientWidth,
    }
  })

  const desktop = await readMetrics()
  expect(desktop.headDisplay).not.toBe('none')
  expect(desktop.smallDisplay).toBe('none')
  expect(desktop.headLefts).toHaveLength(4)
  expect(desktop.metaLefts).toHaveLength(4)
  desktop.headLefts.forEach((left, index) => {
    expect(Math.abs(left - desktop.metaLefts[index]!)).toBeLessThanOrEqual(1)
  })

  await page.setViewportSize({ width: 1024, height: 768 })
  const tablet1024 = await readMetrics()
  expect(tablet1024.headDisplay).toBe('none')
  expect(tablet1024.smallDisplay).toBe('block')
  expect(tablet1024.rowHeight).toBeGreaterThanOrEqual(130)
  expect(tablet1024.rowHeight).toBeLessThanOrEqual(150)
  expect(new Set(tablet1024.metaTops.map((top) => Math.round(top))).size).toBe(1)
  expect(tablet1024.overflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 720, height: 900 })
  const tablet720 = await readMetrics()
  expect(tablet720.rowHeight).toBeGreaterThanOrEqual(130)
  expect(tablet720.rowHeight).toBeLessThanOrEqual(150)
  expect(new Set(tablet720.metaTops.map((top) => Math.round(top))).size).toBe(1)
  expect(tablet720.overflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobile = await readMetrics()
  expect(mobile.rowHeight).toBeLessThanOrEqual(170)
  expect(new Set(mobile.metaTops.map((top) => Math.round(top))).size).toBe(1)
  expect(mobile.overflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 1280, height: 720 })
  await deleteProjectFromLibrary(page, projectName)
})

test('wraps metadata values without ellipsizing labels at 390 and 320', async ({ page }) => {
  const summaries = [
    {
      id: 'proj_dense_metadata_0123456789abcdef',
      name: 'Dense Metadata Study',
      createdAt: '2026-12-24T10:00:00Z',
      updatedAt: '2026-12-24T10:00:00Z',
      audioDurationSec: 2,
      audioOriginalFilename: 'dense.wav',
      tabFormat: 'midi',
      tabTitle: 'dense.mid',
      measureCount: 128,
      noteCount: 5,
      tuningName: 'Guitar Standard Tuning (E2 A2 D3 G3 B3 E4)',
    },
  ]
  await page.route('**/api/v2/projects', (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(summaries),
    })
  })

  const readMetadata = () => page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('.rt-project-row')
    const meta = row?.querySelector<HTMLElement>('.rt-project-row__meta')
    const view = document.querySelector<HTMLElement>('[data-testid="library-view"]')
    if (!row || !meta || !view) throw new Error('Missing Library row or metadata strip')
    const items = Array.from(meta.querySelectorAll<HTMLElement>(':scope > span'))
    const labels = Array.from(meta.querySelectorAll<HTMLElement>('small'))
    const values = Array.from(meta.querySelectorAll<HTMLElement>('b'))
    return {
      columns: getComputedStyle(meta).gridTemplateColumns.split(' ').filter(Boolean).length,
      metaTops: items.map((item) => Math.round(item.getBoundingClientRect().top)),
      overflow: view.scrollWidth - view.clientWidth,
      labels: labels.map((label) => ({
        text: label.textContent?.trim() ?? '',
        clipped: label.scrollWidth > label.clientWidth + 1,
        textOverflow: getComputedStyle(label).textOverflow,
      })),
      values: values.map((value) => ({
        text: value.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        clipped: value.scrollWidth > value.clientWidth + 1,
      })),
    }
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rt-project-row')).toBeVisible()
  const at390 = await readMetadata()
  expect(at390.columns).toBe(4)
  expect(at390.overflow).toBeLessThanOrEqual(1)
  expect(at390.labels.map((label) => label.text)).toEqual(['Duration', 'Measures', 'Tuning', 'Notes'])
  for (const label of at390.labels) {
    expect(label.clipped).toBe(false)
    expect(label.textOverflow).not.toBe('ellipsis')
  }
  expect(at390.values.find((value) => value.text === '128 measures')?.clipped).toBe(false)

  await page.setViewportSize({ width: 320, height: 720 })
  const at320 = await readMetadata()
  expect(at320.columns).toBe(2)
  expect(new Set(at320.metaTops).size).toBe(2)
  expect(at320.overflow).toBeLessThanOrEqual(1)
  for (const label of at320.labels) {
    expect(label.clipped).toBe(false)
    expect(label.textOverflow).not.toBe('ellipsis')
  }
  expect(at320.values.find((value) => value.text === '128 measures')?.clipped).toBe(false)
  await page.unroute('**/api/v2/projects')
})

test('fits long project titles in up to two lines at laptop widths without a reveal toggle', async ({ page }) => {
  const names = ['Drop D Chug Study (Working Copy)', 'Smoke on the Water — Main Riff']
  for (const name of names) await importGuitarProProject(page, name, 'standard-gp7.gp')

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1360, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    for (const name of names) {
      const row = page.getByTestId('project-row').filter({ hasText: name }).first()
      await expect(row).toBeVisible()
      await expect(row).not.toHaveClass(/rt-project-row--truncated/)
      const title = row.locator('.rt-project-row__title')
      await expect(title).toHaveText(name)
      const metrics = await title.evaluate((element) => {
        const style = getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        return {
          clientHeight: element.clientHeight,
          clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight,
          scrollWidth: element.scrollWidth,
          lineHeight: Number.parseFloat(style.lineHeight),
          height: rect.height,
          whiteSpace: style.whiteSpace,
        }
      })
      expect(metrics.whiteSpace).toBe('normal')
      expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1)
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
      expect(metrics.height).toBeLessThanOrEqual(metrics.lineHeight * 2 + 2)
      const projectId = await row.locator('[data-project-id]').getAttribute('data-project-id')
      await expect(page.getByTestId(`project-name-toggle-${projectId}`)).toHaveCount(0)
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  for (const name of names) await deleteProjectFromLibrary(page, name)
})

test('shows readable tuning names with full-string titles across widths', async ({ page }) => {
  const dropName = 'Tuning Drop D Row'
  const standardName = 'Tuning Standard E Row'
  await openImportDialog(page, dropName)
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await page.getByTestId('import-tuning-select').selectOption('drop-d')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await expect(page.getByTestId('import-confirm-mapping')).toBeVisible()
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  await importGuitarProProject(page, standardName, 'practice-journey-gp8.gp')
  const dropTuning = page
    .getByTestId('project-row')
    .filter({ hasText: dropName })
    .getByTestId('project-row-tuning')
  const standardTuning = page
    .getByTestId('project-row')
    .filter({ hasText: standardName })
    .getByTestId('project-row-tuning')

  await expect(dropTuning).toHaveAttribute('title', 'Drop D')
  await expect(dropTuning.locator('.rt-tuning__name')).toHaveText('Drop D')
  await expect(dropTuning.locator('.rt-tuning__detail')).toHaveText('(D A D G B E)')
  await expect(standardTuning).toHaveAttribute('title', /Guitar Standard Tuning/)
  await expect(standardTuning.locator('.rt-tuning__name')).toHaveText('Standard E')
  await expect(standardTuning.locator('.rt-tuning__detail')).toHaveText('(E A D G B E)')

  const readTuningFit = (locator: typeof standardTuning) =>
    locator.evaluate((element) => {
      const name = element.querySelector<HTMLElement>('.rt-tuning__name')
      const detail = element.querySelector<HTMLElement>('.rt-tuning__detail')
      const row = element.closest<HTMLElement>('.rt-project-row')
      const tuningRect = element.getBoundingClientRect()
      return {
        title: element.getAttribute('title'),
        textOverflow: getComputedStyle(element).textOverflow,
        nameFits:
          name !== null && name.scrollWidth <= name.clientWidth + 1,
        detailFits:
          detail !== null &&
          detail.scrollWidth <= detail.clientWidth + 1 &&
          detail.getBoundingClientRect().right <= tuningRect.right + 1,
        rowHeight: row?.getBoundingClientRect().height ?? 0,
      }
    })

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
    { width: 720, height: 900 },
  ]) {
    await page.setViewportSize(viewport)
    for (const tuning of [standardTuning, dropTuning]) {
      await expect(tuning.locator('.rt-tuning__detail')).toBeVisible()
      const fit = await readTuningFit(tuning)
      expect(fit.textOverflow).not.toBe('ellipsis')
      expect(fit.nameFits).toBe(true)
      expect(fit.detailFits).toBe(true)
    }
    const standardFit = await readTuningFit(standardTuning)
    if (viewport.width >= 1000 && viewport.width <= 1100) {
      expect(standardFit.rowHeight).toBeGreaterThanOrEqual(125)
      expect(standardFit.rowHeight).toBeLessThanOrEqual(150)
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(standardTuning).toHaveAttribute('title', /Guitar Standard Tuning/)
  await expect(standardTuning.locator('.rt-tuning__detail')).toBeHidden()
  await expect(standardTuning.locator('.rt-tuning__name')).toHaveText('Standard E')
  await expect(dropTuning.locator('.rt-tuning__name')).toHaveText('Drop D')
  const mobileFit = await readTuningFit(standardTuning)
  expect(mobileFit.nameFits).toBe(true)
  expect(mobileFit.rowHeight).toBeLessThanOrEqual(170)

  await page.setViewportSize({ width: 1280, height: 720 })
  await deleteProjectFromLibrary(page, dropName)
  await deleteProjectFromLibrary(page, standardName)
})

test('row delete announces and focuses the next row, then the hero action', async ({ page }) => {
  const alphaName = 'Row Delete Focus Alpha'
  const betaName = 'Row Delete Focus Beta'
  await page.goto('/')
  await importGuitarProProject(page, alphaName, 'standard-gp7.gp')
  await importGuitarProProject(page, betaName, 'standard-gp7.gp')
  const openButtons = page.locator('[data-project-id]')
  await expect(openButtons).toHaveCount(2)
  const firstId = await openButtons.nth(0).getAttribute('data-project-id')
  const secondId = await openButtons.nth(1).getAttribute('data-project-id')
  if (!firstId || !secondId) throw new Error('Missing project IDs')
  const firstName = (await openButtons.nth(0).locator('.rt-project-row__title').innerText()).trim()
  const secondName = (await openButtons.nth(1).locator('.rt-project-row__title').innerText()).trim()
  const announcement = page.getByTestId('library-announcement')

  await page.getByTestId(`project-actions-${firstId}`).click()
  await page.getByTestId(`delete-project-${firstId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.locator(`[data-project-id="${firstId}"]`)).toHaveCount(0)
  await expect(page.locator(`[data-project-id="${secondId}"]`)).toBeFocused()
  await expect(announcement).toHaveText(`Practice project “${firstName}” deleted.`)

  await page.getByTestId(`project-actions-${secondId}`).click()
  await page.getByTestId(`delete-project-${secondId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.locator('[data-project-id]')).toHaveCount(0)
  await expect(page.getByTestId('new-project-button')).toBeFocused()
  await expect(announcement).toHaveText(`Practice project “${secondName}” deleted.`)
})

test('created project filtered out of search focuses the hero action', async ({ page }) => {
  const existingName = 'Existing Library Project'
  const hiddenName = 'Filtered Out Creation'
  await page.goto('/')
  await importGuitarProProject(page, existingName, 'standard-gp7.gp')
  const search = page.getByTestId('project-search')
  await search.fill('Existing')
  await expect(page.getByTestId('project-row')).toHaveCount(1)

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill(hiddenName)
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
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  await expect(page.getByTestId('project-row')).toHaveCount(1)
  await expect(page.getByTestId('new-project-button')).toBeFocused()
  await expect(page.getByTestId('library-announcement')).toHaveText(
    `Practice project “${hiddenName}” created.`,
  )
  await page.getByTestId('search-clear').click()
  await deleteProjectFromLibrary(page, hiddenName)
  await deleteProjectFromLibrary(page, existingName)
})

test('uses one next-step picker and offers quiet file replacements', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  const dialog = page.getByTestId('import-dialog')
  const previewButton = page.getByTestId('import-preview-button')
  await expect(previewButton).toContainText('Add riff audio')

  const [audioChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    previewButton.click(),
  ])
  await audioChooser.setFiles({
    name: 'first-take.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await expect(dialog).toContainText('first-take.wav')
  await expect(page.getByTestId('import-change-audio')).toBeVisible()
  await expect(previewButton).toContainText('Add tab')
  await expect(page.getByRole('button', { name: 'Choose audio' })).toHaveCount(0)

  const [tabChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    previewButton.click(),
  ])
  await tabChooser.setFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await expect(dialog).toContainText(FIXTURE_TAB_NAME)
  await expect(page.getByTestId('import-change-tab')).toBeVisible()
  await expect(previewButton).toContainText('Choose tuning')
  await expect(page.getByRole('button', { name: 'Choose tab' })).toHaveCount(0)

  const [replaceAudioChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('import-change-audio').click(),
  ])
  await replaceAudioChooser.setFiles({
    name: 'second-take.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await expect(dialog).toContainText('second-take.wav')
  await expect(dialog).not.toContainText('first-take.wav')
  await expect(previewButton).toContainText('Choose tuning')

  const [replaceTabChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('import-change-tab').click(),
  ])
  await replaceTabChooser.setFiles({
    name: 'second-tab.mid',
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await expect(dialog).toContainText('second-tab.mid')
  await expect(dialog).not.toContainText(FIXTURE_TAB_NAME)
  await expect(previewButton).toContainText('Choose tuning')

  await page.getByTestId('import-cancel').click()
  await expect(dialog).toBeHidden()
})

test('validates names after editing and restores focus to row actions', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  const importName = page.getByTestId('import-name-input')
  await expect(importName).toBeFocused()

  await importName.blur()
  await expect(importName).not.toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#import-name-validation')).toHaveCount(0)

  await importName.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('import-preview-button')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('import-cancel-button')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Choose audio' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choose tab' })).toHaveCount(0)

  await importName.focus()
  await importName.fill('Edited then cleared')
  await importName.fill('')
  await expect(page.locator('#import-name-validation')).toHaveText('Enter a practice project name.')
  await expect(importName).toHaveAttribute('aria-invalid', 'true')
  await expect(importName).toHaveAttribute('aria-describedby', 'import-name-validation')

  await importName.fill('Focus Recovery')
  await expect(page.locator('#import-name-validation')).toHaveCount(0)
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
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const projectId = await page
    .locator('[data-project-id]')
    .filter({ hasText: 'Focus Recovery' })
    .first()
    .getAttribute('data-project-id')
  expect(projectId).toBeTruthy()
  const trigger = page.getByTestId(`project-actions-${projectId}`)
  await expect(trigger).toHaveAccessibleName('Project actions for Focus Recovery')
  const openButton = page.locator(`[data-project-id="${projectId}"]`)

  await openButton.focus()
  await page.keyboard.press('F2')
  await expect(page.getByTestId('rename-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('rename-dialog')).toBeHidden()
  await expect(openButton).toBeFocused()

  await openButton.focus()
  await page.keyboard.press('Delete')
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('delete-dialog')).toBeHidden()
  await expect(openButton).toBeFocused()

  await trigger.click()
  await expect(page.getByRole('menu', { name: 'Project actions for Focus Recovery' })).toBeVisible()
  await page.getByTestId(`rename-project-${projectId}`).click()
  await expect(page.getByTestId('rename-dialog')).toBeVisible()
  const renameInput = page.getByTestId('rename-input')
  await expect(renameInput).toBeFocused()
  await renameInput.fill('   ')
  await expect(page.getByTestId('rename-validation')).toHaveText('Enter a practice project name.')
  await expect(renameInput).toHaveAttribute('aria-invalid', 'true')
  await expect(renameInput).toHaveAttribute('aria-describedby', 'rename-project-validation')
  await expect(page.getByTestId('rename-submit')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('rename-dialog')).toBeHidden()
  await expect(trigger).toBeFocused()

  await trigger.click()
  await page.getByTestId(`delete-project-${projectId}`).click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await expect(page.getByTestId('delete-dialog')).toContainText('Delete this practice project?')
  await expect(page.getByTestId('delete-dialog')).toContainText('“Focus Recovery” will be permanently removed from this computer')
  await expect(page.getByTestId('delete-dialog')).toContainText('riff audio, imported tab, and practice data')
  await expect(page.getByTestId('delete-dialog')).not.toContainText('tab snapshot')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('delete-dialog')).toBeHidden()
  await expect(trigger).toBeFocused()

  await deleteProjectFromLibrary(page, 'Focus Recovery')
})

test('cancelling an import leaves no partial project behind', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await page.getByTestId('import-name-input').fill('Cancelled Project')
  await expect(page.getByTestId('import-draft-status')).toContainText('Draft saved on this computer')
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
  await expect(page.getByTestId('import-preview-heading')).toBeFocused()
  await page.getByTestId('import-cancel').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  await expect(page.getByText('Cancelled Project')).toHaveCount(0)

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-name-input')).toHaveValue('Cancelled Project')
  await expect(page.getByTestId('import-dialog')).toContainText(FIXTURE_AUDIO_NAME)
  await expect(page.getByTestId('import-draft-status')).toContainText('Draft saved on this computer')
  await expect(page.getByTestId('import-discard-draft')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-name-input')).toHaveValue('Cancelled Project')
  await page.getByTestId('import-discard-draft').click()
  await expect(page.getByTestId('import-keep-draft')).toBeVisible()
  await expect(page.getByTestId('import-keep-draft')).toBeFocused()
  await expect(page.getByTestId('import-confirm-discard-draft')).toBeVisible()
  await expect(page.getByTestId('import-name-input')).toHaveValue('Cancelled Project')
  await page.getByTestId('import-keep-draft').click()
  await expect(page.getByTestId('import-confirm-discard-draft')).toHaveCount(0)
  await expect(page.getByTestId('import-discard-draft')).toBeFocused()
  await expect(page.getByTestId('import-name-input')).toHaveValue('Cancelled Project')
  await page.getByTestId('import-discard-draft').click()
  await page.getByTestId('import-confirm-discard-draft').click()
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await expect(page.getByTestId('import-name-input')).toHaveValue('')
  await expect(page.getByTestId('import-name-input')).toBeFocused()
  await expect(page.getByTestId('import-dialog')).not.toContainText(FIXTURE_AUDIO_NAME)
  await expect(page.getByTestId('import-preview')).toHaveCount(0)
  await expect(page.getByTestId('import-preview-button')).toContainText('Add riff audio')
  await expect(page.getByTestId('import-audio-input')).toHaveJSProperty('value', '')
  await expect(page.getByTestId('import-tab-input')).toHaveJSProperty('value', '')
  await expect.poll(async () => {
    const draft = await readPersistedImportDraft(page)
    return draft.metadata === null && !draft.hasAudioFile && !draft.hasTabFile
  }).toBe(true)

  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await expect(page.getByTestId('import-dialog')).toContainText(FIXTURE_AUDIO_NAME)
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await expect(page.getByTestId('import-preview-button')).toContainText('Choose tuning')
  await expect(page.getByTestId('import-draft-status')).toContainText('Draft saved on this computer')
  await page.getByTestId('import-discard-draft').click()
  await page.getByTestId('import-confirm-discard-draft').click()
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await page.getByTestId('import-cancel').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
})

test('persists the import draft across reload until discard', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await page.getByTestId('import-name-input').fill('Persisted Draft')
  await page.getByTestId('import-audio-input').setInputFiles({
    name: FIXTURE_AUDIO_NAME,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(AUDIO_DURATION_SECONDS, AUDIO_FREQUENCY_HZ),
  })
  await page.getByTestId('import-tab-input').setInputFiles({
    name: FIXTURE_TAB_NAME,
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer([24, 64]),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-unmapped-warning')).toBeVisible()
  await page.getByTestId('import-exclude-note-midi-track-2-1').check()
  await expect(page.getByTestId('import-unmapped-warning')).toHaveCount(0)
  await page.getByTestId('import-confirm-mapping').check()
  await expect(page.getByTestId('import-commit-button')).toBeEnabled()
  await expect.poll(async () => {
    const draft = await readPersistedImportDraft(page)
    return Boolean(
      draft.metadata?.isConfirmed
      && Array.isArray(draft.metadata.excludedNoteIds)
      && draft.metadata.excludedNoteIds.length > 0
      && draft.metadata.preview
      && draft.hasAudioFile
      && draft.hasTabFile,
    )
  }).toBe(true)

  await page.reload()
  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-name-input')).toHaveValue('Persisted Draft')
  await expect(page.getByTestId('import-dialog')).toContainText(FIXTURE_AUDIO_NAME)
  await expect(page.getByTestId('import-dialog')).toContainText(FIXTURE_TAB_NAME)
  await expect(page.getByTestId('import-tuning-select')).toHaveValue('standard')
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await expect(page.getByTestId('import-preview').locator('.rt-mapping-table__status-value').first()).toHaveText('Excluded')
  await expect(page.getByTestId('import-confirm-mapping')).toBeChecked()
  await expect(page.getByTestId('import-commit-button')).toBeEnabled()
  await expect(page.getByTestId('import-draft-status')).toContainText('Draft saved on this computer')

  await page.getByTestId('import-discard-draft').click()
  await page.getByTestId('import-confirm-discard-draft').click()
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await expect.poll(async () => {
    const draft = await readPersistedImportDraft(page)
    return draft.metadata === null && !draft.hasAudioFile && !draft.hasTabFile
  }).toBe(true)

  await page.reload()
  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-name-input')).toHaveValue('')
  await expect(page.getByTestId('import-draft-status')).toHaveCount(0)
  await expect(page.getByTestId('import-preview-button')).toContainText('Add riff audio')
  await page.getByTestId('import-cancel').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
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
  await expect(page.getByTestId('import-preview').locator('.rt-mapping-table__status-value').first()).toHaveText('Outside tuning')
  await expect(page.getByTestId('import-footer-hint')).toHaveText('Leave out the notes outside this tuning, or choose another tuning.')
  await page.getByTestId('import-confirm-mapping').check()
  await expect(page.getByTestId('import-commit-button')).toBeDisabled()

  await page.getByTestId('import-exclude-note-midi-track-2-1').check()
  await expect(page.getByTestId('import-unmapped-warning')).toHaveCount(0)
  await expect(page.getByTestId('import-preview').locator('.rt-mapping-table__status-value').first()).toHaveText('Excluded')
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
  await page.getByTestId(`project-actions-${projectId}`).click()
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
  const previewButton = page.getByTestId('import-preview-button')
  await expect(previewButton.locator('svg.lucide-list-checks')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-upload')).toHaveCount(0)
  await previewButton.click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(previewButton.locator('svg.lucide-refresh-cw')).toBeVisible()
  await expect(previewButton.locator('svg.lucide-list-checks')).toHaveCount(0)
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
  await expect(gpPreview.getByTestId('import-gp-notes-preview')).toContainText('Fret')
  await expect(gpPreview.getByTestId('import-gp-technical')).not.toHaveAttribute('open', '')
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
  await expect(gpPreview.locator('summary')).toBeVisible()
  const summaryHeight = await gpPreview.locator('summary').evaluate((element) => {
    return element.getBoundingClientRect().height
  })
  expect(summaryHeight).toBeGreaterThanOrEqual(24)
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
  await expect(page.getByTestId('import-warnings')).toContainText('Repeat structure was malformed')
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

test('keeps preview focus stable while busy and brings mobile results into view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByTestId('new-project-button').click()
  await page.getByTestId('import-name-input').fill('Mobile Preview Focus')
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

  let releasePreview = () => {}
  const previewGate = new Promise<void>((resolve) => {
    releasePreview = resolve
  })
  let markPreviewStarted = () => {}
  const previewStarted = new Promise<void>((resolve) => {
    markPreviewStarted = resolve
  })
  await page.route('**/api/v2/midi/preview', async (route) => {
    markPreviewStarted()
    await previewGate
    await route.continue()
  })

  const previewButton = page.getByTestId('import-preview-button')
  await previewButton.click()
  await previewStarted
  await expect(previewButton).toBeFocused()
  await expect(previewButton).not.toBeDisabled()
  releasePreview()

  const heading = page.locator('#import-preview-heading')
  await expect(heading).toBeFocused()
  const layout = await heading.evaluate((element) => {
    const scroller = element.closest('.rt-dialog-body')
    if (!(scroller instanceof HTMLElement)) throw new Error('Missing dialog scroller')
    const headingBox = element.getBoundingClientRect()
    const scrollerBox = scroller.getBoundingClientRect()
    return {
      scrollTop: scroller.scrollTop,
      headingTop: headingBox.top,
      scrollerTop: scrollerBox.top,
    }
  })
  expect(layout.scrollTop).toBeGreaterThan(0)
  expect(layout.headingTop).toBeGreaterThanOrEqual(layout.scrollerTop - 1)
  const excludeLabels = page.locator('.rt-mapping-exclude-label')
  await expect(excludeLabels.first()).toBeVisible()
  await expect(excludeLabels.first()).toHaveText('Exclude')
  const mappingOverflow = await page.getByTestId('import-preview').evaluate((element) => {
    const scroll = element.querySelector('.rt-mapping-scroll')
    return scroll instanceof HTMLElement ? scroll.scrollWidth - scroll.clientWidth : -1
  })
  expect(mappingOverflow).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 320, height: 700 })
  await expect(excludeLabels.first()).toBeVisible()
  await expect(excludeLabels.first()).toHaveText('Exclude')
  const narrowMappingOverflow = await page
    .getByTestId('import-preview')
    .evaluate((element) => {
      const scroll = element.querySelector('.rt-mapping-scroll')
      const dialogBody = element.closest('.rt-dialog-body')
      return {
        mapping: scroll instanceof HTMLElement ? scroll.scrollWidth - scroll.clientWidth : -1,
        dialog: dialogBody instanceof HTMLElement ? dialogBody.scrollWidth - dialogBody.clientWidth : -1,
      }
    })
  expect(narrowMappingOverflow.mapping).toBeLessThanOrEqual(1)
  expect(narrowMappingOverflow.dialog).toBeLessThanOrEqual(1)
  await page.unroute('**/api/v2/midi/preview')
})

test('mobile rows reveal long project names and collapse the riff strip', async ({ page }) => {
  const longName =
    'Shoegaze Clean Chorus With A Very Long Practice Project Name For Narrow Cards'
  await importGuitarProProject(page, longName, 'standard-gp7.gp')
  const row = page.getByTestId('project-row').filter({ hasText: longName }).first()
  await expect(row).toBeVisible()
  await expect(row).toHaveClass(/rt-project-row--truncated/)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await row.locator('.rt-project-row__meta').hover()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await row.locator('.rt-project-row__title').hover()
  await expect(page.getByRole('tooltip')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row).toHaveClass(/rt-project-row--truncated/)
  await expect(page.locator('.rt-lib-riff')).toBeHidden()
  expect(await row.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(170)
  const projectId = await row.locator('[data-project-id]').getAttribute('data-project-id')
  if (!projectId) throw new Error('Missing project ID')
  const reveal = page.getByTestId(`project-name-toggle-${projectId}`)
  await expect(reveal).toBeVisible()
  await reveal.click()
  await expect(reveal).toHaveAttribute('aria-expanded', 'true')
  await expect(row.getByTestId('project-full-name')).toHaveText(longName)
  await expect(row.getByTestId('project-full-name')).toBeVisible()
  await deleteProjectFromLibrary(page, longName)
})

test('load error explains recovery, keeps focus on failed Retry, and announces loaded projects on success', async ({ page }) => {
  const retryProjects = ['First Riff', 'Second Riff', 'Third Riff'].map((name, index) => ({
    id: `proj_retry_${index + 1}`,
    name,
    createdAt: `2026-12-24T10:0${index}:00Z`,
    updatedAt: `2026-12-24T10:0${index}:00Z`,
    audioDurationSec: 2,
    audioOriginalFilename: 'riff.wav',
    tabFormat: 'midi',
    tabTitle: 'riff.mid',
    measureCount: 2,
    noteCount: 4,
    tuningName: 'Standard E',
  }))
  let isAvailable = false
  let requestCount = 0
  await page.route('**/api/v2/projects', (route) => {
    requestCount += 1
    if (!isAvailable) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Temporarily unavailable' }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(retryProjects),
    })
  })
  await page.goto('/')
  const error = page.getByTestId('library-error')
  await expect(error).toBeVisible()
  await expect(error).toContainText(
    "RiffTrace couldn't read your projects from this computer. Try again. If it keeps happening, restart RiffTrace.",
  )
  const retryButton = error.getByRole('button', { name: 'Retry' })
  await expect(retryButton).toBeVisible()

  await retryButton.click()
  await expect(error).toBeVisible()
  await expect(error.getByRole('button', { name: 'Retry' })).toBeFocused()

  isAvailable = true
  await error.getByRole('button', { name: 'Retry' }).click()
  await expect(error).toHaveCount(0)
  await expect(page.getByTestId('project-row')).toHaveCount(3)
  await expect(page.getByTestId('library-announcement')).toHaveText('Projects loaded. 3 projects.')
  await expect(page.locator('[data-testid="project-list"] [data-project-id]').first()).toBeFocused()
  expect(requestCount).toBe(3)
  await page.unroute('**/api/v2/projects')
})

test('successful Retry with an empty Library announces zero projects and focuses the Projects heading', async ({ page }) => {
  let requestCount = 0
  await page.route('**/api/v2/projects', (route) => {
    requestCount += 1
    if (requestCount === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Temporarily unavailable' }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    })
  })
  await page.goto('/')
  const error = page.getByTestId('library-error')
  await expect(error).toBeVisible()
  await error.getByRole('button', { name: 'Retry' }).click()
  await expect(error).toHaveCount(0)
  await expect(page.getByText('No projects yet')).toBeVisible()
  await expect(page.getByTestId('library-announcement')).toHaveText('Projects loaded. 0 projects.')
  const heading = page.getByRole('heading', { name: 'Projects', level: 2 })
  await expect(heading).toHaveAttribute('tabindex', '-1')
  await expect(heading).toBeFocused()
  expect(requestCount).toBe(2)
  await page.unroute('**/api/v2/projects')
})

test('keeps a muted row chevron visible in both themes and adds an Open cue on narrow layouts', async ({ page }) => {
  const projectName = 'Row Chevron Visibility'
  await page.goto('/')
  await importGuitarProProject(page, projectName, 'standard-gp7.gp')
  const row = page.getByTestId('project-row').filter({ hasText: projectName })
  const cue = row.locator('.rt-project-row__go')
  const cueLabel = cue.locator('.rt-project-row__go-label')
  const readCue = () =>
    cue.evaluate((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      return {
        display: style.display,
        opacity: style.opacity,
        visibility: style.visibility,
        color: style.color,
        width: rect.width,
        height: rect.height,
      }
    })

  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect(cue).toHaveCSS('color', 'rgb(104, 97, 86)')
  const lightCue = await readCue()
  expect(lightCue.opacity).toBe('1')
  expect(lightCue.visibility).toBe('visible')
  expect(lightCue.width).toBeGreaterThan(0)
  await expect(cueLabel).toBeHidden()

  await page.getByTestId('command-bar-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(cue).toHaveCSS('color', 'rgb(153, 146, 135)')
  const darkCue = await readCue()
  expect(darkCue.opacity).toBe('1')
  expect(darkCue.visibility).toBe('visible')
  await expect(row).toBeVisible()
  await page.getByTestId('command-bar-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  for (const width of [1024, 720]) {
    await page.setViewportSize({ width, height: 900 })
    const cueAtWidth = await readCue()
    expect(cueAtWidth.display).not.toBe('none')
    expect(cueAtWidth.opacity).toBe('1')
    expect(cueAtWidth.width).toBeGreaterThan(0)
    await expect(cueLabel).toBeHidden()
  }

  for (const width of [640, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const narrowCue = await readCue()
    expect(narrowCue.display).not.toBe('none')
    expect(narrowCue.opacity).toBe('1')
    expect(narrowCue.width).toBeGreaterThan(0)
    await expect(cueLabel).toBeVisible()
    await expect(cueLabel).toHaveText('Open')
    await expect(cue.locator('svg.lucide-chevron-right')).toBeVisible()
    const overflow = await page
      .getByTestId('library-view')
      .evaluate((element) => element.scrollWidth - element.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const mobileHeight = await row.evaluate((element) => element.getBoundingClientRect().height)
  expect(mobileHeight).toBeLessThanOrEqual(170)
  await page.setViewportSize({ width: 320, height: 844 })
  const narrowHeight = await row.evaluate((element) => element.getBoundingClientRect().height)
  expect(narrowHeight).toBeLessThanOrEqual(210)
  await page.setViewportSize({ width: 1280, height: 800 })
  await deleteProjectFromLibrary(page, projectName)
})

test.describe('coarse pointer confirmation target', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('keeps the confirmation row and checkbox at touch size', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('new-project-button').click()
    await expect(page.getByTestId('import-dialog')).toBeVisible()
    await page.getByTestId('import-name-input').fill('Touch Confirmation Target')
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
    await expect(page.getByTestId('import-confirm-mapping')).toBeVisible()

    const coarseMetrics = await page.getByTestId('import-confirm-mapping').evaluate((checkbox) => {
      const row = checkbox.closest<HTMLElement>('.rt-confirm-row')
      const style = getComputedStyle(checkbox)
      return {
        isCoarse: matchMedia('(pointer: coarse)').matches,
        rowHeight: row?.getBoundingClientRect().height ?? 0,
        checkboxWidth: Number.parseFloat(style.width),
        checkboxHeight: Number.parseFloat(style.height),
      }
    })
    expect(coarseMetrics.isCoarse).toBe(true)
    expect(coarseMetrics.rowHeight).toBeGreaterThanOrEqual(44)
    expect(coarseMetrics.checkboxWidth).toBe(20)
    expect(coarseMetrics.checkboxHeight).toBe(20)
  })
})
