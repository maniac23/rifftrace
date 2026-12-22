import { describe, expect, it } from 'vitest'
import {
  addRationals,
  compareRationals,
  divideRationals,
  multiplyRationals,
  rational,
  rationalToNumber,
  reduceRational,
  subtractRationals,
} from '~/lib/practice-rational'
import { practiceAlignmentSchema, type PracticeProject } from '~/lib/practice-schemas'
import {
  alignmentWarnings,
  createProvisionalAlignment,
  OFFSET_NUDGES,
  nudgeTempoScale,
  offsetAlignment,
  performedTempoAtBeat,
  pinAlignment,
  projectWithAlignment,
  resetAlignmentCandidate,
  snapBeatToGrid,
  TEMPO_SCALE_NUDGES,
  validateAlignmentCandidate,
  writtenBpmAtBeat,
  writtenSecondsAtBeat,
} from '~/lib/sync-alignment'
import {
  resolveStudioSelectionAtSource,
  scoreBeatAtSourceTime,
  sourceTimeAtScoreBeat,
  writtenTimeAtBeat,
} from '~/lib/studio-timeline'

const r = (numerator: number, denominator = 1) => rational(numerator, denominator)

function makeProject(overrides: Partial<PracticeProject> = {}): PracticeProject {
  const measures = [
    {
      index: 0,
      startBeat: r(0),
      durationBeats: r(4),
      timeSignature: { numerator: 4, denominator: 4 },
    },
    {
      index: 1,
      startBeat: r(4),
      durationBeats: r(4),
      timeSignature: { numerator: 4, denominator: 4 },
    },
  ]
  return {
    schemaVersion: 2,
    id: 'project-1',
    name: 'Timing Study',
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
      title: 'Timing Study',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      writtenTempoMap: [
        { beat: r(0), bpm: r(120) },
        { beat: r(3, 2), bpm: r(90) },
        { beat: r(4), bpm: r(140) },
      ],
      timeSignatureMap: [{ beat: r(0), numerator: 4, denominator: 4 }],
      measures,
      tracks: [],
      activeTrackId: 'track-1',
    },
    importReport: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      unrolledMeasureCount: 2,
      sourceMeasureCount: 2,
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
    alignment: createProvisionalAlignment(),
    manifest: {
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00Z',
      files: {},
      revisions: { alignment: 0 },
    },
    ...overrides,
  } as PracticeProject
}

function unwrap(
  result: ReturnType<typeof pinAlignment>,
): NonNullable<Extract<typeof result, { ok: true }>['alignment']> {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  return result.alignment
}

describe('rational arithmetic helpers', () => {
  it('reduces, normalizes zero, compares, and composes exact fractions', () => {
    expect(reduceRational({ numerator: 2, denominator: 4 })).toEqual({ numerator: 1, denominator: 2 })
    expect(r(0, -5)).toEqual({ numerator: 0, denominator: 1 })
    expect(r(-3, -6)).toEqual({ numerator: 1, denominator: 2 })
    expect(compareRationals(r(1, 2), r(2, 4))).toBe(0)
    expect(compareRationals(r(3, 4), r(2, 3))).toBe(1)
    expect(compareRationals(r(1, 3), r(1, 2))).toBe(-1)
  })

  it('holds additive and multiplicative identities across a fraction table', () => {
    const fractions = [r(0), r(1, 2), r(-3, 4), r(5, 3), r(-7, 5), r(11, 7)]
    for (const left of fractions) {
      for (const right of fractions) {
        expect(
          compareRationals(addRationals(left, right), addRationals(right, left)),
        ).toBe(0)
        expect(
          compareRationals(subtractRationals(addRationals(left, right), right), left),
        ).toBe(0)
        expect(
          compareRationals(multiplyRationals(left, right), multiplyRationals(right, left)),
        ).toBe(0)
        if (right.numerator !== 0) {
          expect(
            compareRationals(divideRationals(multiplyRationals(left, right), right), left),
          ).toBe(0)
        }
      }
    }
  })
})

