import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { PracticeAlignment, PracticeProject } from '~/lib/practice-schemas'
import { rational, rationalToNumber } from '~/lib/practice-rational'
import { LOOP_MODES } from '~/lib/practice-loop'
import { POCKET_EQ_DEFAULTS } from '~/lib/audio/pocket-eq'
import { createProvisionalAlignment } from '~/lib/sync-alignment'
import { usePracticeStore, VIEWS } from '~/stores/practice'

const apiMocks = vi.hoisted(() => ({
  createPracticeProject: vi.fn(),
  deletePracticeProject: vi.fn(),
  fetchPracticeProject: vi.fn(),
  fetchPracticeProjects: vi.fn(),
  renamePracticeProject: vi.fn(),
  replacePracticeSourceAudio: vi.fn(),
  replacePracticeTab: vi.fn(),
  updatePracticeAlignment: vi.fn(),
}))

vi.mock('~/lib/practice-api', () => apiMocks)

const r = (numerator: number, denominator = 1) => ({ numerator, denominator })

function makeProject(
  id = 'project-loop',
  alignment: PracticeAlignment = createProvisionalAlignment(),
): PracticeProject {
  return {
    schemaVersion: 2,
    id,
    name: 'Loop Study',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    sourceAudio: {
      originalFilename: 'riff.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      durationSec: 12,
      sampleRate: 44100,
      channels: 1,
      bitDepth: 16,
      storedFile: 'source.wav',
      sizeBytes: 882044,
      originalSizeBytes: 882044,
    },
    importedTab: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      title: 'Loop Study',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      writtenTempoMap: [
        { beat: r(0), bpm: r(120) },
        { beat: r(4), bpm: r(90) },
      ],
      timeSignatureMap: [
        { beat: r(0), numerator: 4, denominator: 4 },
        { beat: r(6), numerator: 3, denominator: 4 },
      ],
      measures: [
        { index: 0, startBeat: r(0), durationBeats: r(4), timeSignature: { numerator: 4, denominator: 4 } },
        { index: 1, startBeat: r(4), durationBeats: r(2), timeSignature: { numerator: 2, denominator: 4 } },
        { index: 2, startBeat: r(6), durationBeats: r(3), timeSignature: { numerator: 3, denominator: 4 } },
        { index: 3, startBeat: r(9), durationBeats: r(4), timeSignature: { numerator: 4, denominator: 4 } },
      ],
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
    alignment,
    manifest: {
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00Z',
      files: {},
      revisions: { alignment: 0 },
    },
  } as PracticeProject
}

function loadProject(store: ReturnType<typeof usePracticeStore>, project: PracticeProject): void {
  store.$patch({
    view: VIEWS.PROJECT,
    activeProjectId: project.id,
    activeProject: project,
  })
  store.initializeAlignmentSession(project)
}

