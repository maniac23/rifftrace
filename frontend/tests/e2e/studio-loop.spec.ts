import { expect, test, type Page } from '@playwright/test'
import {
  deleteProjectFromLibrary,
  fetchPracticeProjectSnapshot,
  importMidiAndOpenStudioProject,
  openStudioProject,
  pinAndSaveSyncAlignment,
  readStudioSourceSeconds,
  seekStudioWaveform,
  selectPlaybackSpeed,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

let backend: TestBackend

const AUDIO_DURATION_SECONDS = 24
const NOTE_COUNT = 32
const LOOP_MIDI_NOTES = Array.from({ length: NOTE_COUNT }, (_, index) => 60 + (index % 12))

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

interface LoopLogEntry {
  phase: string | null
  sourceText: string
}

async function startLoopLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as {
      __rifftraceLoopLog: Array<{ phase: string | null; sourceText: string }>
      __rifftraceLoopTimer: number | undefined
    }
    win.__rifftraceLoopLog = []
    window.clearInterval(win.__rifftraceLoopTimer)
    win.__rifftraceLoopTimer = window.setInterval(() => {
      const transport = document.querySelector('[data-testid="studio-transport"]')
      const time = document.querySelector('[data-testid="studio-source-time"]')
      win.__rifftraceLoopLog.push({
        phase: transport?.getAttribute('data-loop-phase') ?? null,
        sourceText: time?.textContent?.trim() ?? '0:00.00',
      })
    }, 20)
  })
}

async function stopLoopLog(page: Page): Promise<LoopLogEntry[]> {
  return page.evaluate(() => {
    const win = window as unknown as {
      __rifftraceLoopLog: LoopLogEntry[]
      __rifftraceLoopTimer: number | undefined
    }
    window.clearInterval(win.__rifftraceLoopTimer)
    win.__rifftraceLoopTimer = undefined
    return win.__rifftraceLoopLog
  })
}

function trackProjectMutations(page: Page): string[] {
  const mutations: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.includes('/api/v2/')) return
    const method = request.method()
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push(`${method} ${url}`)
    }
  })
  return mutations
}