describe('Written Tempo Map integration and inversion', () => {
  it('integrates fractional mid-measure tempo changes and inverts across segments', () => {
    const project = makeProject()
    expect(writtenSecondsAtBeat(project, 0)).toBeCloseTo(0, 9)
    expect(writtenSecondsAtBeat(project, 1.5)).toBeCloseTo(0.75, 9)
    expect(writtenSecondsAtBeat(project, 4)).toBeCloseTo(29 / 12, 9)
    expect(writtenSecondsAtBeat(project, 8)).toBeCloseTo(347 / 84, 9)
    expect(
      writtenTimeAtBeat(project.importedTab.writtenTempoMap, 5.25),
    ).toBeCloseTo(29 / 12 + 1.25 * (60 / 140), 9)

    for (const beat of [0, 0.5, 1.5, 2.25, 4, 5.5, 8]) {
      const source = sourceTimeAtScoreBeat(project, beat)
      expect(scoreBeatAtSourceTime(project, source)).toBeCloseTo(beat, 6)
    }
  })

  it('maps a single manual anchor affinely and clamps selection outside mapped score time', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    const scaled = nudgeTempoScale(project, pinned, r(6, 5))
    expect(scaled.ok).toBe(true)
    if (!scaled.ok) return
    expect(scaled.alignment.tempoScale).toEqual(r(6, 5))
    expect(scaled.alignment.anchors[0]?.sourceSeconds).toBe(3)
    expect(scaled.alignment.anchorRevision).toBe(2)
    const calibrated = projectWithAlignment(project, scaled.alignment)

    expect(sourceTimeAtScoreBeat(calibrated, 4)).toBeCloseTo(3, 9)
    expect(sourceTimeAtScoreBeat(calibrated, 0)).toBeCloseTo(0.1, 9)
    expect(sourceTimeAtScoreBeat(calibrated, 8)).toBeCloseTo(177 / 35, 9)
    expect(sourceTimeAtScoreBeat(calibrated, 1.5) - sourceTimeAtScoreBeat(calibrated, 4))
      .toBeCloseTo((6 / 5) * (writtenSecondsAtBeat(calibrated, 1.5) - writtenSecondsAtBeat(calibrated, 4)), 9)

    for (const beat of [0, 0.25, 1.5, 2.75, 4, 6.5, 8]) {
      const source = sourceTimeAtScoreBeat(calibrated, beat)
      expect(scoreBeatAtSourceTime(calibrated, source)).toBeCloseTo(beat, 6)
    }

    const beforeScore = resolveStudioSelectionAtSource(calibrated, 0)
    expect(beforeScore.scoreBeat).toBeCloseTo(0, 6)
    expect(beforeScore.clamped).toBe('start')
    const afterScore = resolveStudioSelectionAtSource(calibrated, 12)
    expect(afterScore.scoreBeat).toBeCloseTo(8, 6)
    expect(afterScore.clamped).toBe('end')
  })
})

