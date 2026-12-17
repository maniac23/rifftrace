import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Note, Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  makeWavBuffer,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

function fixtureNote(
  input: Pick<
    Note,
    'id' | 'pitch' | 'startBeat' | 'confidence' | 'source' | 'position' | 'flags'
  >,
): Note {
  return {
    durationBeats: 1,
    velocity: 90,
    reviewStatus: 'unreviewed',
    editedByUser: false,
    ...input,
  }
}

async function uploadFixture(page: Page, name: string, frequency = 220): Promise<void> {
  await page.goto('/')
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(4, frequency),
  })
  await expect(page.getByTestId('editor-title')).toHaveText(name.replace(/\.wav$/, ''), {
    timeout: 30_000,
  })
}

async function writePatchedProject(
  page: Page,
  dataDir: string,
  projectId: string,
  patch: Partial<Project>,
): Promise<Project> {
  const storedProject = (await (
    await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
  ).json()) as Project
  const project: Project = { ...storedProject, ...patch }
  writeFileSync(
    join(dataDir, 'projects', projectId, 'project.json'),
    JSON.stringify(project, null, 2),
  )
  return project
}

async function openProjectFromLibrary(page: Page, projectId: string): Promise<void> {
  await page.locator(`[data-project-id="${projectId}"]`).click()
  await expect(page.getByTestId('editor-title')).toBeVisible()
}

async function drawLoopRegion(
  page: Page,
  startRatio: number,
  endRatio: number,
): Promise<void> {
  await page.getByTestId('loop-region-draw-toggle').click()
  const overlay = page.getByTestId('loop-region-draw-overlay')
  await expect(overlay).toBeVisible()
  const box = await overlay.boundingBox()
  if (!box) throw new Error('Waveform draw overlay is not measurable')
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * startRatio, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * endRatio, y, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByTestId('loop-region')).toBeVisible()
}

async function blurActiveElement(page: Page): Promise<void> {
  await page.evaluate(() => {
    const element = document.activeElement
    if (element instanceof HTMLElement) element.blur()
  })
}

