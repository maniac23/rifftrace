import { describe, expect, it } from 'vitest'
import * as alphaTab from '@coderline/alphatab'
import { buildStudioScore } from '~/lib/practice-score'
import type { PracticeProject } from '~/lib/practice-schemas'

const rational = (numerator: number, denominator = 1) => ({ numerator, denominator })

function tuning(id: string, name: string, pitchesLowToHigh: number[]) {
  const strings = [6, 5, 4, 3, 2, 1].map((string, index) => ({
    string,
    openPitch: pitchesLowToHigh[index]!,
  }))
  return { id, name, strings }
}

function notation(overrides: Record<string, unknown> = {}) {
  return {
    duration: null,
    dynamics: null,
    tieRole: 'none',
    tuplet: null,
    palmMute: false,
    letRing: false,
    hammerPull: 'none',
    bendType: null,
    bendPoints: [],
    slideInType: null,
    slideOutType: null,
    harmonicType: null,
    harmonicValue: null,
    vibrato: null,
    isStaccato: false,
    isDead: false,
    isGhost: false,
    isAccentuated: false,
    ...overrides,
  } as never
}

function makeProject(): PracticeProject {
  const lead = {
    id: 'track-lead',
    name: 'Lead Guitar',
    sourceChannel: 1,
    tuning: tuning('standard', 'Standard E', [40, 45, 50, 55, 59, 64]),
    notes: [
      {
        id: 'bar1-note',
        position: { string: 1, fret: 0 },
        startBeat: rational(0),
        durationBeats: rational(2),
        velocity: 90,
        notation: notation({
          dynamics: 'mf',
          palmMute: true,
          letRing: true,
          hammerPull: 'origin',
          bendType: 'bend',
          bendPoints: [
            { offset: 0, value: 0 },
            { offset: 15, value: 4 },
          ],
          slideOutType: 'legato',
          harmonicType: 'natural',
          vibrato: 'slight',
          isAccentuated: true,
        }),
      },
      {
        id: 'bar1-note-2',
        position: { string: 2, fret: 3 },
        startBeat: rational(2),
        durationBeats: rational(2),
        velocity: 85,
        notation: notation({ isStaccato: true }),
      },
      {
        id: 'bar1-note-3',
        position: { string: 1, fret: 2 },
        startBeat: rational(3),
        durationBeats: rational(1),
        velocity: 82,
        notation: notation({ hammerPull: 'destination' }),
      },
      {
        id: 'bar2-note',
        position: { string: 6, fret: 5 },
        startBeat: rational(4),
        durationBeats: rational(4),
        velocity: 88,
        notation: notation(),
      },
      {
        id: 'bar3-note',
        position: { string: 4, fret: 2 },
        startBeat: rational(8),
        durationBeats: rational(1),
        velocity: 80,
        notation: notation({ isGhost: true }),
      },
    ],
  }
  const bass = {
    id: 'track-bass',
    name: 'Bass',
    sourceChannel: 2,
    tuning: tuning('bass', 'Bass', [28, 33, 38, 43, 47, 52]),
    notes: [
      {
        id: 'bass-note',
        position: { string: 1, fret: 7 },
        startBeat: rational(0),
        durationBeats: rational(1),
        velocity: 70,
        notation: notation(),
      },
    ],
  }
  return {
    schemaVersion: 2,
    id: 'project-1',
    name: 'Score Fixture',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    sourceAudio: {
      originalFilename: 'riff.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      durationSec: 4,
      sampleRate: 44100,
      channels: 1,
      bitDepth: 16,
      storedFile: 'source.wav',
      sizeBytes: 352844,
      originalSizeBytes: 352844,
    },
    importedTab: {
      sourceFormat: 'gp8',
      parser: 'alphatab',
      parserVersion: '1.9.0',
      title: 'Score Fixture "Live"',
      originalFilename: 'fixture.gp',
      sourceSha256: 'sha',
      encoding: 'utf-8',
      writtenTempoMap: [
        { beat: rational(0), bpm: rational(120) },
        { beat: rational(8), bpm: rational(90) },
      ],
      timeSignatureMap: [
        { beat: rational(0), numerator: 4, denominator: 4 },
        { beat: rational(8), numerator: 2, denominator: 4 },
      ],
      measures: [
        { index: 0, startBeat: rational(0), durationBeats: rational(4), timeSignature: { numerator: 4, denominator: 4 } },
        { index: 1, startBeat: rational(4), durationBeats: rational(4), timeSignature: { numerator: 4, denominator: 4 } },
        { index: 2, startBeat: rational(8), durationBeats: rational(2), timeSignature: { numerator: 2, denominator: 4 } },
      ],
      tracks: [lead, bass],
      activeTrackId: 'track-lead',
    } as never,
    importReport: {} as never,
    alignment: {
      anchorRevision: 0,
      tempoScale: rational(1),
      anchors: [{ scoreBeat: rational(0), sourceSeconds: 0, id: null }],
    },
    manifest: {} as never,
  } as PracticeProject
}