describe('manual Sync anchor editing', () => {
  it('transitions provisional to pinned, snaps beats to the expanded measure grid, and moves one anchor', () => {
    const project = makeProject()
    const provisional = createProvisionalAlignment()
    expect(provisional).toEqual({
      anchorRevision: 0,
      tempoScale: r(1),
      anchors: [],
    })

    const first = unwrap(pinAlignment(project, provisional, 1.4, 1.2))
    expect(first.anchorRevision).toBe(1)
    expect(first.tempoScale).toEqual(r(1))
    expect(first.anchors).toHaveLength(1)
    expect(first.anchors[0]?.scoreBeat).toEqual(r(1))
    expect(first.anchors[0]?.sourceSeconds).toBe(1.2)

    const moved = unwrap(pinAlignment(project, first, 4.4, 2.8))
    expect(moved.anchorRevision).toBe(2)
    expect(moved.anchors).toHaveLength(1)
    expect(moved.anchors[0]?.scoreBeat).toEqual(r(4))
    expect(moved.anchors[0]?.sourceSeconds).toBe(2.8)
    expect(moved.anchors[0]?.id).toBe(first.anchors[0]?.id)
  })

  it('snaps fractional measure boundaries from the expanded measure grid', () => {
    const project = makeProject()
    project.importedTab.measures = [
      {
        index: 0,
        startBeat: r(0),
        durationBeats: r(3, 2),
        timeSignature: { numerator: 3, denominator: 4 },
      },
      {
        index: 1,
        startBeat: r(3, 2),
        durationBeats: r(3, 2),
        timeSignature: { numerator: 3, denominator: 4 },
      },
    ]
    expect(snapBeatToGrid(project, 0.4)).toEqual(r(0))
    expect(snapBeatToGrid(project, 1.6)).toEqual(r(3, 2))
    expect(snapBeatToGrid(project, 2.6)).toEqual(r(5, 2))
    expect(snapBeatToGrid(project, 99)).toEqual(r(3))
  })

  it('moves the anchor Source Time with both offset nudge sizes and clamps invalid offsets', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    for (const nudge of OFFSET_NUDGES) {
      const nudged = unwrap(offsetAlignment(project, pinned, nudge.deltaSeconds))
      expect(nudged.anchorRevision).toBe(pinned.anchorRevision + 1)
      expect(nudged.tempoScale).toEqual(pinned.tempoScale)
      expect(nudged.anchors).toHaveLength(1)
      expect(nudged.anchors[0]?.scoreBeat).toEqual(r(4))
      expect(nudged.anchors[0]?.sourceSeconds).toBeCloseTo(
        pinned.anchors[0]!.sourceSeconds + nudge.deltaSeconds,
        9,
      )
    }
    const early = unwrap(offsetAlignment(project, pinned, -0.1))
    expect(early.anchors[0]?.sourceSeconds).toBeCloseTo(2.9, 9)
    const later = unwrap(offsetAlignment(project, pinned, 0.01))
    expect(later.anchors[0]?.sourceSeconds).toBeCloseTo(3.01, 9)

    const tooLate = offsetAlignment(project, pinned, 9.5)
    expect(tooLate.ok).toBe(false)
    const atStart = unwrap(pinAlignment(project, createProvisionalAlignment(), 0, 0))
    const tooEarly = offsetAlignment(project, atStart, -0.01)
    expect(tooEarly.ok).toBe(false)
  })

  it('multiplies Tempo Scale with both nudge sizes around the fixed anchor', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    for (const nudge of TEMPO_SCALE_NUDGES) {
      const nudged = unwrap(nudgeTempoScale(project, pinned, nudge.factor))
      expect(nudged.anchorRevision).toBe(pinned.anchorRevision + 1)
      expect(nudged.tempoScale).toEqual(multiplyRationals(pinned.tempoScale, nudge.factor))
      expect(nudged.anchors).toHaveLength(1)
      expect(nudged.anchors[0]?.scoreBeat).toEqual(r(4))
      expect(nudged.anchors[0]?.sourceSeconds).toBe(3)
    }
    const slower = unwrap(nudgeTempoScale(project, pinned, r(99, 100)))
    expect(rationalToNumber(slower.tempoScale)).toBeCloseTo(0.99, 9)
    const faster = unwrap(nudgeTempoScale(project, pinned, r(101, 100)))
    expect(rationalToNumber(faster.tempoScale)).toBeCloseTo(1.01, 9)
  })

  it('rejects provisional nudges and invalid candidates while retaining the previous valid alignment', () => {
    const project = makeProject()
    const provisional = createProvisionalAlignment()
    const noAnchorOffset = offsetAlignment(project, provisional, 0.01)
    expect(noAnchorOffset.ok).toBe(false)
    const noAnchorScale = nudgeTempoScale(project, provisional, r(101, 100))
    expect(noAnchorScale.ok).toBe(false)
    expect(provisional).toEqual(createProvisionalAlignment())

    const badSourcePins = [
      pinAlignment(project, provisional, 4, -0.1),
      pinAlignment(project, provisional, 4, 12.1),
      pinAlignment(project, provisional, 4, Number.NaN),
      pinAlignment(project, provisional, 4, Number.POSITIVE_INFINITY),
    ]
    for (const result of badSourcePins) {
      expect(result.ok).toBe(false)
    }
    expect(offsetAlignment(project, unwrap(pinAlignment(project, provisional, 4, 3)), Number.NaN).ok)
      .toBe(false)
    expect(nudgeTempoScale(project, unwrap(pinAlignment(project, provisional, 4, 3)), r(0)).ok)
      .toBe(false)
    expect(nudgeTempoScale(project, unwrap(pinAlignment(project, provisional, 4, 3)), r(-1)).ok)
      .toBe(false)
    expect(
      nudgeTempoScale(
        project,
        unwrap(pinAlignment(project, provisional, 4, 3)),
        { numerator: Number.NaN, denominator: 1 },
      ).ok,
    ).toBe(false)

    const excluded = [
      {
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [
          { scoreBeat: r(0), sourceSeconds: 0, id: null },
          { scoreBeat: r(1), sourceSeconds: 1, id: null },
        ],
      },
      { anchorRevision: 1, tempoScale: r(2), anchors: [] },
      {
        anchorRevision: 1,
        tempoScale: r(0),
        anchors: [{ scoreBeat: r(0), sourceSeconds: 0, id: null }],
      },
      {
        anchorRevision: 1,
        tempoScale: r(-1),
        anchors: [{ scoreBeat: r(0), sourceSeconds: 0, id: null }],
      },
      {
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [{ scoreBeat: r(999), sourceSeconds: 0, id: null }],
      },
      {
        anchorRevision: -1,
        tempoScale: r(1),
        anchors: [{ scoreBeat: r(0), sourceSeconds: 0, id: null }],
      },
    ]
    for (const candidate of excluded) {
      expect(validateAlignmentCandidate(project, candidate)).not.toBeNull()
    }
    expect(
      validateAlignmentCandidate(project, { anchorRevision: 0, tempoScale: r(1), anchors: [] }),
    ).toBeNull()

    expect(
      practiceAlignmentSchema.safeParse({
        anchorRevision: 0,
        tempoScale: r(1),
        anchors: [],
      }).success,
    ).toBe(true)
    expect(
      practiceAlignmentSchema.safeParse({
        anchorRevision: 1,
        tempoScale: r(1),
        anchors: [
          { scoreBeat: r(0), sourceSeconds: 0, id: null },
          { scoreBeat: r(0), sourceSeconds: 0.5, id: null },
        ],
      }).success,
    ).toBe(false)
    expect(
      practiceAlignmentSchema.safeParse({
        anchorRevision: 1,
        tempoScale: r(2),
        anchors: [],
      }).success,
    ).toBe(false)
  })

  it('resets to a provisional candidate and increments the edit revision', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    expect(pinned.anchorRevision).toBe(1)
    const reset = resetAlignmentCandidate(pinned)
    expect(reset).toEqual({
      anchorRevision: 2,
      tempoScale: r(1),
      anchors: [],
    })
    expect(validateAlignmentCandidate(project, reset)).toBeNull()
  })
})

