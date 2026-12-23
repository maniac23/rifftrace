import { expect, test, type Page } from '@playwright/test'
import {
  BACKEND_URL,
  deleteProjectFromLibrary,
  expectStudioNotDirty,
  expectStudioSourceConsistent,
  fetchPracticeProjectSnapshot,
  gpFixture,
  openStudioProject,
  readStudioSourceSeconds,
  seekStudioWaveform,
  selectPlaybackSpeed,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

const JOURNEY_AUDIO = 'practice-journey-audio.wav'
const JOURNEY_GP = 'practice-journey-gp8.gp'
const JOURNEY_AUDIO_SECONDS = 20.176

let backend: TestBackend

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

test('Slice 1 journey: import 20s guitar pair, align, loop with Pre-roll, change speeds and EQ, save and reopen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const projectName = 'Slice 1 Acceptance Journey'
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill(projectName)
  await page.getByTestId('import-audio-input').setInputFiles(gpFixture(JOURNEY_AUDIO))
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture(JOURNEY_GP))
  await page.getByTestId('import-preview-button').click()

  const gpPreview = page.getByTestId('import-gp-preview')
  await expect(gpPreview).toBeVisible()
  await expect(gpPreview).toContainText('Practice Journey')
  await expect(gpPreview).toContainText('GP8')
  await expect(gpPreview).toContainText('8 source → 8 expanded')
  await expect(page.getByTestId('import-warnings')).toContainText('Skipped track "Bass"')
  await expect(page.getByTestId('import-active-track-select').locator('option')).toHaveCount(2)
  await page.getByTestId('import-active-track-select').selectOption('track-2')
  await expect(page.getByTestId('import-active-track-select')).toHaveValue('track-2')
  await expect(page.getByTestId('import-confirm-gp-review')).toBeVisible()
  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const card = page.locator('[data-project-id]').filter({ hasText: projectName }).first()
  await expect(card).toBeVisible()
  const projectId = await card.getAttribute('data-project-id')
  if (!projectId) throw new Error('Missing created project id')
  await openStudioProject(page, projectName)

  await expect(page.getByTestId('studio-active-track')).toContainText('Rhythm Guitar')
  await expect(page.getByTestId('studio-score-measures')).toContainText('8 unrolled')
  await expect(page.getByTestId('studio-score-renderer').locator('svg').first()).toBeVisible()
  await expect(page.getByTestId('studio-score-cursor')).toBeVisible()
  await expect(page.getByTestId('studio-waveform')).toBeVisible()
  await expect(page.getByTestId('studio-waveform-playhead')).toBeVisible()
  await expect(page.getByTestId('studio-transport-unavailable')).toHaveCount(0)
  await expect(page.getByTestId('studio-transport-loading')).toHaveCount(0)

  const duration = Number.parseFloat(
    (await page.getByTestId('studio-audio-duration').textContent()) ?? '',
  )
  expect(duration).toBeCloseTo(JOURNEY_AUDIO_SECONDS, 1)
  const initialScoreSelection = (await page.getByTestId('studio-score-selection').textContent()) ?? ''
  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  await expect
    .poll(async () => (await page.getByTestId('studio-score-selection').textContent()) ?? '')
    .not.toBe(initialScoreSelection)
  await expect.poll(() => readStudioSourceSeconds(page)).toBeGreaterThan(9)
  await expectStudioSourceConsistent(page)

  // Pin one manual Sync Anchor at measure 1, then nudge offset and Tempo Scale until measure 5 aligns.
  const waveform = page.getByTestId('studio-waveform')
  await waveform.focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.25')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.50')
  const soughtAnchor = await readStudioSourceSeconds(page)
  expect(soughtAnchor).toBeCloseTo(0.5, 2)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Pinned')
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  await expect(page.getByTestId('studio-sync-anchors')).toContainText('Beat 0')
  await expect(page.getByTestId('studio-sync-anchors')).not.toContainText('No manual anchor recorded')
  await expect(page.getByTestId('studio-sync-anchor-marker')).toHaveCount(1)
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 1')

  await page.getByTestId('studio-sync-offset-minus-100').click()
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 2')
  for (let index = 0; index < 3; index += 1) {
    await page.getByTestId('studio-sync-scale-plus-1').click()
  }
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 5')
  await expect(page.getByTestId('studio-inspector-tempo-scale')).toContainText('1.03')
  await expect(page.getByTestId('studio-sync-anchor-marker')).toHaveCount(1)

  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  const alignedMeasureFive = await readStudioSourceSeconds(page)
  const tempoScale = 1.030301
  const anchorSource = soughtAnchor - 0.1
  const expectedMeasureFive = anchorSource + tempoScale * 9.6
  expect(Math.abs(alignedMeasureFive - 10.288)).toBeLessThan(0.03)
  expect(Math.abs(alignedMeasureFive - expectedMeasureFive)).toBeLessThan(0.03)

  // Session-only edits after this point must not write project state.
  const mutations: string[] = []
  page.on('request', (request) => {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
      && request.url().includes('/api/v2/projects/')
    ) {
      mutations.push(`${request.method()} ${request.url()}`)
    }
  })

  // Set a Measure loop region with Pre-roll, start outside it, and observe one context measure then wraps.
  const transport = page.getByTestId('studio-transport')
  await page.getByTestId('studio-loop-trigger').click()
  await page.getByTestId('studio-loop-measure-start').selectOption('2')
  await page.getByTestId('studio-loop-measure-end').selectOption('2')
  await page.getByTestId('studio-loop-pre-roll').click()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('studio-loop-enabled')).toHaveAttribute('aria-checked', 'true')
  await expectLoopSourceBound(page, 'studio-loop-source-bounds', anchorSource + tempoScale * 4.8)
  await expect(page.getByTestId('studio-loop-pre-roll-context')).toContainText('0:02')
  await expect(page.getByTestId('studio-loop-pre-roll-context')).toContainText('0:05')
  await page.keyboard.press('Escape')
  await expect(transport).toHaveAttribute('data-loop-enabled', 'true')
  await expect(page.getByTestId('studio-waveform-loop-region')).toBeVisible()
  await expect(page.getByTestId('studio-waveform-preroll-region')).toBeVisible()
  await expect(page.getByTestId('studio-score-loop-region')).toBeVisible()
  const loopStart = anchorSource + tempoScale * 4.8
  const loopEnd = anchorSource + tempoScale * 7.2
  const startHandleBox = await page.getByTestId('studio-loop-handle-start').boundingBox()
  const endHandleBox = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(startHandleBox).not.toBeNull()
  expect(endHandleBox).not.toBeNull()

  await seekStudioWaveform(page, 0.5 / duration)
  expect(await readStudioSourceSeconds(page)).toBeLessThan(1)
  await page.evaluate(() => {
    const win = window as unknown as {
      __sliceJourneyLoopLog: Array<{ phase: string; source: string; wrap: number }>
      __sliceJourneyLoopTimer: number | undefined
    }
    win.__sliceJourneyLoopLog = []
    window.clearInterval(win.__sliceJourneyLoopTimer)
    win.__sliceJourneyLoopTimer = window.setInterval(() => {
      const transportNode = document.querySelector('[data-testid="studio-transport"]')
      const sourceNode = document.querySelector('[data-testid="studio-source-time"]')
      win.__sliceJourneyLoopLog.push({
        phase: transportNode?.getAttribute('data-loop-phase') ?? '',
        source: sourceNode?.textContent?.trim() ?? '',
        wrap: Number(transportNode?.getAttribute('data-loop-wrap-count') ?? '0'),
      })
    }, 20)
  })

  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Pause')
  await expect(transport).toHaveAttribute('data-loop-phase', 'pre-roll', { timeout: 5_000 })
  await expect
    .poll(() => readStudioSourceSeconds(page), { timeout: 5_000 })
    .toBeGreaterThan(anchorSource + tempoScale * 2.4 - 0.1)
  expect(await readStudioSourceSeconds(page)).toBeLessThan(loopStart + 0.15)
  await expect(page.getByTestId('studio-waveform-playhead')).toBeVisible()
  await expect(page.getByTestId('studio-score-cursor')).toBeVisible()
  await expect(page.getByTestId('studio-waveform-preroll-region')).toBeVisible()

  await expect(transport).toHaveAttribute('data-loop-phase', 'loop', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-wrap-count', '1', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
  await expect(transport).toHaveAttribute('data-loop-wrap-count', '2', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
  const loopedSeconds = await readStudioSourceSeconds(page)
  expect(loopedSeconds).toBeGreaterThanOrEqual(loopStart - 0.15)
  expect(loopedSeconds).toBeLessThanOrEqual(loopEnd + 0.15)
  await expectPlayheadInsideLoop(page)

  const loopLog = await page.evaluate(() => {
    const win = window as unknown as {
      __sliceJourneyLoopLog: Array<{ phase: string; source: string; wrap: number }>
      __sliceJourneyLoopTimer: number | undefined
    }
    window.clearInterval(win.__sliceJourneyLoopTimer)
    win.__sliceJourneyLoopTimer = undefined
    return win.__sliceJourneyLoopLog
  })
  expect(loopLog.some((entry) => entry.phase === 'pre-roll')).toBe(true)
  expect(loopLog.some((entry) => entry.phase === 'loop' && entry.wrap >= 1)).toBe(true)
  const firstLoopIndex = loopLog.findIndex((entry) => entry.phase === 'loop')
  expect(firstLoopIndex).toBeGreaterThan(loopLog.findIndex((entry) => entry.phase === 'pre-roll'))
  expect(
    loopLog
      .slice(firstLoopIndex)
      .some((entry) => entry.phase === 'pre-roll'),
  ).toBe(false)

  // Change speeds 100 -> 65 -> 50 -> 80 while playing; playback, loop phase, and cursor alignment hold.
  await page.evaluate(() => {
    const win = window as unknown as {
      __sliceJourneySpeedLog: Array<{ phase: string; source: number }>
      __sliceJourneySpeedTimer: number | undefined
    }
    win.__sliceJourneySpeedLog = []
    window.clearInterval(win.__sliceJourneySpeedTimer)
    win.__sliceJourneySpeedTimer = window.setInterval(() => {
      const transportNode = document.querySelector('[data-testid="studio-transport"]')
      const sourceText = document.querySelector('[data-testid="studio-source-time"]')?.textContent ?? '0:00.00'
      const [minutes, seconds] = sourceText.trim().split(':')
      win.__sliceJourneySpeedLog.push({
        phase: transportNode?.getAttribute('data-loop-phase') ?? '',
        source: Number(minutes) * 60 + Number(seconds),
      })
    }, 30)
  })
  for (const speed of ['0.65', '0.5', '0.8'] as const) {
    await selectPlaybackSpeed(page, speed)
    await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Pause')
    await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
    await expect(page.getByTestId('studio-score-cursor')).toBeVisible()
    await expectPlayheadInsideLoop(page)
  }
  const speedLog = await page.evaluate(() => {
    const win = window as unknown as {
      __sliceJourneySpeedLog: Array<{ phase: string; source: number }>
      __sliceJourneySpeedTimer: number | undefined
    }
    window.clearInterval(win.__sliceJourneySpeedTimer)
    win.__sliceJourneySpeedTimer = undefined
    return win.__sliceJourneySpeedLog
  })
  expect(speedLog.length).toBeGreaterThan(0)
  expect(speedLog.every((entry) => entry.phase === 'loop')).toBe(true)
  expect(
    speedLog.every((entry) => entry.source >= loopStart - 0.2 && entry.source <= loopEnd + 0.2),
  ).toBe(true)
  const handleStartAfterSpeed = await page.getByTestId('studio-loop-handle-start').boundingBox()
  const handleEndAfterSpeed = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(Math.abs(handleStartAfterSpeed!.x - startHandleBox!.x)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(handleEndAfterSpeed!.x - endHandleBox!.x)).toBeLessThanOrEqual(0.5)

  await page.getByTestId('studio-transport-stop').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Play')
  await expect(transport).toHaveAttribute('data-loop-phase', '')

  // Change all three Pocket EQ bands, bypass, and reset; session state never dirties the project.
  const eqTrigger = page.getByTestId('studio-eq-trigger')
  const eqPopover = page.getByTestId('studio-eq-popover')
  const lowCut = page.getByTestId('studio-eq-low-cut')
  const midGain = page.getByTestId('studio-eq-mid-gain')
  const highCut = page.getByTestId('studio-eq-high-cut')
  const bypass = page.getByRole('switch', { name: 'Bypass Pocket EQ' })
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'false')
  await eqTrigger.click()
  await expect(eqPopover).toBeVisible()
  await lowCut.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(lowCut).toHaveValue('100')
  await midGain.focus()
  await page.keyboard.press('ArrowRight')
  await expect(midGain).toHaveValue('3')
  await highCut.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(highCut).toHaveValue('6250')
  await expect(eqTrigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 100 Hz, mid focus +3.0 dB, high-cut 6.25 kHz',
  )
  await bypass.click()
  await expect(bypass).toHaveAttribute('aria-checked', 'true')
  await expect(bypass).toHaveText('Bypassed')
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'true')
  await page.getByTestId('studio-eq-reset').click()
  await expect(bypass).toHaveAttribute('aria-checked', 'false')
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'false')
  await expect(eqTrigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )
  await page.keyboard.press('Escape')
  await expect(eqPopover).toHaveCount(0)
  await expect(eqTrigger).toBeFocused()
  expect(mutations).toEqual([])

  // Save after the session-only loop, speed, and EQ changes; only alignment persists.
  await page.getByTestId('studio-sync-save').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
  await expectStudioNotDirty(page)
  const savedSnapshot = await fetchPracticeProjectSnapshot(page, projectId)
  const savedProjectResponse = await page.request.get(
    `${BACKEND_URL}/api/v2/projects/${projectId}`,
  )
  expect(savedProjectResponse.ok()).toBe(true)
  const savedProject = (await savedProjectResponse.json()) as {
    sourceAudio: { originalFilename: string; durationSec: number }
    importedTab: {
      originalFilename: string
      activeTrackId: string
      measures: unknown[]
    }
    alignment: {
      anchorRevision: number
      tempoScale: { numerator: number; denominator: number }
      anchors: Array<{ scoreBeat: { numerator: number; denominator: number }; sourceSeconds: number }>
    }
  }
  expect(savedProject.sourceAudio.originalFilename).toBe(JOURNEY_AUDIO)
  expect(savedProject.sourceAudio.durationSec).toBeCloseTo(JOURNEY_AUDIO_SECONDS, 1)
  expect(savedProject.importedTab.originalFilename).toBe(JOURNEY_GP)
  expect(savedProject.importedTab.activeTrackId).toBe('track-2')
  expect(savedProject.importedTab.measures).toHaveLength(8)
  expect(savedProject.alignment.anchorRevision).toBe(5)
  expect(savedProject.alignment.anchors).toHaveLength(1)
  expect(savedProject.alignment.anchors[0]!.scoreBeat).toEqual({ numerator: 0, denominator: 1 })
  expect(savedProject.alignment.anchors[0]!.sourceSeconds).toBeCloseTo(anchorSource, 2)
  expect(savedProject.alignment.tempoScale).toEqual({ numerator: 1030301, denominator: 1000000 })
  expect(JSON.stringify(savedProject)).not.toMatch(
    /loopRegion|preRoll|playbackSpeed|pocketEq|lowCutHz|midGainDb|highCutHz|bypass/i,
  )
  mutations.length = 0
  expect(await fetchPracticeProjectSnapshot(page, projectId)).toEqual(savedSnapshot)

  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await openStudioProject(page, projectName)

  // Persisted audio, tab, and alignment restore; loop, Pre-roll, speed, and EQ return to defaults.
  await expect(page.getByTestId('studio-active-track')).toContainText('Rhythm Guitar')
  await expect(page.getByTestId('studio-score-measures')).toContainText('8 unrolled')
  await expect(page.getByTestId('studio-audio-duration')).toContainText(duration.toFixed(2))
  await expect(page.getByTestId('studio-sync-state')).toHaveText('Pinned')
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
  await expect(page.getByTestId('studio-inspector-sync-revision')).toContainText('Revision 5')
  await expect(page.getByTestId('studio-inspector-tempo-scale')).toContainText('1.03')
  await expect(page.getByTestId('studio-sync-anchors')).toContainText('Beat 0')
  await expect(page.getByTestId('studio-sync-anchor-marker')).toHaveCount(1)
  await page.getByTestId('studio-measure-5').click()
  await expect(page.getByTestId('studio-score-selection')).toContainText('Measure 5')
  expect(Math.abs((await readStudioSourceSeconds(page)) - alignedMeasureFive)).toBeLessThan(0.03)
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-enabled', 'false')
  await expect(page.getByTestId('studio-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-speed-trigger')).toContainText('100%')
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-eq-bypassed', 'false')
  await eqTrigger.click()
  await expect(page.getByTestId('studio-loop-trigger')).toBeVisible()
  await expect(lowCut).toHaveAttribute('aria-valuetext', '90 Hz')
  await expect(midGain).toHaveAttribute('aria-valuetext', '+2.5 dB')
  await expect(highCut).toHaveAttribute('aria-valuetext', '6.5 kHz')
  await expect(bypass).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  expect(await fetchPracticeProjectSnapshot(page, projectId)).toEqual(savedSnapshot)
  expect(mutations).toEqual([])

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