describe('studio score generation', () => {
  it('builds an unrolled read-only score from the normalized active track', () => {
    const project = makeProject()
    const view = buildStudioScore(project)
    expect(view.trackName).toBe('Lead Guitar')
    expect(view.tuningLabels).toEqual(['E4', 'B3', 'G3', 'D3', 'A2', 'E2'])
    expect(view.measureCount).toBe(3)
    expect(view.noteCount).toBe(5)
    expect(view.tex).toContain('\\track "Lead Guitar"')
    expect(view.tex).toContain('\\tuning (E4 B3 G3 D3 A2 E2)')
    expect(view.tex).not.toContain('Bass')
    expect(view.tex).not.toContain('7.1')

    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(view.tex)
    expect(score.tracks).toHaveLength(1)
    expect(score.tracks[0]!.name).toBe('Lead Guitar')
    expect(score.tracks[0]!.staves[0]!.stringTuning.tunings).toEqual([64, 59, 55, 50, 45, 40])
    expect(score.tracks[0]!.staves[0]!.tuning).toEqual([64, 59, 55, 50, 45, 40])
    const bars = score.tracks[0]!.staves[0]!.bars
    expect(bars).toHaveLength(3)
    expect(bars[0]!.masterBar.timeSignatureNumerator).toBe(4)
    expect(bars[1]!.masterBar.timeSignatureNumerator).toBe(4)
    expect(bars[2]!.masterBar.timeSignatureNumerator).toBe(2)
    expect(bars[2]!.masterBar.timeSignatureDenominator).toBe(4)
    expect(bars[0]!.masterBar.tempoAutomations[0]!.value).toBe(120)
    expect(bars[2]!.masterBar.tempoAutomations[0]!.value).toBe(90)

    const firstBarNotes = bars[0]!.voices[0]!.beats
      .flatMap((beat) => beat.notes)
      .filter((note) => !note.isTieDestination)
    expect(firstBarNotes.map((note) => [note.string, note.fret])).toEqual([
      [6, 0],
      [5, 3],
      [6, 2],
    ])
    const firstNote = firstBarNotes[0]!
    expect(firstNote.isPalmMute).toBe(true)
    expect(firstNote.isLetRing).toBe(true)
    expect(firstNote.isHammerPullOrigin).toBe(true)
    expect(firstNote.slideOutType).toBe(2)
    expect(firstNote.bendPoints?.length).toBeGreaterThanOrEqual(2)
    expect(firstNote.vibrato).toBe(1)
    expect(firstNote.accentuated).toBe(1)
    expect(firstNote.harmonicType).toBe(1)
    const secondNote = firstBarNotes[1]!
    expect(secondNote.isStaccato).toBe(true)
    const lastNote = bars[2]!.voices[0]!.beats.flatMap((beat) => beat.notes)[0]!
    expect([lastNote.string, lastNote.fret]).toEqual([3, 2])
    expect(lastNote.isGhost).toBe(true)
    expect(bars[0]!.voices[0]!.beats[0]!.dynamics).toBeDefined()
  })

  it('keeps decomposed long notes tied instead of re-attacking and exposes mid-measure tempo changes', () => {
    const project = makeProject()
    const tab = project.importedTab
    const lead = tab.tracks.find((track) => track.id === tab.activeTrackId)!
    lead.notes = [
      {
        id: 'long-a',
        position: { string: 1, fret: 5 },
        startBeat: rational(0),
        durationBeats: rational(5, 2),
        velocity: 90,
        notation: notation(),
      },
      {
        id: 'long-b',
        position: { string: 2, fret: 7 },
        startBeat: rational(5, 2),
        durationBeats: rational(3, 2),
        velocity: 88,
        notation: notation(),
      },
    ]
    tab.writtenTempoMap = [
      { beat: rational(0), bpm: rational(120) },
      { beat: rational(1), bpm: rational(265, 2) },
    ]

    const view = buildStudioScore(project)
    expect(view.tempoChanges).toContainEqual({
      measureIndex: 0,
      ratioPosition: 0.25,
      bpm: 132.5,
    })

    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(view.tex)
    const beats = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats
    expect(beats.length).toBe(3)
    const beatNotes = beats.map((beat) => beat.notes.map((note) => ({
      fret: note.fret,
      string: note.string,
      isTieDestination: note.isTieDestination,
    })))
    expect(beatNotes).toEqual([
      [{ fret: 5, string: 6, isTieDestination: false }],
      [{ fret: 5, string: 6, isTieDestination: true }],
      [{ fret: 7, string: 5, isTieDestination: false }],
    ])
  })
})