describe('derived performed tempo and non-blocking warnings', () => {
  it('derives local performed BPM from the written tempo at the selected beat divided by Tempo Scale', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    const scaled = unwrap(nudgeTempoScale(project, pinned, r(1, 2)))
    expect(writtenBpmAtBeat(project, 1.5)).toBe(90)
    expect(writtenBpmAtBeat(project, 4)).toBe(140)
    expect(writtenBpmAtBeat(project, 5)).toBe(140)
    expect(performedTempoAtBeat(project, scaled, 1.5)).toEqual({
      writtenBpm: 90,
      performedBpm: 180,
      tempoScale: 0.5,
    })
    expect(performedTempoAtBeat(project, scaled, 4).performedBpm).toBe(280)
  })

  it('warns outside roughly 0.5x-2x written tempo or 20-400 BPM without blocking edits', () => {
    const project = makeProject()
    const pinned = unwrap(pinAlignment(project, createProvisionalAlignment(), 4, 3))
    const cases: Array<{ scale: ReturnType<typeof r>; codes: string[] }> = [
      { scale: r(1), codes: [] },
      { scale: r(1, 2), codes: [] },
      { scale: r(2), codes: [] },
      { scale: r(2, 5), codes: ['tempo-ratio'] },
      { scale: r(4), codes: ['tempo-ratio'] },
      { scale: r(1, 4), codes: ['tempo-ratio', 'performed-range'] },
    ]
    for (const testCase of cases) {
      const alignment = {
        anchorRevision: 1,
        tempoScale: testCase.scale,
        anchors: pinned.anchors,
      }
      expect(alignmentWarnings(project, alignment, 4).map((warning) => warning.code))
        .toEqual(testCase.codes)
    }

    const boundaryProject = makeProject()
    boundaryProject.importedTab.writtenTempoMap = [
      { beat: r(0), bpm: r(200) },
      { beat: r(4), bpm: r(40) },
    ]
    expect(
      alignmentWarnings(
        boundaryProject,
        { anchorRevision: 1, tempoScale: r(1, 2), anchors: pinned.anchors },
        0,
      ),
    ).toEqual([])
    expect(
      alignmentWarnings(
        boundaryProject,
        { anchorRevision: 1, tempoScale: r(2), anchors: pinned.anchors },
        4,
      ),
    ).toEqual([])

    const warned = nudgeTempoScale(project, pinned, r(1, 10))
    expect(warned.ok).toBe(true)
    if (!warned.ok) return
    expect(alignmentWarnings(project, warned.alignment, 4).length).toBeGreaterThan(0)
  })
})
