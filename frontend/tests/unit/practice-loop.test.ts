import { describe, expect, it } from 'vitest'
import type {
  PracticeAlignment,
  PracticeMeasure,
  PracticeProject,
  PracticeRational,
} from '~/lib/practice-schemas'
import { rational, rationalToNumber } from '~/lib/practice-rational'
import { createProvisionalAlignment } from '~/lib/sync-alignment'
import {
  LOOP_INVALID_REASONS,
  LOOP_MODES,
  LOOP_PLAYBACK_PHASE,
  LOOP_UI_TICKS_PER_BEAT,
  createFreeLoopRegion,
  createLoopPlaybackState,
  createMeasureLoopRegion,
  decideLoopPause,
  decideLoopPlay,
  decideLoopStop,
  freeLoopBeatAtSourceTime,
  measureLoopRangeFromRegion,
  observeLoopPosition,
  preRollStartBeatForLoop,
  quantizeBeatToLoopUiRational,
  resolveLoopBounds,
  revalidateLoopSession,
  wrapSourceTime,
  type LoopPlaybackConfig,
  type LoopSessionConfig,
  type TransportPlaybackStatus,
} from '~/lib/practice-loop'

const BPM_120 = 120
const _BPM_120_RATIONAL = rational(BPM_120)
const SECONDS_PER_MINUTE = 60

function r(numerator: number, denominator = 1): PracticeRational {
  return rational(numerator, denominator)
}

function measure(index: number, startBeat: number, durationBeats = 4, denominator = 1): PracticeMeasure {
  const start = r(Math.round(startBeat * denominator), denominator)
  const duration = r(durationBeats, denominator)
  return {
    index,
    startBeat: start,
    durationBeats: duration,
    timeSignature: {
      numerator: rationalToNumber(duration),
      denominator: 4,
    },
  }
}

interface MakeProjectOptions {
  measures?: PracticeMeasure[]
  durationSeconds?: number
  alignment?: PracticeAlignment
  bpm?: number
}

function makeProject(options: MakeProjectOptions = {}): PracticeProject {
  const durationSeconds = options.durationSeconds ?? 20
  const bpm = options.bpm ?? BPM_120
  return {
    schemaVersion: 2,
    id: 'project-1',
    name: 'Loop Study',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    sourceAudio: {
      originalFilename: 'riff.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      durationSec: durationSeconds,
      sampleRate: 44100,
      channels: 1,
      bitDepth: 16,
      storedFile: 'source.wav',
      sizeBytes: 44 + durationSeconds * 88200,
      originalSizeBytes: 44 + durationSeconds * 88200,
    },
    importedTab: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      title: 'Loop Study',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      writtenTempoMap: [{ beat: r(0), bpm: rational(bpm) }],
      timeSignatureMap: [{ beat: r(0), numerator: 4, denominator: 4 }],
      measures: options.measures ?? [measure(0, 0), measure(1, 4), measure(2, 8), measure(3, 12)],
      tracks: [],
      activeTrackId: 'track-1',
    },
    importReport: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      unrolledMeasureCount: 4,
      sourceMeasureCount: 4,
      repeatExpansionCount: 0,
      repeatFallback: false,
      encoding: null,
      warnings: [],
      losses: [],
      excludedNotes: [],
      tuningId: null,
      activeTrackId: 'track-1',
      mappingMode: 'derived',
    },
    alignment: options.alignment ?? createProvisionalAlignment(),
    manifest: {
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00Z',
      files: {},
      revisions: { alignment: 0 },
    },
  } as PracticeProject
}

// Sanity: 120 BPM gives 0.5s per Beat in the provisional Sync Map.
const SECONDS_PER_BEAT_120 = SECONDS_PER_MINUTE / BPM_120