test('Loop popover, Measure/Free modes, shared handles, single-open popovers, and reopen defaults are session-only', async ({
  page,
}) => {
  const projectName = 'Loop Session Only'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    LOOP_MIDI_NOTES,
    AUDIO_DURATION_SECONDS,
  )
  await expect(page.getByTestId('studio-measure-6')).toBeVisible()
  await expect(page.getByTestId('studio-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-loop-handle-end')).toHaveCount(0)
  await expect(page.getByTestId('studio-transport')).not.toContainText('placeholder')

  const savedBefore = await fetchPracticeProjectSnapshot(page, projectId)
  const mutations = trackProjectMutations(page)

  await expect(page.getByTestId('studio-loop-trigger')).toHaveAttribute('aria-pressed', 'false')
  await page.getByTestId('studio-measure-4').click()
  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-popover')).toBeVisible()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'false')

  await page.getByTestId('studio-loop-measure-start').selectOption('3')
  await page.getByTestId('studio-loop-measure-end').selectOption('4')
  await expect(page.getByTestId('studio-loop-enabled')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('studio-loop-trigger')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-enabled', 'true')
  await expect(page.getByTestId('studio-loop-bounds-readout')).toContainText('12 → 20')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:06.00')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:10.00')

  await expect(page.getByTestId('studio-waveform-loop-region')).toBeVisible()
  await expect(page.getByTestId('studio-loop-handle-start')).toBeVisible()
  await expect(page.getByTestId('studio-loop-handle-end')).toBeVisible()
  await expect(page.getByTestId('studio-score-loop-region')).toBeVisible()
  await expect(page.getByTestId('studio-score-loop-handle-start')).toBeVisible()
  await expect(page.getByTestId('studio-score-loop-handle-end')).toBeVisible()

  await page.getByTestId('studio-loop-pre-roll').click()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('studio-waveform-preroll-region')).toBeVisible()
  await expect(page.getByTestId('studio-loop-pre-roll-context')).toContainText('0:04.00')
  await expect(page.getByTestId('studio-loop-pre-roll-context')).toContainText('0:06.00')

  // Only one transport popover open at a time across Loop, Speed, and Sync.
  await page.getByTestId('studio-speed-trigger').click()
  await expect(page.getByTestId('studio-speed-popover')).toBeVisible()
  await expect(page.getByTestId('studio-loop-popover')).toHaveCount(0)

  await page.getByTestId('studio-sync-popover-trigger').click()
  await expect(page.getByTestId('studio-sync-popover')).toBeVisible()
  await expect(page.getByTestId('studio-speed-popover')).toHaveCount(0)

  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-popover')).toBeVisible()
  await expect(page.getByTestId('studio-sync-popover')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-loop-popover')).toHaveCount(0)
  await expect(page.getByTestId('studio-loop-trigger')).toBeFocused()

  // Selected loop marker keeps label visible; unselected reveals label on hover/focus.
  await page.getByTestId('studio-loop-handle-start').click()
  await expect(page.getByTestId('studio-loop-handle-start')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('studio-loop-handle-label-start')).toHaveCSS('opacity', '1')
  await expect(page.getByTestId('studio-loop-handle-label-end')).toHaveCSS('opacity', '0')
  await page.getByTestId('studio-loop-handle-end').hover()
  await expect(page.getByTestId('studio-loop-handle-label-end')).toHaveCSS('opacity', '1')

  // Measure keyboard editing on waveform handle and score handle share session state.
  await page.getByTestId('studio-loop-handle-end').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('studio-loop-handle-end')).toHaveAttribute(
    'aria-label',
    /Measure 6/,
  )
  await page.getByTestId('studio-score-loop-handle-start').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('studio-score-loop-handle-start')).toHaveAttribute(
    'aria-label',
    /Measure 3/,
  )

  // Switch to Free mode and snap exact reduced rational Beats at 1/960 UI resolution.
  await page.getByTestId('studio-loop-trigger').click()
  await page.getByTestId('studio-loop-mode-free').click()
  await expect(page.getByTestId('studio-loop-mode-free')).toHaveAttribute('aria-checked', 'true')
  const startInput = page.getByTestId('studio-loop-free-start')
  const endInput = page.getByTestId('studio-loop-free-end')
  await startInput.fill('8.125')
  await startInput.press('Enter')
  await endInput.fill('12.5')
  await endInput.press('Enter')
  await expect(page.getByTestId('studio-loop-exact-bounds')).toContainText('65/8 → 25/2')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:04.06')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:06.25')

  // Non-reducible 1/960 tick grid resolution.
  await startInput.fill('12.1006')
  await startInput.press('Enter')
  await endInput.fill('20')
  await endInput.press('Enter')
  await expect(page.getByTestId('studio-loop-exact-bounds')).toContainText('11617/960 → 20')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-loop-popover')).toHaveCount(0)

  await selectPlaybackSpeed(page, '0.65')
  await expectStudioNotDirty(page)
  expect(mutations).toEqual([])
  expect(await fetchPracticeProjectSnapshot(page, projectId)).toEqual(savedBefore)

  // Reopen from Library restores persisted project/alignment while loop/pre-roll/speed reset.
  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await openStudioProject(page, projectName)
  await expect(page.getByTestId('studio-loop-trigger')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('studio-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-speed-trigger')).toContainText('100%')
  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  expect(await fetchPracticeProjectSnapshot(page, projectId)).toEqual(savedBefore)

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

async function expectStudioNotDirty(page: Page): Promise<void> {
  // Alignment is clean (loop/pre-roll/speed never dirty Sync Map or block leaving).
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
}