test('Slice 1 accessibility, responsive, theme, and deferred-feature surface audit', async ({
  page,
}) => {
  const projectName = 'Slice 1 Surface Audit'
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const forbiddenLegacyAction =
    /auto[- ]?transcri|transcrib|analysis|quantiz|note edit|note review|undo|redo|export|diagnostic|flag review|verification/i
  await expect(page.getByRole('button', { name: forbiddenLegacyAction })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: forbiddenLegacyAction })).toHaveCount(0)
  await expect(
    page.getByText(
      /auto[- ]?transcri|analysis settings|quantization settings|upload dropzone|note editor|note list|undo|redo|export menu/i,
    ),
  ).toHaveCount(0)
  await page.getByTestId('new-project-button').click()
  await page.getByTestId('import-name-input').fill(projectName)
  await page.getByTestId('import-audio-input').setInputFiles(gpFixture(JOURNEY_AUDIO))
  await page.getByTestId('import-tab-input').setInputFiles(gpFixture('complex-gp8.gp'))
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-gp-preview')).toBeVisible()
  await page.getByTestId('import-confirm-gp-review').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()
  await openStudioProject(page, projectName)

  const studio = page.getByTestId('studio-desk')
  const transport = page.getByTestId('studio-transport')
  const playButton = page.getByTestId('studio-transport-play')
  const deck = page.getByTestId('studio-inspector-dock')

  // Studio desk fidelity: no prototype chrome or deferred feature surfaces at wide width.
  await expect(studio).not.toContainText(/prototype|demo mode|mockup|lorem ipsum/i)
  await expect(page.getByTestId('studio-inspector')).toBeVisible()
  await expect(deck).toBeVisible()
  await expect(page.getByTestId('studio-sync-anchors')).toContainText('No manual anchor recorded')
  await expect(page.getByTestId('studio-inspector')).toContainText('Single-anchor affine')
  await expect(page.getByRole('button', { name: /add anchor|new anchor/i })).toHaveCount(0)
  await expect(page.getByTestId('studio-score-surface')).toBeVisible()
  await expect(page.getByTestId('studio-waveform')).toBeVisible()
  await expect(page.getByTestId('studio-score-cursor')).toBeVisible()
  await expect(page.getByTestId('studio-waveform-playhead')).toBeVisible()
  const forbiddenButton =
    /auto[- ]?transcri|transcrib|analysis|export|undo|redo|record|mute|solo|tab synth|a\/b|mix|ascii|quantiz|note edit|note review|diagnostic|flag review|verification|checks|import ascii/i
  await expect(page.getByRole('button', { name: forbiddenButton })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: forbiddenButton })).toHaveCount(0)
  await expect(
    page.getByText(
      /auto[- ]?transcri|Verification Findings|Verification Checks|Tab Synth|A\/B Listening|export menu|diagnostic/i,
    ),
  ).toHaveCount(0)
  await expect(page.getByTestId('studio-inspector').getByRole('tab')).toHaveCount(0)
  await expect(
    page.getByText(
      /note editor|note list|note review|tuning editor|analysis settings|quantization settings|undo|redo/i,
    ),
  ).toHaveCount(0)
  await expect(
    page.locator('a[href*="/transcri"], [data-testid*="transcri"], [aria-label*="transcri" i]'),
  ).toHaveCount(0)

  // Visible controls and form fields expose accessible names.
  const unlabeledControls = await studio.locator('button:visible, input:visible, select:visible').evaluateAll(
    (controls) =>
      controls
        .filter((control) => {
          const element = control as HTMLButtonElement | HTMLInputElement | HTMLSelectElement
          const ariaLabel = element.getAttribute('aria-label')?.trim()
          const labelledBy = element.getAttribute('aria-labelledby')?.trim()
          const labels = 'labels' in element ? element.labels?.length ?? 0 : 0
          const text = element.textContent?.trim()
          return !ariaLabel && !labelledBy && labels === 0 && !text
        })
        .map((control) => control.outerHTML.slice(0, 120)),
  )
  expect(unlabeledControls).toEqual([])

  // Keyboard play/pause, protected controls, and popover Escape focus return.
  await page.getByTestId('studio-score-surface').focus()
  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Pause')
  await page.keyboard.press('Space')
  await expect(playButton).toHaveAttribute('aria-label', 'Resume')
  await page.getByTestId('studio-transport-stop').click()
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')

  await page.getByTestId('command-bar-rename-project').click()
  await expect(page.getByTestId('rename-dialog')).toBeVisible()
  const renameInput = page.getByTestId('rename-input')
  await expect(renameInput).toBeFocused()
  await renameInput.press('End')
  await page.keyboard.press('Space')
  await page.waitForTimeout(100)
  await expect(playButton).toHaveAttribute('aria-label', 'Play')
  await expect(page.getByTestId('studio-source-time')).toHaveText('0:00.00')
  expect(await renameInput.inputValue()).toMatch(/ $/)
  await page.getByTestId('rename-cancel').click()
  await expect(renameInput).toHaveCount(0)
  await expect(page.getByTestId('command-bar-rename-project')).toBeFocused()

  await page.getByTestId('studio-speed-trigger').click()
  await expect(page.getByTestId('studio-speed-popover')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-speed-popover')).toHaveCount(0)
  await expect(page.getByTestId('studio-speed-trigger')).toBeFocused()

  // Focus visibility on a keyboard-focused transport control.
  await playButton.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(playButton).toBeFocused()
  const focusStyle = await playButton.evaluate((element) => {
    const style = getComputedStyle(element)
    return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth }
  })
  expect(focusStyle.outlineStyle).not.toBe('none')
  expect(Number.parseFloat(focusStyle.outlineWidth)).toBeGreaterThan(0)

  // Wide width in both themes keeps layout within the viewport and switches theme tokens.
  for (const theme of ['dark', 'light'] as const) {
    const currentTheme = await page.locator('html').getAttribute('data-theme')
    if (currentTheme !== theme) {
      await page.getByTestId('studio-theme-toggle').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
    await expect(studio).toBeVisible()
    await expect(page.getByTestId('studio-score-surface')).toBeVisible()
    await expect(page.getByTestId('studio-waveform')).toBeVisible()
    await expect(transport).toBeVisible()
    await expect(deck).toBeVisible()
    const dockBox = await deck.boundingBox()
    expect(Math.round(dockBox!.width)).toBe(360)
    const themeBackground = await page.locator('body').evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    )
    expect(themeBackground).not.toBe('rgba(0, 0, 0, 0)')
  }

  // Narrow width opens with the Inspector closed by default; both themes still lay out cleanly.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-inspector-dock')).toHaveCount(0)
  const toggle = page.getByTestId('studio-inspector-toggle')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('studio-inspector-drawer')).toHaveCount(0)
  const narrowOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(narrowOverflow).toBeLessThanOrEqual(1)
  await expect(page.getByTestId('studio-score-surface')).toBeVisible()
  await expect(page.getByTestId('studio-waveform')).toBeVisible()
  await expect(transport).toBeVisible()
  const narrowBackground = await page.locator('body').evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  )
  expect(narrowBackground).not.toBe('rgba(0, 0, 0, 0)')

  await toggle.click()
  const drawer = page.getByTestId('studio-inspector-drawer')
  await expect(drawer).toBeVisible()
  await expect(drawer).toHaveAttribute('role', 'dialog')
  await expect(drawer).toHaveAttribute('aria-modal', 'true')
  expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press('Tab')
    expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }
  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const narrowLightBackground = await page.locator('body').evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  )
  expect(narrowLightBackground).not.toBe(narrowBackground)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toBeFocused()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