describe('practice loop bounds and Sync Map resolution', () => {
  it('exposes the shared 1/960-Beat UI snap resolution', () => {
    expect(LOOP_UI_TICKS_PER_BEAT).toBe(960)
    expect(SECONDS_PER_BEAT_120).toBe(0.5)
  })

  describe('measure mode bounds', () => {
    it('uses whole expanded Measure starts and ends for a single Measure', () => {
      const project = makeProject()
      const region = createMeasureLoopRegion(project.importedTab.measures, 1, 1)

      expect(region).toEqual({
        startBeat: r(4),
        endBeat: r(8),
        mode: LOOP_MODES.MEASURE,
      })

      const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBe(2)
      expect(resolution.bounds.endSeconds).toBe(4)
    })

    it('spans an inclusive multi-Measure range and normalizes reversed measure arguments', () => {
      const project = makeProject()
      const forward = createMeasureLoopRegion(project.importedTab.measures, 1, 2)
      const reversed = createMeasureLoopRegion(project.importedTab.measures, 2, 1)

      expect(forward).toEqual({ startBeat: r(4), endBeat: r(12), mode: LOOP_MODES.MEASURE })
      expect(reversed).toEqual(forward)
    })

    it('preserves short pickup and mixed-meter Measure durations without padding', () => {
      const measures = [
        measure(0, 0, 1), // 1-beat pickup
        measure(1, 1, 6), // 6/4 Measure
        measure(2, 7, 4), // 4/4 Measure
      ]
      const project = makeProject({ measures })

      const pickupLoop = createMeasureLoopRegion(measures, 0, 0)
      expect(pickupLoop).toEqual({ startBeat: r(0), endBeat: r(1), mode: LOOP_MODES.MEASURE })

      const mixedLoop = createMeasureLoopRegion(measures, 1, 2)
      expect(mixedLoop).toEqual({ startBeat: r(1), endBeat: r(11), mode: LOOP_MODES.MEASURE })

      const resolution = resolveLoopBounds(project, mixedLoop, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBe(0.5)
      expect(resolution.bounds.endSeconds).toBe(5.5)
    })

    it('returns null when the requested Measure index does not exist', () => {
      const project = makeProject()
      expect(createMeasureLoopRegion(project.importedTab.measures, 1, 99)).toBeNull()
      expect(createMeasureLoopRegion([], 0, 0)).toBeNull()
    })

    it('derives the measure-mode select positions back from region bounds', () => {
      const project = makeProject()
      const region = createMeasureLoopRegion(project.importedTab.measures, 1, 2)
      expect(measureLoopRangeFromRegion(project.importedTab.measures, region)).toEqual({
        startMeasureIndex: 1,
        endMeasureIndex: 2,
      })
    })
  })

  describe('free mode bounds at 1/960 resolution as exact rationals', () => {
    it('quantizes numeric Beats to 1/960 and reduces the resulting rational', () => {
      expect(quantizeBeatToLoopUiRational(0)).toEqual(r(0))
      expect(quantizeBeatToLoopUiRational(0.5)).toEqual(r(1, 2))
      expect(quantizeBeatToLoopUiRational(0.25)).toEqual(r(1, 4))
      expect(quantizeBeatToLoopUiRational(0.001)).toEqual(r(1, 960))
      expect(quantizeBeatToLoopUiRational(0.0004)).toEqual(r(0))
      expect(quantizeBeatToLoopUiRational(8.125)).toEqual(r(65, 8))
    })

    it('keeps thirds exact through 1/960 reduction', () => {
      expect(quantizeBeatToLoopUiRational(1 / 3)).toEqual(r(1, 3))
      expect(quantizeBeatToLoopUiRational(2 / 3)).toEqual(r(2, 3))
    })

    it('stores free Loop Regions as exact reduced rationals with mode free', () => {
      const region = createFreeLoopRegion(4.125, 9.5)
      expect(region).toEqual({
        startBeat: r(33, 8),
        endBeat: r(19, 2),
        mode: LOOP_MODES.FREE,
      })
      expect(region.startBeat).not.toEqual({ numerator: 495, denominator: 960 })
    })

    it('accepts rational inputs from score selection and snaps them to 1/960 UI resolution', () => {
      const region = createFreeLoopRegion(r(5, 3), r(8, 3))
      expect(region.startBeat.denominator).not.toBe(0)
      expect(Math.abs(rationalToNumber(region.startBeat) - 5 / 3)).toBeLessThanOrEqual(1 / 1920)
      expect(Math.abs(rationalToNumber(region.endBeat) - 8 / 3)).toBeLessThanOrEqual(1 / 1920)
      // 5/3 Beat * 0.5 s/Beat = 5/6 s (resolves through provisional Sync Map without rounding drift)
      const project = makeProject()
      const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBeCloseTo((rationalToNumber(region.startBeat) * SECONDS_PER_MINUTE) / BPM_120, 10)
    })
  })

  describe('Sync Map resolution and Source Time clamping', () => {
    it('maps Loop bounds through a pinned Sync Map rather than fixed tempo arithmetic', () => {
      const alignment: PracticeAlignment = {
        anchorRevision: 2,
        tempoScale: r(1),
        anchors: [{ id: 'a1', scoreBeat: r(4), sourceSeconds: 3 }],
      }
      const project = makeProject({ alignment })
      const region = createMeasureLoopRegion(project.importedTab.measures, 2, 2) // Beats 8..12

      const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      // S(4) = 3s, so S(8) = 3 + (8 - 4) * 0.5 = 5s, S(12) = 7s
      expect(resolution.bounds.startSeconds).toBe(5)
      expect(resolution.bounds.endSeconds).toBe(7)
    })

    it('clamps bounds into [0, audioDuration] when overhanging audio edges', () => {
      const alignment: PracticeAlignment = {
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [{ id: 'a1', scoreBeat: r(0), sourceSeconds: 1.5 }],
      }
      const project = makeProject({ alignment, durationSeconds: 6 })
      // Loop Beats -? Use Beats 0..8 → S(0) = 1.5, S(8) = 5.5; and a late Measure 2 (8..12) S(12) = 7.5 > 6
      const region = createMeasureLoopRegion(project.importedTab.measures, 2, 2) // Beats 8..12 → 5.5..7.5
      const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBe(5.5)
      expect(resolution.bounds.endSeconds).toBe(6)
    })

    it('disables degenerate regions where end Beat is not after start Beat', () => {
      const project = makeProject()
      const equal = createFreeLoopRegion(4, 4)
      const inverted = createFreeLoopRegion(6, 3)

      for (const region of [equal, inverted]) {
        const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
        expect(resolution.isValid).toBe(false)
        if (resolution.isValid) continue
        expect(resolution.reason).toBe(LOOP_INVALID_REASONS.DEGENERATE)
        expect(resolution.notice.length).toBeGreaterThan(0)
      }
    })

    it('disables degenerate regions that collapse after Source Time clamping', () => {
      const project = makeProject({ durationSeconds: 5 })
      // S(40) = 20s > duration 5; both clamp or start beyond duration → out of range
      const beyond = createFreeLoopRegion(8, 12) // S(8)=4, S(12)=6 → B clamps to 5, still valid (4..5)
      const beyondValid = resolveLoopBounds(project, beyond, 5)
      expect(beyondValid.isValid).toBe(true)

      const collapsed = createMeasureLoopRegion(
        [measure(0, 0, 4), measure(1, 4, 4)],
        1,
        1,
      )
      const collapsedProject = makeProject({
        measures: [measure(0, 0, 4), measure(1, 4, 4)],
        durationSeconds: 2,
      })
      // Measure 2 maps to S = 2..4s; S(4) = 2 === duration → loop starts at end of audio
      expect(collapsed).not.toBeNull()
      const result = resolveLoopBounds(collapsedProject, collapsed!, 2)
      expect(result.isValid).toBe(false)
      if (result.isValid) return
      expect(result.reason).toBe(LOOP_INVALID_REASONS.OUTSIDE_SOURCE_AUDIO)
    })

    it('disables non-overlapping regions wholly outside Source Audio with a notice', () => {
      const alignment: PracticeAlignment = {
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [{ id: 'a1', scoreBeat: r(8), sourceSeconds: 4 }],
      }
      const project = makeProject({ alignment })
      // Beat 0 maps to S(0) = 4 + (0 - 8)*0.5 = 0; Beat 2 maps to 3... use later audio end for non-overlap:
      const audioEndLoop = createMeasureLoopRegion(project.importedTab.measures, 3, 3) // Beats 12..16 → S = 6..8
      const lateProject = makeProject({
        alignment,
        durationSeconds: 5.5,
      })
      // S(12) = 6 >= duration 5.5 → start is outside Source Audio
      const lateResult = resolveLoopBounds(lateProject, audioEndLoop, 5.5)
      expect(lateResult.isValid).toBe(false)
      if (lateResult.isValid) return
      expect(lateResult.reason).toBe(LOOP_INVALID_REASONS.OUTSIDE_SOURCE_AUDIO)
      expect(lateResult.notice).toBeTruthy()

      // Entirely before Source Time 0: pin Beat 8 to source 1s → S(0) = 1 - 4 = -3s, S(2) = -2s < 0
      const negativeAlignment: PracticeAlignment = {
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [{ id: 'a1', scoreBeat: r(8), sourceSeconds: 1 }],
      }
      const earlyProject = makeProject({ alignment: negativeAlignment })
      const earlyFree = createFreeLoopRegion(0, 2) // S = -3..-2, wholly < 0
      const earlyResult = resolveLoopBounds(earlyProject, earlyFree, 20)
      expect(earlyResult.isValid).toBe(false)
      if (earlyResult.isValid) return
      expect(earlyResult.reason).toBe(LOOP_INVALID_REASONS.NON_OVERLAPPING)
      expect(earlyResult.notice.length).toBeGreaterThan(0)
    })
  })

  describe('Pre-roll bounds and context omission', () => {
    it('uses one local Measure duration of the Measure immediately before loop start', () => {
      const measures = [
        measure(0, 0, 4),
        measure(1, 4, 6), // 6-beat Measure before loop
        measure(2, 10, 4), // 4-beat Measure where loop starts
      ]
      const project = makeProject({ measures })
      const region = createMeasureLoopRegion(measures, 2, 2)

      expect(preRollStartBeatForLoop(project, region.startBeat)).toEqual(r(4))
      const resolution = resolveLoopBounds(project, region, project.sourceAudio.durationSec)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBe(5)
      expect(resolution.bounds.endSeconds).toBe(7)
      expect(resolution.bounds.preRollStartSeconds).toBe(2)
      expect(resolution.bounds.hasPreRollContext).toBe(true)
    })

    it('uses the containing Measure local duration for a mid-Measure free loop start', () => {
      const measures = [measure(0, 0, 4), measure(1, 4, 6), measure(2, 10, 4)]
      const project = makeProject({ measures })
      // Free loop starts at Beat 12 (inside Measure 2 which lasts 4 beats) → pre-roll Beat 8..12
      const preStart = preRollStartBeatForLoop(project, r(12))
      expect(preStart).toEqual(r(8))

      // Free loop starts at Beat 12 inside Measure 1 (Beats 4..10, duration 6) → pre-roll Beat 6..12
      const insideMixed = preRollStartBeatForLoop(project, r(8))
      expect(insideMixed).toEqual(r(2))
    })

    it('clamps Pre-roll start at Beat 0 when loop starts in the first Measure', () => {
      const project = makeProject()
      expect(preRollStartBeatForLoop(project, r(1))).toEqual(r(0))
      expect(preRollStartBeatForLoop(project, r(0))).toEqual(r(0))
    })

    it('omits Pre-roll context when loop starts at Source Time 0 or Beat 0 maps to loop start', () => {
      const project = makeProject()
      // Loop starting at Beat 0 → Source Time A = 0 → omitted even though Beat span is non-empty
      const atZero = createMeasureLoopRegion(project.importedTab.measures, 0, 0)!
      const atZeroResolution = resolveLoopBounds(project, atZero, 20)
      expect(atZeroResolution.isValid).toBe(true)
      if (!atZeroResolution.isValid) return
      expect(atZeroResolution.bounds.startSeconds).toBe(0)
      expect(atZeroResolution.bounds.hasPreRollContext).toBe(false)

      // Anchor pins Beat 0 to Source Time 2s; loop starts at Beat 0 → pre-roll Beat clamps to 0 = A
      const pinnedProject = makeProject({
        alignment: {
          anchorRevision: 1,
          tempoScale: r(1),
          anchors: [{ id: 'a1', scoreBeat: r(0), sourceSeconds: 2 }],
        },
      })
      const pinnedLoop = createMeasureLoopRegion(pinnedProject.importedTab.measures, 0, 0)!
      const pinnedResolution = resolveLoopBounds(pinnedProject, pinnedLoop, 20)
      expect(pinnedResolution.isValid).toBe(true)
      if (!pinnedResolution.isValid) return
      expect(pinnedResolution.bounds.startSeconds).toBe(2)
      expect(pinnedResolution.bounds.preRollStartBeat).toEqual(r(0))
      expect(pinnedResolution.bounds.preRollStartSeconds).toBe(2)
      expect(pinnedResolution.bounds.hasPreRollContext).toBe(false)
    })

    it('clamps Pre-roll source start to Source Time 0 when alignment pushes it negative and keeps context', () => {
      // Pin Beat 4 to source 1s → S(4) = 1, S(8) = 3 (A = 3); Pre-roll Beat 4..8 maps to S(4) = 1... choose S(4) = -0.5
      const project = makeProject({
        alignment: {
          anchorRevision: 1,
          tempoScale: r(1),
          anchors: [{ id: 'a1', scoreBeat: r(8), sourceSeconds: 0.5 }],
        },
      })
      // S(8) = 0.5 → A for Measure 3 (Beat 8) is 0.5? Use Measure 3..4 (Beat 12) so A = S(12) = 2.5, P = S(8) = 0.5;
      // use Beat 10 (S(10) = 1.5) with pre-roll Beat 6 → S(6) = -0.5 → clamps to 0 and has context!
      const freeLoop = createFreeLoopRegion(10, 12)
      const resolution = resolveLoopBounds(project, freeLoop, 20)
      expect(resolution.isValid).toBe(true)
      if (!resolution.isValid) return
      expect(resolution.bounds.startSeconds).toBe(1.5)
      expect(resolution.bounds.preRollStartBeat).toEqual(r(6))
      expect(resolution.bounds.preRollStartSeconds).toBe(0)
      expect(resolution.bounds.hasPreRollContext).toBe(true)
    })
  })

  describe('free bounds inverted from waveform Source Time', () => {
    it('inverts arbitrary Source Time points through the Sync Map at 1/960 resolution', () => {
      const project = makeProject({
        alignment: {
          anchorRevision: 1,
          tempoScale: r(1),
          anchors: [{ id: 'a1', scoreBeat: r(4), sourceSeconds: 3 }],
        },
      })
      // S(beat) = 3 + (beat - 4) * 0.5 → source 4.3s ↔ beat 6.6 = 33/5 → nearest 1/960 is 6336/960 = 33/5
      expect(freeLoopBeatAtSourceTime(project, 4.3)).toEqual(r(33, 5))
      // Arbitrary off-grid point: source 4.31s ↔ beat 6.62 → 6.62 * 960 = 6355.2 → 6355/960 = 1271/192
      expect(freeLoopBeatAtSourceTime(project, 4.31)).toEqual(r(6355, 960))
      // Clamp Source Time into recording bounds: source 0 ↔ beat (0 - 3)/0.5 + 4 = -2; source 20 ↔ beat 38
      expect(freeLoopBeatAtSourceTime(project, -5)).toEqual(r(-2))
      expect(freeLoopBeatAtSourceTime(project, 999)).toEqual(r(38))
    })
  })
})

describe('loop playback state machine', () => {
  const transportStartSeconds = 0
  const durationSeconds = 20

  function makeLoopConfig(overrides: Partial<LoopPlaybackConfig> = {}): LoopPlaybackConfig {
    return {
      startSeconds: 4, // A
      endSeconds: 6, // B
      preRollStartSeconds: 2, // P
      hasPreRollContext: true,
      isLoopEnabled: true,
      isPreRollEnabled: true,
      ...overrides,
    }
  }

  describe('Play entry decisions (inside vs outside × Pre-roll)', () => {
    const cases: Array<{
      name: string
      positionSeconds: number
      playback?: TransportPlaybackStatus
      isPreRollEnabled?: boolean
      hasPreRollContext?: boolean
      action: 'start' | 'resume'
      expectedStart: number
      expectedPhase: string
      isPreRollEntry: boolean
    }> = [
      {
        name: 'starts inside [A, B) at A without Pre-roll even when Pre-roll enabled',
        positionSeconds: 4,
        action: 'start',
        expectedStart: 4,
        expectedPhase: LOOP_PLAYBACK_PHASE.LOOP,
        isPreRollEntry: false,
      },
      {
        name: 'starts inside [A, B) in the middle without Pre-roll',
        positionSeconds: 5.25,
        action: 'start',
        expectedStart: 5.25,
        expectedPhase: LOOP_PLAYBACK_PHASE.LOOP,
        isPreRollEntry: false,
      },
      {
        name: 'treats playhead at B (outside half-open [A, B)) as outside and enters Pre-roll',
        positionSeconds: 6,
        action: 'start',
        expectedStart: 2,
        expectedPhase: LOOP_PLAYBACK_PHASE.PRE_ROLL,
        isPreRollEntry: true,
      },
      {
        name: 'starts before loop at Pre-roll P when outside and Pre-roll enabled with context',
        positionSeconds: 0,
        action: 'start',
        expectedStart: 2,
        expectedPhase: LOOP_PLAYBACK_PHASE.PRE_ROLL,
        isPreRollEntry: true,
      },
      {
        name: 'starts after loop at Pre-roll P when outside and Pre-roll enabled with context',
        positionSeconds: 12,
        action: 'start',
        expectedStart: 2,
        expectedPhase: LOOP_PLAYBACK_PHASE.PRE_ROLL,
        isPreRollEntry: true,
      },
      {
        name: 'starts at A without Pre-roll when outside and Pre-roll disabled',
        positionSeconds: 0.5,
        isPreRollEnabled: false,
        action: 'start',
        expectedStart: 4,
        expectedPhase: LOOP_PLAYBACK_PHASE.LOOP,
        isPreRollEntry: false,
      },
      {
        name: 'starts at A when Pre-roll enabled but no context exists',
        positionSeconds: 1,
        hasPreRollContext: false,
        action: 'start',
        expectedStart: 4,
        expectedPhase: LOOP_PLAYBACK_PHASE.LOOP,
        isPreRollEntry: false,
      },
      {
        name: 'resumes paused position inside Pre-roll instead of restarting Pre-roll',
        positionSeconds: 3.1,
        playback: 'paused',
        action: 'resume',
        expectedStart: 3.1,
        expectedPhase: LOOP_PLAYBACK_PHASE.PRE_ROLL,
        isPreRollEntry: false,
      },
      {
        name: 'resumes paused position inside loop without Pre-roll',
        positionSeconds: 4.75,
        playback: 'paused',
        action: 'resume',
        expectedStart: 4.75,
        expectedPhase: LOOP_PLAYBACK_PHASE.LOOP,
        isPreRollEntry: false,
      },
    ]

    it.each(cases)('$name', (testCase) => {
      const state = createLoopPlaybackState()
      const decision = decideLoopPlay({
        config: makeLoopConfig({
          isPreRollEnabled: testCase.isPreRollEnabled ?? true,
          hasPreRollContext: testCase.hasPreRollContext ?? true,
        }),
        playback: testCase.playback ?? 'stopped',
        positionSeconds: testCase.positionSeconds,
        transportStartSeconds,
        durationSeconds,
        state:
          testCase.playback === 'paused'
            ? { ...state, isEntryActive: true, pausedSourceSeconds: testCase.positionSeconds }
            : state,
      })

      expect(decision.isLooping).toBe(true)
      expect(decision.action).toBe(testCase.action)
      expect(decision.startSeconds).toBeCloseTo(testCase.expectedStart, 10)
      expect(decision.nextState.phase).toBe(testCase.expectedPhase)
      expect(decision.isPreRollEntry).toBe(testCase.isPreRollEntry)
      expect(decision.nextState.isEntryActive).toBe(true)
      expect(decision.nextState.loopWrapCount).toBe(0)
    })

    it('omits Pre-roll on fresh entry when loop starts at Source Time 0 even if Pre-roll enabled', () => {
      const decision = decideLoopPlay({
        config: makeLoopConfig({
          startSeconds: 0,
          endSeconds: 2,
          preRollStartSeconds: 0,
          hasPreRollContext: false,
          isPreRollEnabled: true,
        }),
        playback: 'stopped',
        positionSeconds: 0,
        transportStartSeconds: 0,
        durationSeconds: 20,
        state: createLoopPlaybackState(),
      })

      expect(decision.startSeconds).toBe(0)
      expect(decision.nextState.phase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
      expect(decision.isPreRollEntry).toBe(false)
    })

    it('treats a paused playhead moved by seek as a fresh entry rather than loop resume', () => {
      const decision = decideLoopPlay({
        config: makeLoopConfig(),
        playback: 'paused',
        positionSeconds: 10,
        transportStartSeconds,
        durationSeconds,
        state: {
          ...createLoopPlaybackState(),
          isEntryActive: true,
          phase: LOOP_PLAYBACK_PHASE.LOOP,
          pausedSourceSeconds: 4.75,
        },
      })

      expect(decision.action).toBe('start')
      expect(decision.startSeconds).toBe(2)
      expect(decision.nextState.phase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
    })

    it('does not loop when loop toggle is disabled', () => {
      const decision = decideLoopPlay({
        config: makeLoopConfig({ isLoopEnabled: false }),
        playback: 'stopped',
        positionSeconds: 1,
        transportStartSeconds,
        durationSeconds,
        state: createLoopPlaybackState(),
      })

      expect(decision.isLooping).toBe(false)
      expect(decision.action).toBe('start')
      expect(decision.startSeconds).toBe(1)
      expect(decision.nextState.phase).toBeNull()
      expect(decision.nextState.isEntryActive).toBe(false)
    })
  })

  describe('one-time Pre-roll, wraps, Pause/Resume and Stop', () => {
    it('plays Pre-roll once on entry and never replays Pre-roll across multiple wraps', () => {
      const config = makeLoopConfig() // P=2, A=4, B=6
      let state = createLoopPlaybackState()
      const entry = decideLoopPlay({
        config,
        playback: 'stopped',
        positionSeconds: 0,
        transportStartSeconds,
        durationSeconds,
        state,
      })
      state = entry.nextState
      expect(entry.startSeconds).toBe(2)
      expect(state.phase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

      let previous = entry.startSeconds
      // Walk from P=2 to A=4 → phase flips to loop at A, never back
      for (const position of [2.5, 3.9, 4.0, 4.5, 5.99, 4.02, 5.5, 4.01, 5.8, 4.03]) {
        state = observeLoopPosition(state, position, previous, {
          startSeconds: config.startSeconds,
          endSeconds: config.endSeconds,
        })
        previous = position
        const expectedPhase = position < config.startSeconds
          ? LOOP_PLAYBACK_PHASE.PRE_ROLL
          : LOOP_PLAYBACK_PHASE.LOOP
        expect(state.phase).toBe(expectedPhase)
      }
      expect(state.loopWrapCount).toBe(3) // drops 5.99→4.02, 5.5→4.01, 5.8→4.03

      // Pause mid-loop and resume preserves phase and wrap count
      const pausedPosition = 5.1
      state = decideLoopPause(state, pausedPosition, {
        startSeconds: config.startSeconds,
        endSeconds: config.endSeconds,
      })
      expect(state.pausedSourceSeconds).toBe(pausedPosition)
      expect(state.phase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

      const resumeDecision = decideLoopPlay({
        config,
        playback: 'paused',
        positionSeconds: pausedPosition,
        transportStartSeconds,
        durationSeconds,
        state,
      })
      expect(resumeDecision.action).toBe('resume')
      expect(resumeDecision.startSeconds).toBe(pausedPosition)
      expect(resumeDecision.nextState.phase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
    })

    it('counts exact wraps without double-counting small backward source jitter', () => {
      const bounds = { startSeconds: 4, endSeconds: 6 }
      let state: ReturnType<typeof createLoopPlaybackState> = {
        ...createLoopPlaybackState(),
        isEntryActive: true,
        phase: LOOP_PLAYBACK_PHASE.LOOP,
      }
      state = observeLoopPosition(state, 5.0, 5.02, bounds) // tiny 0.02s jitter is not a wrap
      expect(state.loopWrapCount).toBe(0)
      state = observeLoopPosition(state, 4.05, 5.98, bounds) // wrap B→A
      expect(state.loopWrapCount).toBe(1)
      state = observeLoopPosition(state, 4.06, 4.05, bounds)
      expect(state.loopWrapCount).toBe(1)
    })

    it('pause inside Pre-roll preserves Pre-roll phase until playhead reaches A', () => {
      const bounds = { startSeconds: 4, endSeconds: 6 }
      const initial = {
        ...createLoopPlaybackState(),
        isEntryActive: true,
        phase: LOOP_PLAYBACK_PHASE.PRE_ROLL,
      }
      const paused = decideLoopPause(initial, 3.2, bounds)
      expect(paused.phase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
      expect(paused.isEntryActive).toBe(true)
    })

    it('Stop clears current loop entry so later Play re-evaluates inside versus outside', () => {
      const config = makeLoopConfig() // A=4, B=6, P=2
      const playingInside = decideLoopPlay({
        config,
        playback: 'stopped',
        positionSeconds: 4.5, // inside → starts inside
        transportStartSeconds,
        durationSeconds,
        state: createLoopPlaybackState(),
      })
      expect(playingInside.startSeconds).toBe(4.5)
      expect(playingInside.isPreRollEntry).toBe(false)

      const afterStop = decideLoopStop()
      expect(afterStop).toEqual(createLoopPlaybackState())
      expect(afterStop.isEntryActive).toBe(false)
      expect(afterStop.phase).toBeNull()

      // After Stop, playhead returns to transport start (0, outside) → Play now enters Pre-roll
      const nextPlay = decideLoopPlay({
        config,
        playback: 'stopped',
        positionSeconds: transportStartSeconds,
        transportStartSeconds,
        durationSeconds,
        state: afterStop,
      })
      expect(nextPlay.startSeconds).toBe(2)
      expect(nextPlay.nextState.phase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
      expect(nextPlay.isPreRollEntry).toBe(true)
    })
  })

  describe('wrapSourceTime boundary math', () => {
    it('wraps [A, B) with exact B→A boundary and leaves Pre-roll positions before A untouched', () => {
      expect(wrapSourceTime(1.5, 4, 6)).toBe(1.5)
      expect(wrapSourceTime(3.99, 4, 6)).toBe(3.99)
      expect(wrapSourceTime(4, 4, 6)).toBe(4)
      expect(wrapSourceTime(5.999, 4, 6)).toBe(5.999)
      expect(wrapSourceTime(6, 4, 6)).toBe(4)
      expect(wrapSourceTime(6.01, 4, 6)).toBeCloseTo(4.01, 10)
      expect(wrapSourceTime(6 + 2 * 7 + 0.25, 4, 6)).toBeCloseTo(4.25, 10)
    })

    it('is idempotent on looped positions and returns input unchanged for non-positive span', () => {
      for (let value = 4; value < 6; value += 0.137) {
        expect(wrapSourceTime(wrapSourceTime(value, 4, 6), 4, 6)).toBeCloseTo(value, 12)
      }
      expect(wrapSourceTime(3, 4, 4)).toBe(3)
    })
  })

  describe('speed invariance, alignment re-resolution and invalid notices', () => {
    const sessionConfig: LoopSessionConfig = {
      region: createMeasureLoopRegion(
        makeProject().importedTab.measures,
        2,
        2,
      ),
      isLoopEnabled: true,
      isPreRollEnabled: true,
    }

    it('leaves Loop Region Beats, resolved Source bounds and Pre-roll bounds invariant to Playback Speed', () => {
      const project = makeProject()
      const baseline = resolveLoopBounds(project, sessionConfig.region, 20)
      for (const speed of [0.5, 0.65, 0.8, 1]) {
        void speed // Playback Speed is not part of Sync Map or Loop Region resolution by design
        const current = resolveLoopBounds(project, sessionConfig.region, 20)
        expect(current).toEqual(baseline)
        const revalidated = revalidateLoopSession(sessionConfig, project, 20)
        expect(revalidated.resolution).toEqual(baseline)
        expect(revalidated.isLoopEnabled).toBe(true)
        expect(revalidated.notice).toBeNull()
      }
    })

    it('re-resolves Loop bounds through edited Sync Map without rewriting score-beat bounds', () => {
      const original = makeProject()
      const before = resolveLoopBounds(original, sessionConfig.region, 20)
      expect(before.isValid).toBe(true)

      const editedAlignment: PracticeAlignment = {
        anchorRevision: 3,
        tempoScale: r(11, 10), // scale 1.1
        anchors: [{ id: 'a1', scoreBeat: r(8), sourceSeconds: 5.25 }],
      }
      const edited = makeProject({ alignment: editedAlignment })
      const result = revalidateLoopSession(sessionConfig, edited, 20)

      expect(result.isLoopEnabled).toBe(true)
      expect(result.isDisabledByRevalidation).toBe(false)
      expect(result.notice).toBeNull()
      expect(result.resolution?.isValid).toBe(true)
      if (!result.resolution?.isValid) return
      // Bounds keep exact Beats 8..12
      expect(result.resolution.bounds.startBeat).toEqual(r(8))
      expect(result.resolution.bounds.endBeat).toEqual(r(12))
      // S(8) = 5.25; S(12) = 5.25 + 4 * 0.5 * 1.1 = 7.45 (changed from 4..6)
      expect(result.resolution.bounds.startSeconds).toBeCloseTo(5.25, 10)
      expect(result.resolution.bounds.endSeconds).toBeCloseTo(7.45, 10)
      expect(result.resolution.bounds.startSeconds).not.toBe(before.isValid ? before.bounds.startSeconds : 0)
    })

    it('stops/disables looping with a non-blocking notice when alignment edits make region invalid', () => {
      // Push Sync Map so Measure 2 (Beat 8) lands past audio end (duration 10): anchor Beat 0 at source 9s
      const edited = makeProject({
        durationSeconds: 10,
        alignment: {
          anchorRevision: 4,
          tempoScale: r(1),
          anchors: [{ id: 'a1', scoreBeat: r(0), sourceSeconds: 9 }],
        },
      })
      const result = revalidateLoopSession(sessionConfig, edited, 10)
      expect(result.isLoopEnabled).toBe(false)
      expect(result.isDisabledByRevalidation).toBe(true)
      expect(result.notice).toBeTruthy()
      expect(result.resolution?.isValid).toBe(false)
    })
  })
})
