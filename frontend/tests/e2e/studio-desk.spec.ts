import { expect, test } from '@playwright/test'
import {
  deleteProjectFromLibrary,
  importGuitarProProject,
  openStudioProject,
  PLAYBACK_SPEED_LABELS,
  readStudioSourceSeconds,
  seekStudioWaveform,
  selectPlaybackSpeed,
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
  expect(Math.round(dockBox!.width)).toBe(340)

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
  const lightBackground = await scoreCard.evaluate((element) => getComputedStyle(element).backgroundColor)
  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const darkBackground = await scoreCard.evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(darkBackground).not.toBe(lightBackground)
  await expect(page.getByTestId('studio-theme-toggle')).toHaveAttribute(
    'aria-label',
    'Switch to light theme',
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
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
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