test('creates, adjusts, loops, clears, and resets the session-only Loop Region', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-loop-'))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await uploadFixture(page, 'waveform-fixture.wav')

    const summaries = (await (
      await page.request.get(`${BACKEND_URL}/api/projects`)
    ).json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const project = await writePatchedProject(page, dataDir, projectId!, {
      tempo: { bpm: 120, source: 'manual', confidence: null },
      timeSignature: { numerator: 4, denominator: 4 },
      audio: {
        ...(await (
          await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
        ).json() as Project).audio,
        durationSec: 4,
      },
      measures: [
        { index: 0, startBeat: 0, durationBeats: 4 },
        { index: 1, startBeat: 4, durationBeats: 4 },
      ],
      notes: [
        fixtureNote({
          id: 'note_first',
          pitch: 64,
          startBeat: 0,
          confidence: 0.9,
          source: 'user',
          position: { string: 1, fret: 0, locked: false },
          flags: [],
        }),
        fixtureNote({
          id: 'note_flagged',
          pitch: 67,
          startBeat: 1,
          confidence: 0.3,
          source: 'detected',
          position: { string: 1, fret: 3, locked: false },
          flags: ['low-confidence'],
        }),
      ],
    })

    await page.goto('/')
    await openProjectFromLibrary(page, projectId!)
    await expect(page.getByTestId('editor-title')).toHaveText(project.title)
    await waitForScoreRendered(page.getByTestId('tablature-viewport'), 1)

    const transport = page.getByTestId('transport-controls')
    const waveformPlayer = page.getByTestId('waveform-player')
    const transportLoop = page.getByTestId('transport-loop')
    const waveformLoop = page.getByTestId('waveform-loop-toggle')
    await expect(waveformPlayer).toHaveAttribute('data-ready', 'true')
    await expect(transport).toHaveAttribute('data-synth-ready', 'true')
    await expect(waveformPlayer).toHaveAttribute('data-duration-sec', /^4\.0/)
    await expect(waveformPlayer).toHaveAttribute('data-has-loop-region', 'false')
    await expect(page.getByTestId('loop-region')).toHaveCount(0)
    await expect(page.getByTestId('loop-region-summary')).toHaveText('No loop region')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')

    // Keyboard users can seed a region at the playhead, then adjust its handles.
    const createLoopButton = page.getByTestId('loop-region-create')
    await createLoopButton.focus()
    await page.keyboard.press('Space')
    await expect(page.getByTestId('loop-region')).toBeVisible()
    await expect(waveformPlayer).toHaveAttribute('data-loop-start-ms', '0')
    await expect(waveformPlayer).toHaveAttribute('data-loop-end-ms', '2000')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('loop-region-clear').click()
    await expect(page.getByTestId('loop-region')).toHaveCount(0)

    // A short click in draw mode does not silently create a minimum-size region.
    await page.getByTestId('loop-region-draw-toggle').click()
    const drawOverlay = page.getByTestId('loop-region-draw-overlay')
    const drawBox = await drawOverlay.boundingBox()
    if (!drawBox) throw new Error('Waveform draw overlay is not measurable')
    await page.mouse.click(
      drawBox.x + drawBox.width * 0.5,
      drawBox.y + drawBox.height / 2,
    )
    await expect(page.getByTestId('loop-region')).toHaveCount(0)
    await expect(page.getByTestId('loop-region-draw-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByTestId('loop-region-draw-toggle').click()

    // Draw a region, then adjust both handles with keyboard-operable sliders.
    await drawLoopRegion(page, 0.25, 0.6)
    await expect(page.getByTestId('loop-region-summary')).toContainText('Loop 0:01.0–0:02.4')
    const startBefore = Number(await waveformPlayer.getAttribute('data-loop-start-ms'))
    const endBefore = Number(await waveformPlayer.getAttribute('data-loop-end-ms'))
    expect(startBefore).toBeGreaterThanOrEqual(950)
    expect(startBefore).toBeLessThanOrEqual(1050)
    expect(endBefore).toBeGreaterThanOrEqual(2350)
    expect(endBefore).toBeLessThanOrEqual(2450)
    await expect(waveformPlayer).toHaveAttribute('data-looping', 'false')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')

    const startHandle = page.getByTestId('loop-region-start')
    const endHandle = page.getByTestId('loop-region-end')
    await startHandle.focus()
    await page.keyboard.press('ArrowRight')
    await expect(waveformPlayer).toHaveAttribute(
      'data-loop-start-ms',
      String(startBefore + 100),
    )
    await endHandle.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(waveformPlayer).toHaveAttribute(
      'data-loop-end-ms',
      String(endBefore - 100),
    )
    const startMs = startBefore + 100
    const endMs = endBefore - 100

    // Enabling the shared loop state applies to synth and waveform and jumps into the region.
    await transportLoop.click()
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'true')
    await expect(waveformLoop).toHaveAttribute('aria-pressed', 'true')
    await expect(waveformPlayer).toHaveAttribute('data-looping', 'true')
    await expect(page.getByTestId('loop-region')).toHaveAttribute('data-enabled', 'true')
    await expect
      .poll(async () => Number(await transport.getAttribute('data-current-time-ms')))
      .toBeGreaterThanOrEqual(startMs - 80)
    await expect
      .poll(async () => Number(await transport.getAttribute('data-current-time-ms')))
      .toBeLessThanOrEqual(startMs + 250)

    // Playback wraps inside the region while waveform mirror follows the synth master.
    await page.getByTestId('transport-play-pause').click()
    await expect(transport).toHaveAttribute('data-playing', 'true')
    const samples = await page.evaluate(async () => {
      const transportElement = document.querySelector('[data-testid="transport-controls"]')
      const waveformElement = document.querySelector('[data-testid="waveform-player"]')
      const values: Array<{ transportMs: number; waveformMs: number }> = []
      const started = performance.now()
      while (performance.now() - started < 2600) {
        if (transportElement && waveformElement) {
          values.push({
            transportMs: Number(transportElement.getAttribute('data-current-time-ms')),
            waveformMs:
              Number(waveformElement.getAttribute('data-current-time-sec')) * 1000,
          })
        }
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 50))
      }
      return values
    })
    expect(samples.length).toBeGreaterThan(20)
    expect(
      samples.every(
        (sample) => sample.transportMs >= startMs - 150 && sample.transportMs <= endMs + 150,
      ),
    ).toBe(true)
    const wrapIndex = samples.findIndex(
      (sample, index) =>
        index > 0 && sample.transportMs < samples[index - 1]!.transportMs - 200,
    )
    expect(wrapIndex).toBeGreaterThan(0)
    expect(Math.abs(samples[wrapIndex]!.waveformMs - samples[wrapIndex]!.transportMs)).toBeLessThan(
      450,
    )
    await page.getByTestId('transport-play-pause').click()
    await expect(transport).toHaveAttribute('data-playing', 'false')

    // Seeking outside the enabled region clamps predictably to its start on both surfaces.
    const waveformSurface = page.getByTestId('waveform-surface')
    const surfaceBox = await waveformSurface.boundingBox()
    if (!surfaceBox) throw new Error('Waveform surface is not measurable')
    await page.mouse.click(
      surfaceBox.x + surfaceBox.width * 0.88,
      surfaceBox.y + surfaceBox.height / 2,
    )
    await expect
      .poll(async () => Number(await transport.getAttribute('data-current-time-ms')))
      .toBeLessThanOrEqual(startMs + 200)
    await expect
      .poll(async () => Number(await waveformPlayer.getAttribute('data-current-time-sec')) * 1000)
      .toBeLessThanOrEqual(startMs + 350)

    // Clearing the region clears loop state too and never persists loop data.
    await page.getByTestId('loop-region-clear').click()
    await expect(page.getByTestId('loop-region')).toHaveCount(0)
    await expect(page.getByTestId('loop-region-summary')).toHaveText('No loop region')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-has-loop-region', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-looping', 'false')
    const projectJson = await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).text()
    expect(projectJson.toLowerCase()).not.toContain('loop')

    // Reload starts a fresh session-only loop state.
    await drawLoopRegion(page, 0.25, 0.5)
    await transportLoop.click()
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(page.getByTestId('project-list')).toBeVisible()
    await openProjectFromLibrary(page, projectId!)
    await expect(page.getByTestId('waveform-player')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByTestId('loop-region')).toHaveCount(0)
    await expect(page.getByTestId('waveform-player')).toHaveAttribute(
      'data-has-loop-region',
      'false',
    )
    await expect(page.getByTestId('transport-loop')).toHaveAttribute('aria-pressed', 'false')

    // Switching projects also starts with no Loop Region.
    await drawLoopRegion(page, 0.25, 0.5)
    await page.getByTestId('transport-loop').click()
    await expect(page.getByTestId('transport-loop')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Back to Library', exact: true }).click()
    await expect(page.getByTestId('project-list')).toBeVisible()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'second-fixture.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(1, 330),
    })
    await expect(page.getByTestId('editor-title')).toHaveText('second-fixture', {
      timeout: 30_000,
    })
    await expect(page.getByTestId('waveform-player')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByTestId('loop-region')).toHaveCount(0)
    await expect(page.getByTestId('waveform-player')).toHaveAttribute(
      'data-has-loop-region',
      'false',
    )
    await expect(page.getByTestId('transport-loop')).toHaveAttribute('aria-pressed', 'false')

    await page.getByTestId('shortcuts-help-trigger').click()
    const help = page.getByTestId('shortcuts-help')
    await expect(help).toBeVisible()
    await expect(help.locator('[data-shortcut-action="next-flagged-note"]')).toHaveCount(0)
    await expect(help.locator('[data-shortcut-action="previous-flagged-note"]')).toHaveCount(0)
    await page.keyboard.press('Escape')
  } finally {
    await stopBackend(backend)
  }
})

