import { describe, expect, it } from 'vitest'
import type { PracticeMeasure, PracticeProject, PracticeTempoMapEntry } from '~/lib/practice-schemas'
import { practiceProjectSchema } from '~/lib/practice-schemas'
import { replacementPreservesAlignment, type TabGridCandidate } from '~/lib/practice-replacement'

const r = (numerator: number, denominator = 1) => ({ numerator, denominator })

function makeMeasures(): PracticeMeasure[] {
  return [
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
}

function makeTempoMap(): PracticeTempoMapEntry[] {
  return [
    { beat: r(0), bpm: r(120) },
    { beat: r(4), bpm: r(90) },
  ]
}

function makeProject(overrides: Partial<PracticeProject> = {}): PracticeProject {
  return practiceProjectSchema.parse({
    schemaVersion: 2,
    id: 'project-1',
    name: 'Timing Study',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    sourceAudio: {
      originalFilename: 'riff.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      durationSec: 10,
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
      encoding: null,
      writtenTempoMap: makeTempoMap(),
      timeSignatureMap: [{ beat: r(0), numerator: 4, denominator: 4 }],
      measures: makeMeasures(),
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
    alignment: {
      anchorRevision: 2,
      tempoScale: { numerator: 101, denominator: 100 },
      anchors: [{ scoreBeat: r(4), sourceSeconds: 4.5, id: null }],
    },
    manifest: {
      schemaVersion: 2,
      files: {
        'source.wav': { sha256: 'a'.repeat(64), sizeBytes: 882044 },
        'tab-source.mid': { sha256: 'b'.repeat(64), sizeBytes: 128 },
      },
    },
    ...overrides,
  })
}

describe('replacementPreservesAlignment', () => {
  it('preserves alignment when unrolled measure grid and written tempo map match with equivalent rationals', () => {
    const project = makeProject()
    const candidate: TabGridCandidate = {
      measures: [
        {
          index: 0,
          startBeat: r(0, 4),
          durationBeats: r(8, 2),
          timeSignature: { numerator: 4, denominator: 4 },
        },
        {
          index: 1,
          startBeat: r(8, 2),
          durationBeats: r(16, 4),
          timeSignature: { numerator: 4, denominator: 4 },
        },
      ],
      writtenTempoMap: [
        { beat: r(0, 2), bpm: r(240, 2) },
        { beat: r(8, 2), bpm: r(180, 2) },
      ],
    }
    expect(replacementPreservesAlignment(project, candidate)).toBe(true)
  })

  it('rejects preservation when measure count, start, duration, meter, or written tempo differ', () => {
    const project = makeProject()
    const base = { measures: makeMeasures(), writtenTempoMap: makeTempoMap() }

    expect(replacementPreservesAlignment(project, { ...base, measures: makeMeasures().slice(0, 1) })).toBe(
      false,
    )

    const shiftedStart = makeMeasures()
    shiftedStart[1] = { ...shiftedStart[1]!, startBeat: r(3) }
    expect(replacementPreservesAlignment(project, { ...base, measures: shiftedStart })).toBe(false)

    const changedDuration = makeMeasures()
    changedDuration[1] = { ...changedDuration[1]!, durationBeats: r(3) }
    expect(replacementPreservesAlignment(project, { ...base, measures: changedDuration })).toBe(false)

    const changedMeter = makeMeasures()
    changedMeter[0] = {
      ...changedMeter[0]!,
      timeSignature: { numerator: 2, denominator: 4 },
    }
    expect(replacementPreservesAlignment(project, { ...base, measures: changedMeter })).toBe(false)

    expect(
      replacementPreservesAlignment(project, {
        ...base,
        writtenTempoMap: [{ beat: r(0), bpm: r(130) }, { beat: r(4), bpm: r(90) }],
      }),
    ).toBe(false)

    expect(
      replacementPreservesAlignment(project, {
        ...base,
        writtenTempoMap: [...makeTempoMap(), { beat: r(8), bpm: r(90) }],
      }),
    ).toBe(false)
  })

  it('rejects preservation when an existing anchor falls outside the new timeline or audio duration', () => {
    const outOfRangeBeat = makeProject()
    outOfRangeBeat.alignment.anchors = [{ scoreBeat: r(9), sourceSeconds: 4, id: null }]
    expect(
      replacementPreservesAlignment(outOfRangeBeat, {
        measures: makeMeasures(),
        writtenTempoMap: makeTempoMap(),
      }),
    ).toBe(false)

    const outOfRangeSource = makeProject()
    outOfRangeSource.alignment.anchors = [{ scoreBeat: r(4), sourceSeconds: 10.5, id: null }]
    expect(
      replacementPreservesAlignment(outOfRangeSource, {
        measures: makeMeasures(),
        writtenTempoMap: makeTempoMap(),
      }),
    ).toBe(false)
  })

  it('preserves provisional alignment on identical grid and tempo', () => {
    const project = makeProject()
    project.alignment = { anchorRevision: 3, tempoScale: r(1), anchors: [] }
    expect(
      replacementPreservesAlignment(project, {
        measures: makeMeasures(),
        writtenTempoMap: makeTempoMap(),
      }),
    ).toBe(true)
  })
})