describe('practice store Loop Region session', () => {
  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'http://api.test' } }))
    setActivePinia(createPinia())
    vi.clearAllMocks()
    apiMocks.fetchPracticeProjects.mockResolvedValue([])
  })

  it('defaults Loop Region and Pre-roll to off, resets on session initialize, and never dirties alignment or calls the API', () => {
    const project = makeProject()
    const store = usePracticeStore()
    loadProject(store, project)

    expect(store.loopRegion).toBeNull()
    expect(store.isLoopEnabled).toBe(false)
    expect(store.isPreRollEnabled).toBe(false)
    expect(store.loopNotice).toBeNull()
    expect(store.activeTransportPopover).toBeNull()

    const storedProjectBefore = store.activeProject
    store.setLoopMeasureRange(1, 2)
    store.setPreRollEnabled(true)
    store.setActiveTransportPopover('loop')

    expect(store.loopRegion?.startBeat).toEqual(r(4))
    expect(store.loopRegion?.endBeat).toEqual(r(9)) // 3/4 Measure duration 3 → 6 + 3 = 9
    expect(store.isLoopEnabled).toBe(true)
    expect(store.isPreRollEnabled).toBe(true)
    expect(store.isAlignmentDirty).toBe(false)
    expect(store.activeProject).toBe(storedProjectBefore)
    expect(apiMocks.updatePracticeAlignment).not.toHaveBeenCalled()
    expect(apiMocks.fetchPracticeProject).not.toHaveBeenCalled()

    store.initializeAlignmentSession(project)
    expect(store.loopRegion).toBeNull()
    expect(store.isLoopEnabled).toBe(false)
    expect(store.isPreRollEnabled).toBe(false)
    expect(store.loopNotice).toBeNull()
    expect(store.activeTransportPopover).toBeNull()
    expect(store.selectedLoopMarker).toBeNull()
  })

  it('enforces a single open transport popover across loop, speed, sync, and eq', () => {
    const store = usePracticeStore()
    store.setActiveTransportPopover('loop')
    expect(store.activeTransportPopover).toBe('loop')
    store.setActiveTransportPopover('speed')
    expect(store.activeTransportPopover).toBe('speed')
    store.setActiveTransportPopover('sync')
    expect(store.activeTransportPopover).toBe('sync')
    store.setActiveTransportPopover('eq')
    expect(store.activeTransportPopover).toBe('eq')
    store.setActiveTransportPopover(null)
    expect(store.activeTransportPopover).toBeNull()
  })

  it('keeps Pocket EQ defaults, bypass, reset, and validation session-only and absent from stored project state', () => {
    const project = makeProject()
    const store = usePracticeStore()
    loadProject(store, project)

    expect(store.pocketEq).toEqual(POCKET_EQ_DEFAULTS)
    const storedProjectBefore = store.activeProject
    store.setPocketEqLowCut(0)
    store.setPocketEqMidGain(-6)
    store.setPocketEqHighCut(12000)
    store.setPocketEqBypassed(true)

    expect(store.pocketEq).toEqual({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    })
    expect(store.isAlignmentDirty).toBe(false)
    expect(store.activeProject).toBe(storedProjectBefore)
    expect(store.displayedProject).not.toHaveProperty('pocketEq')
    expect(JSON.stringify(store.displayedProject)).not.toMatch(/pocketEq|lowCutHz|midGainDb|highCutHz/)
    expect(apiMocks.updatePracticeAlignment).not.toHaveBeenCalled()
    expect(apiMocks.fetchPracticeProject).not.toHaveBeenCalled()

    expect(() => store.setPocketEqLowCut(92)).toThrow(/steps of 5/)
    expect(() => store.setPocketEqMidGain(1.25)).toThrow(/steps of 0.5/)
    expect(() => store.setPocketEqHighCut(6501)).toThrow(/steps of 250/)
    expect(store.pocketEq).toEqual({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    })

    // Bypass preserves values; Reset restores defaults and active state.
    store.setPocketEqBypassed(true)
    expect(store.pocketEq.lowCutHz).toBe(0)
    store.resetPocketEq()
    expect(store.pocketEq).toEqual(POCKET_EQ_DEFAULTS)
    expect(store.pocketEq.isBypassed).toBe(false)

    // Reopening/reinitializing resets to the default active curve.
    store.setPocketEqLowCut(150)
    store.setPocketEqBypassed(true)
    store.initializeAlignmentSession(project)
    expect(store.pocketEq).toEqual(POCKET_EQ_DEFAULTS)
  })

  it('preserves disabled loop state on bound and mode edits of an existing region', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMeasureRange(2, 3)
    expect(store.isLoopEnabled).toBe(true)
    store.setLoopEnabled(false)

    store.setMeasureLoopBound('end', 2)
    expect(store.isLoopEnabled).toBe(false)
    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 2, scoreBeat: 6 })
    expect(store.isLoopEnabled).toBe(false)
    store.setLoopMode(LOOP_MODES.MEASURE, { measureIndex: 2, scoreBeat: 6 })
    expect(store.isLoopEnabled).toBe(false)
    store.setLoopMeasureRange(1, 3)
    expect(store.isLoopEnabled).toBe(false)

    // Creating a brand-new region via mode switch enables it; clearing also clears marker and score pick.
    store.setSelectedLoopMarker('start')
    store.clearLoop()
    expect(store.selectedLoopMarker).toBeNull()
    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 1, scoreBeat: 4 })
    expect(store.isLoopEnabled).toBe(true)
  })

  it('keeps the selected loop marker across bound edits until Clear', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMeasureRange(1, 2)
    store.setSelectedLoopMarker('end')
    store.setMeasureLoopBound('end', 3)
    expect(store.selectedLoopMarker).toBe('end')
    expect(store.loopRegion?.endBeat).toEqual(r(13))
    store.setLoopMeasureRange(1, 2)
    expect(store.selectedLoopMarker).toBe('end')
    store.clearLoop()
    expect(store.selectedLoopMarker).toBeNull()
  })

  it('picks a free loop bound directly from score Beats at 1/960 resolution', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.startLoopScorePick('start')
    expect(store.loopScorePickTarget).toBe('start')
    store.applyLoopScorePick(4.123456)
    expect(store.loopScorePickTarget).toBeNull()
    expect(store.loopRegion?.mode).toBe(LOOP_MODES.FREE)
    expect(store.loopRegion?.startBeat).toEqual(rational(Math.round(4.123456 * 960), 960))
    expect(store.isLoopEnabled).toBe(true)

    store.startLoopScorePick('end')
    store.clearLoopScorePick()
    expect(store.loopScorePickTarget).toBeNull()
    expect(store.loopRegion?.endBeat).not.toBeNull()

    store.startLoopScorePick('end')
    store.applyLoopScorePick(6.5)
    expect(store.loopRegion?.endBeat).toEqual(r(13, 2))
    expect(store.loopScorePickTarget).toBeNull()
  })

  it('creates measure loops from expanded Measure boundaries and converts mode without losing free resolution', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMode(LOOP_MODES.MEASURE, { measureIndex: 1, scoreBeat: 4.5 })
    expect(store.loopRegion).toMatchObject({ mode: 'measure' })
    expect(store.loopRegion?.startBeat).toEqual(r(4))
    expect(store.loopRegion?.endBeat).toEqual(r(6))
    expect(store.isLoopEnabled).toBe(true)
    expect(store.resolvedLoop?.isValid).toBe(true)

    store.setLoopMeasureRange(2, 3)
    expect(store.loopRegion?.startBeat).toEqual(r(6))
    expect(store.loopRegion?.endBeat).toEqual(r(13))
    expect(store.measureLoopRange).toEqual({ startMeasureIndex: 2, endMeasureIndex: 3 })

    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 2, scoreBeat: 6 })
    expect(store.loopRegion?.mode).toBe(LOOP_MODES.FREE)
    expect(store.loopRegion?.startBeat).toEqual(r(6))
    expect(store.loopRegion?.endBeat).toEqual(r(13))

    store.setLoopMode(LOOP_MODES.MEASURE, { measureIndex: 2, scoreBeat: 6.4 })
    // Snaps back to whole Measures covering the current free span
    expect(store.loopRegion?.mode).toBe(LOOP_MODES.MEASURE)
    expect(store.loopRegion?.startBeat).toEqual(r(6))
    expect(store.loopRegion?.endBeat).toEqual(r(13))

    store.setLoopEnabled(false)
    expect(store.isLoopEnabled).toBe(false)
    expect(store.loopRegion).not.toBeNull()
    expect(store.loopPlaybackConfig).toBeNull()

    store.clearLoop()
    expect(store.loopRegion).toBeNull()
    expect(store.isLoopEnabled).toBe(false)
    expect(store.loopNotice).toBeNull()
  })

  it('records free bounds as exact reduced rationals at 1/960 resolution and disables degenerate bounds with a notice', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 1, scoreBeat: 4.25 })
    store.setFreeLoopBound('end', 7.5)
    expect(store.loopRegion?.mode).toBe(LOOP_MODES.FREE)
    expect(store.loopRegion?.startBeat).toEqual(r(17, 4)) // 4.25 = 17/4 exact reduced
    expect(store.loopRegion?.endBeat).toEqual(r(15, 2))
    expect(store.isLoopEnabled).toBe(true)

    store.setFreeLoopBound('start', 4.1251) // quantizes to nearest 1/960 tick
    const expectedStart = rational(Math.round(4.1251 * 960), 960)
    expect(store.loopRegion?.startBeat).toEqual(expectedStart)
    expect(rationalToNumber(store.loopRegion!.startBeat)).toBeCloseTo(4.125, 3)

    // Degenerate start >= end disables looping with a non-blocking notice
    store.setFreeLoopBound('start', 10)
    expect(store.isLoopEnabled).toBe(false)
    expect(store.loopNotice).toBeTruthy()
    expect(store.loopPlaybackConfig).toBeNull()
    expect(store.isAlignmentDirty).toBe(false)

    // Fixing bounds clears stale notice; looping stays off until explicitly enabled
    store.setFreeLoopBound('start', 5)
    expect(store.loopNotice).toBeNull()
    expect(store.isLoopEnabled).toBe(false)
    store.setLoopEnabled(true)
    expect(store.isLoopEnabled).toBe(true)
    expect(store.loopPlaybackConfig).not.toBeNull()
  })

  it('re-resolves source bounds through alignment edits without mutating Loop Region score beats, disabling on invalid mapping', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 1, scoreBeat: 6 })
    store.setFreeLoopBound('end', 8)
    expect(store.isLoopEnabled).toBe(true)
    const before = store.resolvedLoop
    expect(before?.isValid).toBe(true)
    const startSecondsBefore = before?.isValid ? before.bounds.startSeconds : 0
    const regionBefore = store.loopRegion ? { ...store.loopRegion } : null

    // Pin Beat 4 to Source Time 11.5s: Beats 6..8 now map past the 12s audio duration.
    store.pinAlignmentAt(4, 11.5)
    expect(store.loopRegion).toEqual(regionBefore)
    expect(store.resolvedLoop?.isValid).toBe(false)
    expect(store.isLoopEnabled).toBe(false)
    expect(store.loopNotice).toBeTruthy()
    expect(store.loopPlaybackConfig).toBeNull()
    expect(store.isAlignmentDirty).toBe(true) // alignment edit itself is dirty, loop was not stored in project
    expect(startSecondsBefore).not.toBe(store.resolvedLoop?.bounds?.startSeconds)
  })

  it('resolves Pre-roll from local Measure duration and Source Time 0 context availability', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    // Loop starting at Measure 2 (Beat 6, 3/4 Measure duration 3? Preceding Measure index 1 starts at 4 duration 2):
    // local duration of Measure immediately before Beat 6 is Measure 1 (duration 2) → Pre-roll Beat 4..6.
    store.setLoopMeasureRange(2, 2)
    store.setPreRollEnabled(true)
    expect(store.resolvedLoop?.isValid).toBe(true)
    if (store.resolvedLoop?.isValid) {
      const { bounds } = store.resolvedLoop
      expect(bounds.preRollStartBeat).toEqual(r(4))
      expect(bounds.preRollStartSeconds).toBeGreaterThan(0)
      expect(bounds.hasPreRollContext).toBe(true)
      expect(store.loopPlaybackConfig?.isPreRollEnabled).toBe(true)
    }

    // Loop starting at Measure 0 (Source Time 0) omits Pre-roll context.
    store.setLoopMeasureRange(0, 0)
    if (store.resolvedLoop?.isValid) {
      expect(store.resolvedLoop.bounds.hasPreRollContext).toBe(false)
    }
    expect(store.isPreRollEnabled).toBe(true) // user preference kept, context decides omission
  })

  it('keeps a non-blocking notice when a free bound edit creates a degenerate region', () => {
    const store = usePracticeStore()
    loadProject(store, makeProject())

    store.setLoopMode(LOOP_MODES.FREE, { measureIndex: 1, scoreBeat: 8 })
    store.setFreeLoopBound('end', 12)
    store.nudgeFreeLoopBound('start', 1)
    expect(store.isLoopEnabled).toBe(true)
    store.setFreeLoopBound('end', 9)
    expect(store.loopRegion).toMatchObject({ mode: 'free' })
    expect(store.resolvedLoop?.isValid).toBe(false)
    expect(store.isLoopEnabled).toBe(false)
    expect(store.loopNotice).toBeTruthy()

    // Re-applying the same degenerate bound must keep the notice visible.
    store.setFreeLoopBound('end', 9)
    expect(store.loopNotice).toBeTruthy()
  })
})