async function expectPlayheadInsideLoop(page: Page): Promise<void> {
  const playheadBox = await page.getByTestId('studio-waveform-playhead').boundingBox()
  const regionBox = await page.getByTestId('studio-waveform-loop-region').boundingBox()
  expect(playheadBox).not.toBeNull()
  expect(regionBox).not.toBeNull()
  expect(playheadBox!.x + playheadBox!.width / 2).toBeGreaterThanOrEqual(regionBox!.x - 8)
  expect(playheadBox!.x + playheadBox!.width / 2).toBeLessThanOrEqual(
    regionBox!.x + regionBox!.width + 8,
  )
}

async function expectLoopSourceBound(
  page: Page,
  testId: string,
  expectedSeconds: number,
): Promise<void> {
  const text = (await page.getByTestId(testId).textContent()) ?? ''
  const clocks = [...text.matchAll(/(\d+):(\d{2})\.(\d{2})/g)].map(
    (match) => Number(match[1]) * 60 + Number(match[2]) + Number(match[3]) / 100,
  )
  expect(clocks.length).toBeGreaterThanOrEqual(2)
  expect(clocks[0]!).toBeCloseTo(expectedSeconds, 1)
  expect(clocks[1]!).toBeCloseTo(expectedSeconds + 2.472, 1)
}