test('Measure loop plays one Pre-roll on entry, wraps repeatedly without replay, resumes, and honors speed and waveform seeks', async ({
  page,
}) => {
  const projectName = 'Loop Playback Journey'
  await importMidiAndOpenStudioProject(
    page,
    projectName,
    LOOP_MIDI_NOTES,
    AUDIO_DURATION_SECONDS,
  )
  await expect(page.getByTestId('studio-measure-5')).toBeVisible()
  const mutations = trackProjectMutations(page)

  // Measure 4 (index 3): Beat 12..16 -> Source 6..8 s; Pre-roll context Measure 3 -> Source 4 s.
  await page.getByTestId('studio-loop-trigger').click()
  await page.getByTestId('studio-loop-measure-start').selectOption('3')
  await page.getByTestId('studio-loop-measure-end').selectOption('3')
  await page.getByTestId('studio-loop-pre-roll').click()
  await expect(page.getByTestId('studio-loop-pre-roll')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  const transport = page.getByTestId('studio-transport')
  const startLoopHandleBox = await page.getByTestId('studio-loop-handle-start').boundingBox()
  const endLoopHandleBox = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(startLoopHandleBox).not.toBeNull()
  expect(endLoopHandleBox).not.toBeNull()

  // Start outside [A, B) before Pre-roll.
  await seekStudioWaveform(page, 0.4 / AUDIO_DURATION_SECONDS)
  expect(await readStudioSourceSeconds(page)).toBeLessThan(1)

  await startLoopLog(page)
  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Pause')
  await expect(transport).toHaveAttribute('data-loop-phase', 'pre-roll', { timeout: 5_000 })
  await expect
    .poll(async () => readStudioSourceSeconds(page), { timeout: 5_000 })
    .toBeGreaterThan(3.8)
  expect(await readStudioSourceSeconds(page)).toBeLessThan(6.5)

  await expect(transport).toHaveAttribute('data-loop-phase', 'loop', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-wrap-count', '1', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
  await expect(transport).toHaveAttribute('data-loop-wrap-count', '2', { timeout: 10_000 })
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
  const loopingSeconds = await readStudioSourceSeconds(page)
  expect(loopingSeconds).toBeGreaterThanOrEqual(5.8)
  expect(loopingSeconds).toBeLessThanOrEqual(8.2)
  await expectStudioSourceConsistentDuringLoop(page)
  const firstLog = await stopLoopLog(page)
  expect(firstLog.some((entry) => entry.phase === 'pre-roll')).toBe(true)
  // Once loop phase begins, Pre-roll never returns during wraps.
  expect(
    firstLog.some(
      (entry, index) =>
        entry.phase === 'pre-roll'
        && firstLog.slice(0, index).some((prior) => prior.phase === 'loop'),
    ),
  ).toBe(false)

  // Pause/Resume continues from paused position inside loop without restarting Pre-roll.
  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Resume')
  const pausedSeconds = await readStudioSourceSeconds(page)
  await page.waitForTimeout(350)
  expect(Math.abs((await readStudioSourceSeconds(page)) - pausedSeconds)).toBeLessThanOrEqual(0.02)
  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Pause')
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop')

  // Playback Speed changes never move loop bounds or jump playhead back to Pre-roll.
  await startLoopLog(page)
  for (const speed of ['0.65', '0.5', '0.8', '1'] as const) {
    await selectPlaybackSpeed(page, speed)
    await expect(transport).toHaveAttribute('data-loop-phase', 'loop')
  }
  const speedLog = await stopLoopLog(page)
  expect(speedLog.every((entry) => entry.phase === 'loop')).toBe(true)
  const startHandleAfterSpeed = await page.getByTestId('studio-loop-handle-start').boundingBox()
  const endHandleAfterSpeed = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(Math.abs(startHandleAfterSpeed!.x - startLoopHandleBox!.x)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(endHandleAfterSpeed!.x - endLoopHandleBox!.x)).toBeLessThanOrEqual(0.5)

  // Clicking the waveform seeks in Source Time even while looping.
  await seekStudioWaveform(page, 7.2 / AUDIO_DURATION_SECONDS)
  await expect
    .poll(async () => readStudioSourceSeconds(page))
    .toBeGreaterThanOrEqual(7.0)
  expect(await readStudioSourceSeconds(page)).toBeLessThan(8.2)

  // Stop returns to start and clears entry; next Play from outside re-enters Pre-roll once.
  await page.getByTestId('studio-transport-stop').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Play')
  await expect(transport).toHaveAttribute('data-loop-phase', 'none')
  expect(await readStudioSourceSeconds(page)).toBe(0)
  await page.getByTestId('studio-transport-play').click()
  await expect(transport).toHaveAttribute('data-loop-phase', 'pre-roll', { timeout: 5_000 })
  await page.getByTestId('studio-transport-stop').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Play')
  await expect(transport).toHaveAttribute('data-loop-phase', 'none')

  // Play from inside [A, B) starts at the playhead without Pre-roll.
  await seekStudioWaveform(page, 7.0 / AUDIO_DURATION_SECONDS)
  await expect
    .poll(async () => readStudioSourceSeconds(page))
    .toBeGreaterThanOrEqual(6.5)
  await expect
    .poll(async () => readStudioSourceSeconds(page))
    .toBeLessThan(8)
  await startLoopLog(page)
  await page.getByTestId('studio-transport-play').click()
  await expect(transport).toHaveAttribute('data-loop-phase', 'loop', { timeout: 5_000 })
  await expect(transport).toHaveAttribute('data-loop-wrap-count', '1', { timeout: 8_000 })
  const insideLog = await stopLoopLog(page)
  expect(insideLog.some((entry) => entry.phase === 'pre-roll'), JSON.stringify(insideLog.slice(0, 6))).toBe(false)
  await page.getByTestId('studio-transport-stop').click()

  expect(mutations).toEqual([])

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})

async function expectStudioSourceConsistentDuringLoop(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const clocks = await page.evaluate(() => {
        const transportText = document.querySelector('[data-testid="studio-transport-source-time"]')?.textContent ?? ''
        const sourceText = document.querySelector('[data-testid="studio-source-time"]')?.textContent ?? ''
        const parse = (value: string): number => {
          const match = value.trim().match(/(\d+):(\d+(?:\.\d+)?)/)
          return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN
        }
        return Math.abs(parse(transportText) - parse(sourceText))
      })
      return clocks
    })
    .toBeLessThanOrEqual(0.011)
}

