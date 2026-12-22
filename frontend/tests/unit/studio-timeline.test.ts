import { describe, expect, it } from 'vitest'
import {
  formatStudioSelection,
  resolveStudioSelectionAtMeasure,
  resolveStudioSelectionAtScoreBeat,
  resolveStudioSelectionAtSource,
  sourceTimeAtScoreBeat,
  scoreBeatAtSourceTime,
} from '~/lib/studio-timeline'
import type { PracticeProject } from '~/lib/practice-schemas'

const rational = (numerator: number, denominator = 1) => ({ numerator, denominator })

function makeProject(overrides: Partial<PracticeProject> = {}): PracticeProject {
  const measures = [
    { index: 0, startBeat: rational(0), durationBeats: rational(4), timeSignature: { numerator: 4, denominator: 4 } },
    { index: 1, startBeat: rational(4), durationBeats: rational(4), timeSignature: { numerator: 4, denominator: 4 } },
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
      writtenTempoMap: [
        { beat: rational(0), bpm: rational(120) },
        { beat: rational(1), bpm: rational(60) },
      ],
      timeSignatureMap: [{ beat: rational(0), numerator: 4, denominator: 4 }],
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
    alignment: {
      anchorRevision: 0,
      tempoScale: rational(1),
      anchors: [{ scoreBeat: rational(0), sourceSeconds: 0, id: null }],
    },
    manifest: {
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00Z',
      files: {},
      revisions: { alignment: 0 },
    },
    ...overrides,
  } as PracticeProject
}

describe('Source Time timeline mapping', () => {
  it('integrates the Written Tempo Map including mid-measure fractional changes', () => {
    const project = makeProject()
    expect(sourceTimeAtScoreBeat(project, 0)).toBeCloseTo(0, 6)
    expect(sourceTimeAtScoreBeat(project, 1)).toBeCloseTo(0.5, 6)
    expect(sourceTimeAtScoreBeat(project, 1.5)).toBeCloseTo(1, 6)
    expect(sourceTimeAtScoreBeat(project, 4)).toBeCloseTo(3.5, 6)
    expect(sourceTimeAtScoreBeat(project, 8)).toBeCloseTo(7.5, 6)
  })

  it('inverts Source Time through written score time and clamps the score cursor at edges', () => {
    const project = makeProject()
    const inside = resolveStudioSelectionAtSource(project, 3.5)
    expect(inside.scoreBeat).toBeCloseTo(4, 6)
    expect(inside.measureIndex).toBe(1)
    expect(inside.beatInMeasure).toBeCloseTo(0, 6)
    expect(inside.clamped).toBeNull()
    expect(inside.origin).toBe('waveform')

    const beforeMeasure = resolveStudioSelectionAtSource(project, 1.25)
    expect(beforeMeasure.scoreBeat).toBeCloseTo(1.75, 6)
    expect(beforeMeasure.measureIndex).toBe(0)
    expect(beforeMeasure.beatInMeasure).toBeCloseTo(1.75, 6)
    expect(beforeMeasure.clamped).toBeNull()

    const beforeStart = resolveStudioSelectionAtSource(project, -2)
    expect(beforeStart.sourceSeconds).toBeCloseTo(0, 6)
    expect(beforeStart.scoreBeat).toBeCloseTo(0, 6)
    expect(beforeStart.measureIndex).toBe(0)
    expect(beforeStart.clamped).toBeNull()

    const afterScoreBeat = resolveStudioSelectionAtScoreBeat(project, 99)
    expect(afterScoreBeat.scoreBeat).toBeCloseTo(8, 6)
    expect(afterScoreBeat.sourceSeconds).toBeCloseTo(7.5, 6)
    expect(afterScoreBeat.clamped).toBe('end')

    const afterScore = resolveStudioSelectionAtSource(project, 30)
    expect(afterScore.sourceSeconds).toBeCloseTo(10, 6)
    expect(afterScore.scoreBeat).toBeCloseTo(8, 6)
    expect(afterScore.measureIndex).toBe(1)
    expect(afterScore.beatInMeasure).toBeCloseTo(4, 6)
    expect(afterScore.clamped).toBe('end')

    const beyondSource = resolveStudioSelectionAtSource(project, 12)
    expect(beyondSource.sourceSeconds).toBeCloseTo(10, 6)
    expect(beyondSource.scoreBeat).toBeCloseTo(8, 6)
    expect(beyondSource.clamped).toBe('end')
  })

  it('uses the affine single-anchor form with Tempo Scale', () => {
    const project = makeProject({
      alignment: {
        anchorRevision: 2,
        tempoScale: rational(1, 2),
        anchors: [{ scoreBeat: rational(1), sourceSeconds: 4, id: null }],
      },
    })
    expect(sourceTimeAtScoreBeat(project, 0)).toBeCloseTo(3.75, 6)
    expect(sourceTimeAtScoreBeat(project, 1)).toBeCloseTo(4, 6)
    expect(sourceTimeAtScoreBeat(project, 4)).toBeCloseTo(5.5, 6)
    expect(scoreBeatAtSourceTime(project, 5)).toBeCloseTo(3, 6)
    const beforeStart = resolveStudioSelectionAtSource(project, 0)
    expect(beforeStart.scoreBeat).toBeCloseTo(0, 6)
    expect(beforeStart.clamped).toBe('start')
  })

  it('interpolates and extrapolates with nearest segment slope for multiple anchors', () => {
    const project = makeProject({
      alignment: {
        anchorRevision: 3,
        tempoScale: rational(1),
        anchors: [
          { scoreBeat: rational(1), sourceSeconds: 2, id: 'anchor-1' },
          { scoreBeat: rational(4), sourceSeconds: 8, id: 'anchor-2' },
        ],
      },
    })
    // Written time is 0.5s for beat 0..1 and 1s per beat after beat 1.
    expect(sourceTimeAtScoreBeat(project, 0)).toBeCloseTo(1, 6)
    expect(sourceTimeAtScoreBeat(project, 1)).toBeCloseTo(2, 6)
    expect(sourceTimeAtScoreBeat(project, 4)).toBeCloseTo(8, 6)
    // After the last anchor, extrapolate using the beat 1..4 segment slope.
    expect(sourceTimeAtScoreBeat(project, 6)).toBeCloseTo(12, 6)
    expect(scoreBeatAtSourceTime(project, 14)).toBeCloseTo(7, 6)
  })

  it('chooses concrete measures and beats for score interaction', () => {
    const project = makeProject()
    const measure = resolveStudioSelectionAtMeasure(project, 1)
    expect(measure.measureIndex).toBe(1)
    expect(measure.scoreBeat).toBeCloseTo(4, 6)
    expect(measure.sourceSeconds).toBeCloseTo(3.5, 6)
    expect(measure.origin).toBe('score')
    expect(formatStudioSelection(measure)).toBe('Measure 2 · Beat 1')

    const beat = resolveStudioSelectionAtScoreBeat(project, 5.5)
    expect(beat.measureIndex).toBe(1)
    expect(beat.beatInMeasure).toBeCloseTo(1.5, 6)
    expect(beat.sourceSeconds).toBeCloseTo(5, 6)
    expect(formatStudioSelection(beat)).toBe('Measure 2 · Beat 2')
  })
})