test('supports transport shortcuts, flagged-note J/K navigation, and suppression rules', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-shortcuts-'))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await uploadFixture(page, 'shortcut-fixture.wav')

    const summaries = (await (
      await page.request.get(`${BACKEND_URL}/api/projects`)
    ).json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const project = await writePatchedProject(page, dataDir, projectId!, {
      tempo: { bpm: 120, source: 'manual', confidence: null },
      timeSignature: { numerator: 4, denominator: 4 },
      audio: {
        ...(await (
          await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
        ).json() as Project).audio,
        durationSec: 4,
      },
      measures: [
        { index: 0, startBeat: 0, durationBeats: 4 },
        { index: 1, startBeat: 4, durationBeats: 4 },
      ],
      notes: [
        fixtureNote({
          id: 'flag_first',
          pitch: 64,
          startBeat: 0,
          confidence: 0.2,
          source: 'detected',
          position: { string: 1, fret: 0, locked: false },
          flags: ['low-confidence'],
        }),
        fixtureNote({
          id: 'clean_middle',
          pitch: 66,
          startBeat: 2,
          confidence: 0.9,
          source: 'detected',
          position: { string: 1, fret: 2, locked: false },
          flags: [],
        }),
        fixtureNote({
          id: 'flag_second',
          pitch: 69,
          startBeat: 4,
          confidence: 0.9,
          source: 'detected',
          position: { string: 2, fret: 2, locked: false },
          flags: ['string-overlap'],
        }),
      ],
    })

    await page.goto('/')
    await openProjectFromLibrary(page, projectId!)
    await expect(page.getByTestId('editor-title')).toHaveText(project.title)
    await waitForScoreRendered(page.getByTestId('tablature-viewport'), 1)

    const transport = page.getByTestId('transport-controls')
    const transportLoop = page.getByTestId('transport-loop')
    const selection = page.getByTestId('score-selection')
    const announcer = page.getByTestId('shortcut-announcer')
    await expect(page.getByTestId('waveform-player')).toHaveAttribute('data-ready', 'true')
    await expect(transport).toHaveAttribute('data-synth-ready', 'true')
    const readTimeMs = async () =>
      Number(await transport.getAttribute('data-current-time-ms'))

    // Help popover lists shared shortcuts and documents browser conflicts.
    await page.getByTestId('shortcuts-help-trigger').click()
    const help = page.getByTestId('shortcuts-help')
    await expect(help).toBeVisible()
    await expect(help.locator('[data-shortcut-action="play-pause"]')).toContainText('Space')
    await expect(help.locator('[data-shortcut-action="previous-beat"]')).toContainText('←')
    await expect(help.locator('[data-shortcut-action="next-beat"]')).toContainText('→')
    await expect(help.locator('[data-shortcut-action="skip-start"]')).toContainText('Home')
    await expect(help.locator('[data-shortcut-action="toggle-loop"]')).toContainText('L')
    await expect(help.locator('[data-shortcut-action="next-flagged-note"]')).toContainText('J')
    await expect(help.locator('[data-shortcut-action="previous-flagged-note"]')).toContainText(
      'K',
    )
    await expect(page.getByTestId('shortcuts-help-conflicts')).toContainText('Cmd/Ctrl+L')
    await expect(page.getByTestId('shortcuts-help-conflicts')).toContainText('Space')
    await page.keyboard.press('l')
    await page.keyboard.press('j')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await expect(selection).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(help).toBeHidden()

    // Space toggles play/pause and Home skips to start.
    await blurActiveElement(page)
    await page.keyboard.press('Space')
    await expect(transport).toHaveAttribute('data-playing', 'true')
    await expect.poll(readTimeMs, { timeout: 5_000 }).toBeGreaterThan(250)
    await page.keyboard.press('Space')
    await expect(transport).toHaveAttribute('data-playing', 'false')
    await page.keyboard.press('Home')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeLessThan(150)

    // Arrows step one beat at the project tempo.
    await page.keyboard.press('ArrowRight')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeGreaterThan(400)
    expect(await readTimeMs()).toBeLessThan(650)
    await page.keyboard.press('ArrowRight')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeGreaterThan(900)
    expect(await readTimeMs()).toBeLessThan(1150)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeLessThan(650)
    expect(await readTimeMs()).toBeGreaterThan(350)
    await page.keyboard.press('Home')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeLessThan(150)

    // L toggles loop state without requiring a region.
    await page.keyboard.press('l')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('l')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')

    // J/K cycle flagged notes, select/seek the score and Note row, and announce politely.
    const firstRow = page.locator('[data-testid="note-row"][data-note-id="flag_first"]')
    const secondRow = page.locator('[data-testid="note-row"][data-note-id="flag_second"]')
    await blurActiveElement(page)
    await page.keyboard.press('j')
    await expect(firstRow).toBeFocused()
    await expect(selection).toHaveAttribute('data-note-id', 'flag_first')
    await expect(announcer).toHaveText('Selected flagged note E4 at beat 0: Low confidence.')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeLessThan(150)

    await page.keyboard.press('j')
    await expect(secondRow).toBeFocused()
    await expect(selection).toHaveAttribute('data-note-id', 'flag_second')
    await expect(announcer).toHaveText('Selected flagged note A4 at beat 4: String overlap.')
    await expect.poll(readTimeMs, { timeout: 2_000 }).toBeGreaterThan(1800)
    expect(await readTimeMs()).toBeLessThan(2200)

    await page.keyboard.press('k')
    await expect(firstRow).toBeFocused()
    await expect(selection).toHaveAttribute('data-note-id', 'flag_first')
    await expect(announcer).toHaveText('Selected flagged note E4 at beat 0: Low confidence.')

    // Focused buttons keep native Space activation instead of toggling transport playback.
    await page.keyboard.press('Space')
    await expect(transport).toHaveAttribute('data-playing', 'false')
    await expect(firstRow).toBeFocused()

    // Editable fields suppress shortcuts entirely.
    const startBeatInput = page.getByTestId('note-editor-start-beat')
    await startBeatInput.focus()
    await expect(startBeatInput).toBeFocused()
    await page.keyboard.press('l')
    await page.keyboard.press('j')
    await page.keyboard.press('ArrowRight')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await expect(selection).toHaveAttribute('data-note-id', 'flag_first')
    await expect.poll(readTimeMs).toBeLessThan(150)

    // Native selects also suppress shortcuts.
    const tuningSelect = page.getByTestId('tuning-picker')
    await tuningSelect.focus()
    await expect(tuningSelect).toBeFocused()
    await page.keyboard.press('l')
    await page.keyboard.press('j')
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await expect(selection).toHaveAttribute('data-note-id', 'flag_first')
    await expect.poll(readTimeMs).toBeLessThan(150)

    // Open dialogs block shortcuts until dismissed.
    await page.getByTestId('analysis-rerun').click()
    const dialog = page.getByTestId('analysis-rerun-dialog')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('l')
    await page.keyboard.press('j')
    await page.keyboard.press('ArrowRight')
    await expect(dialog).toBeVisible()
    await expect(transportLoop).toHaveAttribute('aria-pressed', 'false')
    await expect(selection).toHaveAttribute('data-note-id', 'flag_first')
    await expect.poll(readTimeMs).toBeLessThan(150)
    await page.getByTestId('analysis-rerun-cancel').click()
    await expect(dialog).toBeHidden()
  } finally {
    await stopBackend(backend)
  }
})
