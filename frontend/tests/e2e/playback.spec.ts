import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { computeBarBeat, formatTransportClock } from '../../app/lib/transport'
import type { Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  SCORE_SVG_SELECTOR,
  expectMinimumPointerTargets,
  expectScoreRefreshed,
  makeWavBuffer,
  scoreMarkup,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

// Headless Chromium has no physical audio device and may suspend WebAudio until a
// user gesture. These tests run in Playwright's real Chromium browser and drive real
// clicks (play/pause/seek), verify the alphaTab master clock and wavesurfer mirror stay
// in sync, and assert the observable state of both engines. Audible output itself is
// not asserted in headless CI; run the spec headed in Chromium to listen to both engines.
test('streams source audio, syncs alphaTab synth master clock with waveform, and supports muted sources', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-playback-'))
  const wavPath = join(dataDir, 'playback-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(4.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')
    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('playback-fixture', {
      timeout: 30_000,
    })

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const storedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    const playbackProject: Project = {
      ...storedProject,
      tempo: { bpm: 120, source: 'manual', confidence: null },
      timeSignature: { numerator: 4, denominator: 4 },
      audio: { ...storedProject.audio, durationSec: 4 },
      measures: [
        { index: 0, startBeat: 0, durationBeats: 4 },
        { index: 1, startBeat: 4, durationBeats: 4 },
      ],
      notes: [
        {
          id: 'note_first',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          velocity: 90,
          confidence: 0.9,
          source: 'user',
          reviewStatus: 'confirmed',
          editedByUser: false,
          position: { string: 1, fret: 0, locked: false },
          flags: [],
        },
        {
          id: 'note_flagged',
          pitch: 67,
          startBeat: 1,
          durationBeats: 1,
          velocity: 90,
          confidence: 0.3,
          source: 'detected',
          reviewStatus: 'unreviewed',
          editedByUser: false,
          position: { string: 1, fret: 3, locked: false },
          flags: ['low-confidence'],
        },
        {
          id: 'note_third',
          pitch: 69,
          startBeat: 2,
          durationBeats: 1,
          velocity: 90,
          confidence: 0.9,
          source: 'user',
          reviewStatus: 'confirmed',
          editedByUser: false,
          position: { string: 1, fret: 5, locked: false },
          flags: [],
        },
        {
          id: 'note_last',
          pitch: 72,
          startBeat: 6,
          durationBeats: 1,
          velocity: 90,
          confidence: 0.9,
          source: 'user',
          reviewStatus: 'confirmed',
          editedByUser: false,
          position: { string: 1, fret: 8, locked: false },
          flags: [],
        },
      ],
    }
    writeFileSync(
      join(dataDir, 'projects', projectId, 'project.json'),
      JSON.stringify(playbackProject, null, 2),
    )

    // Audio route contract: full stream plus HTTP range support.
    const fullAudio = await page.request.get(`${BACKEND_URL}/api/projects/${projectId}/audio`)
    expect(fullAudio.status()).toBe(200)
    expect(fullAudio.headers()['content-type']).toContain('audio/wav')
    expect(fullAudio.headers()['accept-ranges']).toBe('bytes')
    const fullBody = await fullAudio.body()
    expect(fullBody.length).toBeGreaterThan(44)
    const rangedAudio = await page.request.get(
      `${BACKEND_URL}/api/projects/${projectId}/audio`,
      { headers: { Range: 'bytes=0-43' } },
    )
    expect(rangedAudio.status()).toBe(206)
    expect(rangedAudio.headers()['content-range']).toBe(
      `bytes 0-43/${fullBody.length}`,
    )
    expect((await rangedAudio.body()).length).toBe(44)
    const missingAudio = await page.request.get(
      `${BACKEND_URL}/api/projects/missing-project/audio`,
    )
    expect(missingAudio.status()).toBe(404)
    expect((await missingAudio.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'PROJECT_NOT_FOUND' },
    })

    await page.reload()
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('playback-fixture')

    const viewport = page.getByTestId('tablature-viewport')
    const scoreSurface = await waitForScoreRendered(viewport, 1)
    const previousScore = await scoreMarkup(viewport)
    const header = page.locator('header')
    await expectMinimumPointerTargets(header)

    const transport = page.getByTestId('transport-controls')
    const readTransportTimeMs = async () =>
      Number(await transport.getAttribute('data-current-time-ms'))
    const waveformPlayer = page.getByTestId('waveform-player')
    const waveformSurface = page.getByTestId('waveform-surface')
    await expect(waveformPlayer).toHaveAttribute('data-ready', 'true')
    await expect(transport).toHaveAttribute('data-synth-ready', 'true')
    await expect(waveformPlayer).toHaveAttribute('data-duration-sec', /^4\.0/)
    await expect(page.getByTestId('waveform-duration')).toHaveText('0:04.0')
    await expect(page.getByTestId('transport-duration')).not.toHaveText('0:00.0')
    await expect(waveformSurface).toBeVisible()
    await expect(page.getByTestId('waveform-flag-markers').locator('button')).toHaveCount(1)

    const marker = page.getByTestId('waveform-flag-marker').first()
    await expect(marker).toHaveAttribute('aria-label', /Flagged note G4 at beat 1: Low confidence/)
    const markerLeftBefore = await marker.evaluate((element) =>
      Number.parseFloat((element as HTMLElement).style.left),
    )
    expect(markerLeftBefore).toBeGreaterThan(10)
    expect(markerLeftBefore).toBeLessThan(15)

    // Play/pause/resume with alphaTab as master and wavesurfer mirroring at 1x.
    const playPause = page.getByTestId('transport-play-pause')
    await playPause.click()
    await expect(transport).toHaveAttribute('data-playing', 'true')
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 5_000 })
      .toBeGreaterThan(300)
    const masterMs = Number(await transport.getAttribute('data-current-time-ms'))
    const mirrorSec = Number(await waveformPlayer.getAttribute('data-current-time-sec'))
    expect(Math.abs(mirrorSec * 1000 - masterMs)).toBeLessThan(160)

    await playPause.click()
    await expect(transport).toHaveAttribute('data-playing', 'false')
    await page.waitForTimeout(250)
    const pausedMs = Number(await transport.getAttribute('data-current-time-ms'))
    await page.waitForTimeout(350)
    const stillPausedMs = Number(await transport.getAttribute('data-current-time-ms'))
    expect(Math.abs(stillPausedMs - pausedMs)).toBeLessThan(30)
    const pausedMirror = Number(
      await waveformPlayer.getAttribute('data-current-time-sec'),
    )
    expect(Math.abs(pausedMirror * 1000 - stillPausedMs)).toBeLessThan(160)

    await playPause.click()
    await expect(transport).toHaveAttribute('data-playing', 'true')
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 5_000 })
      .toBeGreaterThan(pausedMs + 200)

    // Skip to start while playing continues from the beginning.
    await page.getByTestId('transport-skip-start').click()
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeLessThan(700)
    await expect(transport).toHaveAttribute('data-playing', 'true')

    // Stop freezes and resets both surfaces.
    await page.getByTestId('transport-stop').click()
    await expect(transport).toHaveAttribute('data-playing', 'false')
    await expect(transport).toHaveAttribute('data-current-time-ms', '0')
    await expect(waveformPlayer).toHaveAttribute('data-current-time-sec', '0.000')
    await expect(page.getByTestId('transport-current-time')).toHaveText('0:00.0')
    await expect(page.getByTestId('transport-bar-beat')).toHaveText('1.1')

    // Keyboard seeking on the waveform slider moves both surfaces.
    await waveformSurface.focus()
    await waveformSurface.press('ArrowRight')
    await expect.poll(readTransportTimeMs, { timeout: 3_000 }).toBeGreaterThan(100)
    const afterKeyMs = await readTransportTimeMs()
    expect(afterKeyMs).toBeLessThan(400)
    const afterKeyMirror = Number(
      await waveformPlayer.getAttribute('data-current-time-sec'),
    )
    expect(Math.abs(afterKeyMirror * 1000 - afterKeyMs)).toBeLessThan(150)
    await page.getByTestId('transport-stop').click()
    await expect(transport).toHaveAttribute('data-current-time-ms', '0')

    // Seek from the waveform by click and drag; transport display follows.
    const surfaceBox = await waveformSurface.boundingBox()
    expect(surfaceBox).toBeTruthy()
    if (!surfaceBox) throw new Error('Waveform surface has no bounding box')
    await waveformSurface.click({
      position: { x: surfaceBox.width * 0.5, y: surfaceBox.height / 2 },
    })
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(1700)
    const afterClickMs = Number(await transport.getAttribute('data-current-time-ms'))
    expect(afterClickMs).toBeLessThan(2300)
    const afterClickSec = Number(
      await waveformPlayer.getAttribute('data-current-time-sec'),
    )
    expect(Math.abs(afterClickSec * 1000 - afterClickMs)).toBeLessThan(150)
    const clockText = await page.getByTestId('transport-current-time').textContent()
    expect(clockText).toBe(formatTransportClock(afterClickMs))
    await expect(page.getByTestId('transport-bar-beat')).toHaveText(
      computeBarBeat(afterClickMs / (60_000 / 120), { numerator: 4, denominator: 4 }).label,
    )

    await page.mouse.move(
      surfaceBox.x + surfaceBox.width * 0.3,
      surfaceBox.y + surfaceBox.height / 2,
    )
    await page.mouse.down()
    await page.mouse.move(
      surfaceBox.x + surfaceBox.width * 0.7,
      surfaceBox.y + surfaceBox.height / 2,
      { steps: 8 },
    )
    await page.mouse.up()
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(2500)
    const afterDragMs = Number(await transport.getAttribute('data-current-time-ms'))
    expect(afterDragMs).toBeLessThan(3200)

    // Seek from the score surface updates transport and waveform.
    const scoreBox = await scoreSurface.boundingBox()
    expect(scoreBox).toBeTruthy()
    if (!scoreBox) throw new Error('Score surface has no bounding box')
    await page.getByTestId('transport-stop').click()
    await expect(transport).toHaveAttribute('data-current-time-ms', '0')
    const svg = viewport.locator(SCORE_SVG_SELECTOR).last()
    const svgBox = await svg.boundingBox()
    expect(svgBox).toBeTruthy()
    if (!svgBox) throw new Error('Score SVG has no bounding box')
    await page.mouse.click(
      svgBox.x + svgBox.width * 0.65,
      svgBox.y + svgBox.height * 0.5,
    )
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(250)
    const afterScoreSeekMs = Number(await transport.getAttribute('data-current-time-ms'))
    await expect
      .poll(async () => {
        const mirrorSeconds = Number(
          await waveformPlayer.getAttribute('data-current-time-sec'),
        )
        return Math.abs(mirrorSeconds * 1000 - afterScoreSeekMs)
      }, { timeout: 3_000 })
      .toBeLessThan(150)

    // Independent mute controls: both unmuted by default, and toggle independently.
    const sourceMute = page.getByTestId('source-mute-toggle')
    const synthMute = page.getByTestId('synth-mute-toggle')
    await expect(sourceMute).toHaveAttribute('aria-pressed', 'false')
    await expect(synthMute).toHaveAttribute('aria-pressed', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-source-muted', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-waveform-muted', 'false')
    await expect(transport).toHaveAttribute('data-synth-muted', 'false')
    await expect(page.getByTestId('synth-mute-state')).toHaveText(
      'Synthesized Tab unmuted',
    )

    await synthMute.click()
    await expect(synthMute).toHaveAttribute('aria-pressed', 'true')
    await expect(synthMute).toHaveAttribute('aria-label', 'Unmute synthesized Tab')
    await expect(transport).toHaveAttribute('data-synth-muted', 'true')
    await expect(page.getByTestId('synth-mute-state')).toHaveText(
      'Synthesized Tab muted',
    )
    await expect(waveformPlayer).toHaveAttribute('data-source-muted', 'false')

    await sourceMute.click()
    await expect(sourceMute).toHaveAttribute('aria-pressed', 'true')
    await expect(sourceMute).toHaveAttribute('aria-label', 'Unmute Source Audio')
    await expect(page.getByTestId('source-mute-label')).toHaveText('Source muted')
    await expect(waveformPlayer).toHaveAttribute('data-source-muted', 'true')
    await expect(waveformPlayer).toHaveAttribute('data-waveform-muted', 'true')
    await expect(transport).toHaveAttribute('data-synth-muted', 'true')

    await synthMute.click()
    await expect(synthMute).toHaveAttribute('aria-pressed', 'false')
    await expect(transport).toHaveAttribute('data-synth-muted', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-source-muted', 'true')

    await sourceMute.click()
    await expect(sourceMute).toHaveAttribute('aria-pressed', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-source-muted', 'false')
    await expect(waveformPlayer).toHaveAttribute('data-waveform-muted', 'false')

    // Loop state toggles through the shared transport.
    const loopButton = page.getByTestId('transport-loop')
    await loopButton.click()
    await expect(loopButton).toHaveAttribute('aria-pressed', 'true')
    await expect(transport).toHaveAttribute('data-looping', 'true')
    await loopButton.click()
    await expect(loopButton).toHaveAttribute('aria-pressed', 'false')
    await expect(transport).toHaveAttribute('data-looping', 'false')

    // Manual tempo changes re-render the score, preserve playback position,
    // update bar/beat mapping, and move markers without stretching the audio.
    await waveformSurface.click({
      position: { x: surfaceBox.width * 0.25, y: surfaceBox.height / 2 },
    })
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(800)
    const beforeTempoMs = Number(await transport.getAttribute('data-current-time-ms'))
    const tempoInput = page.getByLabel('Tempo (BPM)')
    await tempoInput.fill('60')
    await tempoInput.press('Enter')
    await expect(page.getByTestId('editor-tempo')).toContainText('60 BPM')
    await expectScoreRefreshed(viewport, previousScore)
    await expect(transport).toHaveAttribute('data-synth-ready', 'true')
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-current-time-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(beforeTempoMs - 250)
    const afterTempoMs = Number(await transport.getAttribute('data-current-time-ms'))
    expect(afterTempoMs).toBeLessThan(beforeTempoMs + 250)
    await expect(page.getByTestId('transport-bar-beat')).toHaveText(
      computeBarBeat(afterTempoMs / (60_000 / 60), { numerator: 4, denominator: 4 }).label,
    )
    await expect
      .poll(async () =>
        Number(await transport.getAttribute('data-duration-ms')),
      { timeout: 3_000 })
      .toBeGreaterThan(5500)
    const markerLeftAfter = await marker.evaluate((element) =>
      Number.parseFloat((element as HTMLElement).style.left),
    )
    expect(markerLeftAfter).toBeCloseTo(markerLeftBefore * 2, 0)
    await expect(waveformPlayer).toHaveAttribute('data-duration-sec', /^4\.0/)

    // Missing audio shows an actionable error and Retry recovers when restored.
    await page.route(`**/api/projects/${projectId}/audio`, async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'PROJECT_NOT_FOUND', message: 'Project audio file is missing.' },
        }),
      })
    })
    await page.goto('/')
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('waveform-error')).toBeVisible()
    await expect(page.getByTestId('waveform-error')).toContainText(
      'Couldn\'t load Source Audio',
    )
    await expect(page.getByTestId('waveform-error')).toContainText(
      'Check that the normalized Source Audio is available, then retry.',
    )
    await page.unroute(`**/api/projects/${projectId}/audio`)
    await page.getByTestId('waveform-retry').click()
    await expect(page.getByTestId('waveform-player')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByTestId('waveform-error')).toHaveCount(0)
  } finally {
    await stopBackend(backend)
  }
})