test('Free loop drag, score handles, clearing, degenerate notice, and alignment re-resolution work end to end', async ({
  page,
}) => {
  const projectName = 'Loop Handles and Alignment'
  const projectId = await importMidiAndOpenStudioProject(
    page,
    projectName,
    LOOP_MIDI_NOTES,
    AUDIO_DURATION_SECONDS,
  )
  await expect(page.getByTestId('studio-measure-5')).toBeVisible()

  // Free Loop Region from popover with exact rational beats.
  await page.getByTestId('studio-loop-trigger').click()
  await page.getByTestId('studio-loop-mode-free').click()
  const startInput = page.getByTestId('studio-loop-free-start')
  const endInput = page.getByTestId('studio-loop-free-end')
  await startInput.fill('8')
  await startInput.press('Enter')
  await endInput.fill('12')
  await endInput.press('Enter')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:04.00')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:06.00')
  await page.keyboard.press('Escape')

  // Dragging free loop end handle on waveform updates exact rational bound and never seeks playhead.
  const waveformBox = await page.getByTestId('studio-waveform').boundingBox()
  const endHandleBefore = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(waveformBox).not.toBeNull()
  expect(endHandleBefore).not.toBeNull()
  const playheadBeforeDrag = await readStudioSourceSeconds(page)
  const centerX = endHandleBefore!.x + endHandleBefore!.width / 2
  const centerY = endHandleBefore!.y + endHandleBefore!.height / 2
  await page.mouse.move(centerX, centerY)
  await page.mouse.down()
  await page.mouse.move(centerX + 80, centerY, { steps: 8 })
  await page.mouse.up()

  const handleAfter = await page.getByTestId('studio-loop-handle-end').boundingBox()
  expect(handleAfter).not.toBeNull()
  expect(Math.abs(handleAfter!.x - endHandleBefore!.x)).toBeGreaterThan(10)
  expect(Math.abs((await readStudioSourceSeconds(page)) - playheadBeforeDrag)).toBeLessThan(0.05)

  await page.getByTestId('studio-loop-trigger').click()
  const draggedEndBeat = Number(await endInput.inputValue())
  expect(Number.isFinite(draggedEndBeat)).toBe(true)
  expect(Math.abs(draggedEndBeat - 12)).toBeGreaterThan(0.05)
  // 1/960 snap precision at 120 BPM (0.5 s per Beat) is well under 1/100 s.
  const snappedTicks = Math.round(draggedEndBeat * 960)
  expect(Math.abs(draggedEndBeat - snappedTicks / 960)).toBeLessThan(1e-6)
  const expectedSourceEnd = (snappedTicks / 960) * 0.5
  const innerLeft = waveformBox!.x + 4
  const innerWidth = waveformBox!.width - 8
  const handleSource = ((handleAfter!.x + handleAfter!.width / 2 - innerLeft) / innerWidth) * AUDIO_DURATION_SECONDS
  expect(Math.abs(handleSource - expectedSourceEnd)).toBeLessThan(0.04)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-loop-popover')).toHaveCount(0)

  // Score loop handle keyboard nudge updates the same free state (Shift = 1 Beat).
  await page.getByTestId('studio-score-loop-handle-start').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.getByTestId('studio-loop-trigger').click()
  const nudgedStart = Number(await startInput.inputValue())
  expect(Math.abs(nudgedStart - 9)).toBeLessThan(1e-6)
  await expect(page.getByTestId('studio-loop-exact-bounds')).toContainText('9')

  // Degenerate Free region disables looping with a non-blocking neutral notice.
  await endInput.fill(String(Math.round(nudgedStart)))
  await endInput.press('Enter')
  await expect(page.getByTestId('studio-loop-enabled')).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('studio-loop-trigger')).toHaveAttribute('aria-pressed', 'false')
  const popoverNotice = page.getByTestId('studio-loop-popover-notice')
  await expect(popoverNotice).toBeVisible()
  await expect(popoverNotice).not.toHaveAttribute('class', /flag-/)
  await page.keyboard.press('Escape')
  const barNotice = page.getByTestId('studio-loop-notice')
  await expect(barNotice).toBeVisible()
  await expect(barNotice).not.toHaveAttribute('class', /flag-/)

  // Re-enable after setting a valid span, then Clear removes loop handles and bands.
  await page.getByTestId('studio-loop-trigger').click()
  await endInput.fill('13')
  await endInput.press('Enter')
  await page.getByTestId('studio-loop-enabled').click()
  await expect(page.getByTestId('studio-loop-enabled')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('studio-loop-clear').click()
  await expect(page.getByTestId('studio-loop-enabled')).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('studio-loop-notice')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('studio-loop-handle-start')).toHaveCount(0)
  await expect(page.getByTestId('studio-score-loop-region')).toHaveCount(0)

  // Measure loop + alignment edits: musical Beats stay fixed, Source Time bounds re-resolve.
  await page.getByTestId('studio-loop-trigger').click()
  await page.getByTestId('studio-loop-measure-start').selectOption('3')
  await page.getByTestId('studio-loop-measure-end').selectOption('4')
  await expect(page.getByTestId('studio-loop-bounds-readout')).toContainText('12 → 20')
  await expect(page.getByTestId('studio-loop-source-bounds')).toContainText('0:06.00')
  await page.keyboard.press('Escape')

  await pinAndSaveSyncAlignment(page)
  // Beat 0 pinned at ~2.4 s (10% of 24 s) shifts Beat 12..20 to ~8.4..12.4 s while Beats stay 12 → 20.
  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-bounds-readout')).toContainText('12 → 20')
  const remappedSourceText = (await page.getByTestId('studio-loop-source-bounds').textContent()) ?? ''
  expect(remappedSourceText).not.toContain('0:06.00')
  expect(remappedSourceText).not.toContain('0:10.00')
  expect(remappedSourceText).toMatch(/0:0[89]\.\d\d/)
  expect(remappedSourceText).toMatch(/0:1[12]\.\d\d/)
  await expect(page.getByTestId('studio-loop-bounds-readout')).toContainText('12 → 20')
  await page.keyboard.press('Escape')

  // Start playing the loop from inside; alignment edit that moves loop past audio bounds stops looping.
  const afterPinSnapshot = await fetchPracticeProjectSnapshot(page, projectId)
  expect(afterPinSnapshot.alignment.anchors).toHaveLength(1)

  await seekStudioWaveform(page, 0.37)
  await expect
    .poll(async () => readStudioSourceSeconds(page))
    .toBeGreaterThan(7)
  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-phase', 'loop')
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-enabled', 'true')

  // Pin Measure 1 near 21 s: Beat 12 moves past the 24 s audio bound, stopping looping with notice.
  await page.getByTestId('studio-transport-stop').click()
  await expect(page.getByTestId('studio-transport-play')).toHaveAttribute('aria-label', 'Play')
  await seekStudioWaveform(page, 21 / AUDIO_DURATION_SECONDS)
  await expect
    .poll(async () => readStudioSourceSeconds(page))
    .toBeGreaterThan(19)
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-loop-trigger')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-enabled', 'false')
  await expect(page.getByTestId('studio-transport')).toHaveAttribute('data-loop-phase', 'none')
  await expect(page.getByTestId('studio-loop-notice')).toBeVisible()
  await page.getByTestId('studio-sync-save').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, projectName)
})
