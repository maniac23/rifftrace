import { describe, expect, it } from 'vitest'
import * as alphaTab from '@coderline/alphatab'
import {
  alphaTabPlaybackRangeForLoop,
  findNoteForAlphaTabNote,
  projectToAlphaTex,
  roundBeatToAlphaTexGrid,
} from '../../app/lib/alphatex'
import type { QuantizationSettings } from '../../app/lib/schemas'
import {
  DADGAD_TUNING,
  HALF_STEP_DOWN_TUNING,
  STANDARD_TUNING,
  makeNote,
  makePosition,
  makeProject,
} from '../fixtures/projects'

function loadScore(tex: string): alphaTab.model.Score {
  return alphaTab.importer.ScoreLoader.loadAlphaTex(tex)
}

function beatsByBar(score: alphaTab.model.Score) {
  return score.tracks[0]!.staves[0]!.bars.map((bar) =>
    bar.voices[0]!.beats.map((beat) => ({
      duration: beat.duration,
      playbackDuration: beat.playbackDuration,
      playbackStart: beat.absolutePlaybackStart,
      dots: beat.dots,
      isRest: beat.isRest,
      notes: beat.notes.map((note) => ({
        string: note.string,
        fret: note.fret,
        realValue: note.realValue,
        isTieOrigin: note.isTieOrigin,
        isTieDestination: note.isTieDestination,
      })),
    })),
  )
}

describe('alphaTab playback range projection', () => {
  it('maps loop milliseconds to ticks using the project tempo and clamps to the score', () => {
    expect(
      alphaTabPlaybackRangeForLoop({ startMs: 1000, endMs: 2000 }, 120, 7680),
    ).toEqual({ startTick: 1920, endTick: 3840 })
    expect(
      alphaTabPlaybackRangeForLoop({ startMs: 1000, endMs: 2000 }, 60, 3840),
    ).toEqual({ startTick: 960, endTick: 1920 })
    expect(
      alphaTabPlaybackRangeForLoop({ startMs: 1500, endMs: 4000 }, 120, 3840),
    ).toEqual({ startTick: 2880, endTick: 3840 })
    expect(
      alphaTabPlaybackRangeForLoop({ startMs: 3000, endMs: 4000 }, 120, 3840),
    ).toBeNull()
    expect(
      alphaTabPlaybackRangeForLoop({ startMs: 1000, endMs: 2000 }, 0, 3840),
    ).toBeNull()
  })
})

describe('projectToAlphaTex projection', () => {
  it('renders canonical metadata, high-to-low tuning, and correct string mapping', () => {
    const project = makeProject({
      title: 'E minor riff',
      tempo: { bpm: 97.5, source: 'manual', confidence: null },
      notes: [
        makeNote({
          id: 'high-e',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'low-g',
          pitch: 43,
          startBeat: 1,
          durationBeats: 1,
          position: makePosition(6, 3),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const staff = score.tracks[0]!.staves[0]!

    expect(result.voiceCount).toBe(1)
    expect(result.measureCount).toBe(1)
    expect(result.omittedNotes).toEqual([])
    expect(result.tex).toContain('\\track "Guitar"')
    expect(result.tex).toContain('\\staff {tabs}')
    expect(result.tex).toContain('\\tuning (E4 B3 G3 D3 A2 E2)')
    expect(result.tex).toContain('\\tempo 97.5')
    expect(result.tex).toContain('\\ts (4 4)')
    expect(score.title).toBe('E minor riff')
    expect(score.tempo).toBe(97.5)
    expect(score.masterBars[0]!.timeSignatureNumerator).toBe(4)
    expect(score.masterBars[0]!.timeSignatureDenominator).toBe(4)
    expect(score.masterBars).toHaveLength(1)
    expect(staff.tuning).toEqual([64, 59, 55, 50, 45, 40])

    const beats = beatsByBar(score)[0]!
    expect(beats).toHaveLength(3)
    expect(beats[0]!.notes).toMatchObject([
      { string: 6, fret: 0, realValue: 64 },
    ])
    expect(beats[1]!.notes).toMatchObject([
      { string: 1, fret: 3, realValue: 43 },
    ])
    expect(beats[2]!.isRest).toBe(true)
  })

  it('renders custom tunings in alphaTab high-to-low order', () => {
    const project = makeProject({
      tuning: HALF_STEP_DOWN_TUNING,
      notes: [
        makeNote({
          id: 'high-eb',
          pitch: 63,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)

    expect(result.tex).toContain('\\tuning (D#4 A#3 F#3 C#3 G#2 D#2)')
    expect(score.tracks[0]!.staves[0]!.tuning).toEqual([63, 58, 54, 49, 44, 39])
    expect(beatsByBar(score)[0]![0]!.notes).toMatchObject([
      { string: 6, fret: 0, realValue: 63 },
    ])
  })

  it('renders DADGAD tuning with string 1 on the highest pitch', () => {
    const project = makeProject({
      tuning: DADGAD_TUNING,
      notes: [
        makeNote({
          id: 'high-d',
          pitch: 62,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)

    expect(result.tex).toContain('\\tuning (D4 A3 G3 D3 A2 D2)')
    expect(score.tracks[0]!.staves[0]!.tuning).toEqual([62, 57, 55, 50, 45, 38])
    expect(beatsByBar(score)[0]![0]!.notes).toMatchObject([
      { string: 6, fret: 0, realValue: 62 },
    ])
  })

  it('emits one sequential chord or rest per slice with dotted durations and ties', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'long-e',
          pitch: 64,
          startBeat: 0,
          durationBeats: 2,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'open-b',
          pitch: 59,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(2, 0),
        }),
        makeNote({
          id: 'short-g',
          pitch: 55,
          startBeat: 2.5,
          durationBeats: 0.5,
          position: makePosition(3, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const beats = beatsByBar(score)[0]!

    expect(result.tex).toContain('(0.1 0.2).4')
    expect(result.tex).toContain('0.1{t}.4')
    expect(result.tex).toContain('r.8')
    expect(beats.map((beat) => [beat.playbackDuration, beat.isRest])).toEqual([
      [960, false],
      [960, false],
      [480, true],
      [480, false],
      [960, true],
    ])
    expect(beats[0]!.notes).toMatchObject([
      { string: 6, fret: 0, realValue: 64, isTieOrigin: true },
      { string: 5, fret: 0, realValue: 59, isTieOrigin: false },
    ])
    expect(beats[1]!.notes).toMatchObject([
      { string: 6, fret: 0, realValue: 64, isTieDestination: true },
    ])
    expect(beats[3]!.notes).toMatchObject([
      { string: 4, fret: 0, realValue: 55 },
    ])
  })

  it('decomposes non-standard slice durations into legal tied beats', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'long-note',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1.25,
          position: makePosition(1, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const beats = beatsByBar(score)[0]!

    expect(result.tex).toContain('0.1.4 0.1{t}.16')
    expect(beats[0]!.playbackDuration).toBe(960)
    expect(beats[1]!.playbackDuration).toBe(240)
    expect(beats[1]!.notes).toMatchObject([
      { fret: 0, isTieDestination: true, string: 6 },
    ])
  })

  it('renders dotted durations as single beat values', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'dotted-quarter',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1.5,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'dotted-eighth',
          pitch: 59,
          startBeat: 2,
          durationBeats: 0.75,
          position: makePosition(2, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const beats = beatsByBar(score)[0]!

    expect(result.tex).toContain('0.1.4{d} r.8 0.2.8{d}')
    expect(beats[0]!.dots).toBe(1)
    expect(beats[0]!.playbackDuration).toBe(1440)
    expect(beats[2]!.dots).toBe(1)
    expect(beats[2]!.playbackDuration).toBe(720)
  })

  it('keeps overlapping notes on the same string in the chord', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'open',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'second-fret',
          pitch: 66,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 2),
        }),
      ],
    })

    const score = loadScore(projectToAlphaTex(project).tex)
    expect(beatsByBar(score)[0]![0]!.notes).toHaveLength(2)
  })

  it('renders trimmed same-string durations as sequential attacks in the editor score', () => {
    const project = makeProject({
      quantization: { enabled: true, grid: '1/8' },
      notes: [
        makeNote({
          id: 'trimmed',
          pitch: 64,
          startBeat: 0,
          durationBeats: 0.5,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'attack',
          pitch: 65,
          startBeat: 0.5,
          durationBeats: 0.5,
          position: makePosition(1, 1),
        }),
      ],
    })

    const beats = beatsByBar(loadScore(projectToAlphaTex(project).tex))[0]!
    const attacks = beats.filter((beat) => !beat.isRest)
    expect(attacks.map((beat) => beat.playbackDuration)).toEqual([480, 480])
    expect(
      attacks.map((beat) => beat.notes.map((note) => [note.string, note.fret])),
    ).toEqual([
      [[6, 0]],
      [[6, 1]],
    ])
  })

  it('emits explicit alphaTab bend points scaled to projected note timing', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'bent',
          pitch: 64,
          startBeat: 0,
          durationBeats: 0.3,
          position: makePosition(1, 0),
          bend: {
            points: [
              { offsetBeats: 0, semitones: 0 },
              { offsetBeats: 0.15, semitones: 1.5 },
              { offsetBeats: 0.3, semitones: 0 },
            ],
          },
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    expect(result.tex).toContain('0.1{be custom (0 0 30 3 60 0)}.16')
    const score = loadScore(result.tex)
    const note = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!.notes[0]!
    expect(note.hasBend).toBe(true)
    expect(note.bendType).toBe(alphaTab.model.BendType.BendRelease)
    expect(note.bendPoints?.map((point) => [point.offset, point.value])).toEqual([
      [0, 0],
      [30, 3],
      [30, 3],
      [60, 0],
    ])
  })

  it('preserves tuplet-aware bend points relative to projected note timing', () => {
    const step = 1 / 3
    const project = makeProject({
      quantization: { enabled: true, grid: '1/8T' },
      notes: [
        makeNote({
          id: 'tuplet-bend',
          pitch: 64,
          startBeat: step,
          durationBeats: step,
          position: makePosition(1, 0),
          bend: {
            points: [
              { offsetBeats: 0, semitones: 0 },
              { offsetBeats: step / 2, semitones: 2 },
              { offsetBeats: step, semitones: 0 },
            ],
          },
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    expect(result.tex).toContain('0.1{be custom (0 0 30 4 60 0)}.8{tu 3 2}')
    const score = loadScore(result.tex)
    const beats = beatsByBar(score)[0]!
    const bendBeat = beats.find((beat) => beat.notes.length > 0)!
    expect(bendBeat.playbackDuration).toBe(320)
    const scoreNote =
      score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats.find(
        (beat) => beat.notes.length > 0,
      )!.notes[0]!
    expect(scoreNote.bendPoints?.map((point) => [point.offset, point.value])).toEqual([
      [0, 0],
      [30, 4],
      [30, 4],
      [60, 0],
    ])
  })

  it('attaches a bend only to the first tied segment and leaves bend-free notes unchanged', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'tied-bend',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1.25,
          position: makePosition(1, 0),
          bend: {
            points: [
              { offsetBeats: 0, semitones: 0 },
              { offsetBeats: 0.625, semitones: 2 },
              { offsetBeats: 1.25, semitones: 0 },
            ],
          },
        }),
        makeNote({
          id: 'plain',
          pitch: 59,
          startBeat: 2,
          durationBeats: 1,
          position: makePosition(2, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    expect(result.tex.match(/\{be /g)).toHaveLength(1)
    expect(result.tex).toContain(
      '0.1{be custom (0 0 30 4 60 0)}.4 0.1{t}.16 r.8{d} 0.2.4',
    )
    const plainBendless = makeProject({
      notes: [
        makeNote({
          id: 'plain',
          pitch: 59,
          startBeat: 2,
          durationBeats: 1,
          position: makePosition(2, 0),
        }),
      ],
    })
    expect(projectToAlphaTex(plainBendless).tex).not.toContain('{be')
  })

  it('reduces dense bend curves to at most four alphaTab points for GP7', () => {
    const project = makeProject({
      quantization: { enabled: true, grid: '1/8' },
      notes: [
        makeNote({
          id: 'dense',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
          bend: {
            points: [
              { offsetBeats: 0, semitones: 0 },
              { offsetBeats: 0.25, semitones: 1 },
              { offsetBeats: 0.5, semitones: 2 },
              { offsetBeats: 0.75, semitones: 1 },
              { offsetBeats: 1, semitones: 0 },
            ],
          },
        }),
      ],
    })

    const tex = projectToAlphaTex(project).tex
    const bendMatch = tex.match(/\{be custom \(([^)]+)\)\}/)
    expect(bendMatch).not.toBeNull()
    const values = bendMatch![1]!.split(' ').map(Number)
    expect(values.length / 2).toBeLessThanOrEqual(4)
    expect(values[0]).toBe(0)
    expect(values[values.length - 2]).toBe(60)
    expect(values).toContain(4)
    const score = loadScore(tex)
    const scoreNote = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!.notes[0]!
    expect(scoreNote.bendPoints).not.toBeNull()
  })

  it('keeps the standard tuning fixture unchanged when projected twice', () => {
    const project = makeProject({
      tuning: STANDARD_TUNING,
      notes: [
        makeNote({ id: 'a', position: makePosition(1, 0), pitch: 64 }),
        makeNote({
          id: 'b',
          startBeat: 1,
          durationBeats: 1,
          position: makePosition(2, 1),
          pitch: 60,
        }),
      ],
    })

    const first = projectToAlphaTex(project)
    const second = projectToAlphaTex(project)
    const reordered = projectToAlphaTex({
      ...project,
      notes: [...project.notes].reverse(),
    })

    expect(second).toEqual(first)
    expect(reordered.tex).toBe(first.tex)
    expect(reordered.omittedNotes).toEqual(first.omittedNotes)
  })

  function fractionalTimingProject(quantization: QuantizationSettings) {
    return makeProject({
      quantization,
      notes: [
        makeNote({
          id: 'low',
          pitch: 64,
          startBeat: 0.13,
          durationBeats: 0.01,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'middle',
          pitch: 59,
          startBeat: 0.38,
          durationBeats: 0.38,
          position: makePosition(2, 0),
        }),
        makeNote({
          id: 'late',
          pitch: 55,
          startBeat: 1.1,
          durationBeats: 0.1,
          position: makePosition(3, 0),
        }),
      ],
    })
  }

  function projectedTiming(project: ReturnType<typeof makeProject>) {
    const score = loadScore(projectToAlphaTex(project).tex)
    return beatsByBar(score)[0]!
      .filter((beat) => !beat.isRest)
      .map((beat) => ({
        start: beat.playbackStart / 960,
        duration: beat.playbackDuration / 960,
        fret: beat.notes[0]!.fret,
        string: beat.notes[0]!.string,
      }))
  }

  function expectFractionalTimingUnchanged(
    project: ReturnType<typeof makeProject>,
  ) {
    expect(
      project.notes.map((note) => [note.startBeat, note.durationBeats]),
    ).toEqual([
      [0.13, 0.01],
      [0.38, 0.38],
      [1.1, 0.1],
    ])
  }

  it('rounds timing to the active sixteenth grid with a grid-step minimum', () => {
    const project = fractionalTimingProject({ enabled: true, grid: '1/16' })

    expect(projectedTiming(project)).toEqual([
      { start: 0.25, duration: 0.25, fret: 0, string: 6 },
      { start: 0.5, duration: 0.5, fret: 0, string: 5 },
      { start: 1, duration: 0.25, fret: 0, string: 4 },
    ])
    expectFractionalTimingUnchanged(project)
  })

  it('projects onto the enabled eighth grid without modifying stored notes', () => {
    const project = fractionalTimingProject({ enabled: true, grid: '1/8' })

    expect(projectedTiming(project)).toEqual([
      { start: 0, duration: 0.5, fret: 0, string: 6 },
      { start: 0.5, duration: 0.5, fret: 0, string: 5 },
      { start: 1, duration: 0.5, fret: 0, string: 4 },
    ])
    expectFractionalTimingUnchanged(project)
  })

  it('falls back to sixteenth projection when quantization is disabled', () => {
    const project = fractionalTimingProject({ enabled: false, grid: '1/8' })

    expect(projectedTiming(project)).toEqual([
      { start: 0.25, duration: 0.25, fret: 0, string: 6 },
      { start: 0.5, duration: 0.5, fret: 0, string: 5 },
      { start: 1, duration: 0.25, fret: 0, string: 4 },
    ])
    expectFractionalTimingUnchanged(project)
    expect(roundBeatToAlphaTexGrid(0.65, project.quantization)).toBe(0.75)
    expect(
      roundBeatToAlphaTexGrid(0.65, { enabled: true, grid: '1/8' }),
    ).toBe(0.5)
  })

  it('emits true tuplet timing for triplet grids', () => {
    for (const [grid, value, playback, noteBeats] of [
      ['1/8T', 8, 320, 1 / 3],
      ['1/16T', 16, 160, 1 / 6],
    ] as const) {
      const project = makeProject({
        quantization: { enabled: true, grid },
        notes: [0, 1, 2].map((index) =>
          makeNote({
            id: `triplet-${index}`,
            pitch: 64 + index,
            startBeat: index * noteBeats,
            durationBeats: noteBeats,
            position: makePosition(1, index),
          }),
        ),
      })

      const result = projectToAlphaTex(project)
      const score = loadScore(result.tex)
      const beats = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats.filter(
        (beat) => !beat.isRest,
      )
      expect(result.tex).toContain(`.${value}{tu 3 2}`)
      expect(beats).toHaveLength(3)
      expect(beats.map((beat) => beat.playbackDuration)).toEqual([
        playback,
        playback,
        playback,
      ])
      expect(beats.map((beat) => beat.absolutePlaybackStart)).toEqual([
        0,
        playback,
        playback * 2,
      ])
      expect(beats.map((beat) => beat.duration)).toEqual([value, value, value])
      expect(beats.map((beat) => beat.tupletNumerator)).toEqual([3, 3, 3])
      expect(beats.map((beat) => beat.tupletDenominator)).toEqual([2, 2, 2])
      expect(beats.every((beat) => beat.tupletGroup?.isFull === true)).toBe(true)
      expect(project.notes.map((note) => [note.startBeat, note.durationBeats])).toEqual(
        [0, 1, 2].map((index) => [index * noteBeats, noteBeats]),
      )
    }
  })

  it('splits and ties triplet notes at projected note boundaries', () => {
    const project = makeProject({
      quantization: { enabled: true, grid: '1/8T' },
      notes: [
        makeNote({
          id: 'long',
          pitch: 64,
          startBeat: 0,
          durationBeats: 2 / 3,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'second',
          pitch: 67,
          startBeat: 1 / 3,
          durationBeats: 1 / 3,
          position: makePosition(2, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const beats = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats.filter(
      (beat) => !beat.isRest,
    )
    expect(result.tex).toContain('0.1.8{tu 3 2}')
    expect(result.tex).toContain('(0.1{t} 0.2).8{tu 3 2}')
    expect(beats).toHaveLength(2)
    expect(beats[0]!.notes).toMatchObject([
      { string: 6, fret: 0, isTieOrigin: true, isTieDestination: false },
    ])
    expect(beats[1]!.notes).toMatchObject([
      { string: 6, fret: 0, isTieOrigin: false, isTieDestination: true },
      { string: 5, fret: 0, isTieOrigin: false, isTieDestination: false },
    ])
  })

  it('rounds and maps targets against triplet projection grids', () => {
    expect(
      roundBeatToAlphaTexGrid(0.3, { enabled: true, grid: '1/8T' }),
    ).toBeCloseTo(1 / 3)
    expect(
      roundBeatToAlphaTexGrid(0.2, { enabled: true, grid: '1/16T' }),
    ).toBeCloseTo(1 / 6)
    const project = makeProject({
      quantization: { enabled: true, grid: '1/8T' },
      notes: [
        makeNote({
          id: 'triplet',
          pitch: 64,
          startBeat: 1.38,
          durationBeats: 0.06,
          position: makePosition(1, 0),
        }),
      ],
    })
    expect(
      findNoteForAlphaTabNote(project, {
        string: 6,
        fret: 0,
        beat: 4 / 3,
        isTieDestination: false,
      })?.id,
    ).toBe('triplet')
  })

  it('ties held notes across barlines and fills remaining measures', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'across-bar',
          pitch: 64,
          startBeat: 3.5,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const bars = beatsByBar(score)

    expect(result.measureCount).toBe(2)
    expect(bars).toHaveLength(2)
    expect(result.tex).toContain('r.2{d} r.8 0.1.8 | 0.1{t}.8 r.2{d} r.8')
    expect(bars[0]![bars[0]!.length - 1]!.notes).toMatchObject([
      { isTieOrigin: true, isTieDestination: false, string: 6, fret: 0 },
    ])
    expect(bars[1]![0]!.notes).toMatchObject([
      { isTieOrigin: false, isTieDestination: true, string: 6, fret: 0 },
    ])
    expect(
      bars.flat().reduce((total, beat) => total + beat.playbackDuration, 0),
    ).toBe(2 * 4 * 960)
  })

  it('fills full bars for compound and odd meters', () => {
    const sixEight = makeProject({
      timeSignature: { numerator: 6, denominator: 8 },
      notes: [
        makeNote({
          id: 'six-eight',
          pitch: 64,
          startBeat: 0,
          durationBeats: 0.5,
          position: makePosition(1, 0),
        }),
      ],
    })
    const sixScore = loadScore(projectToAlphaTex(sixEight).tex)
    expect(sixScore.masterBars[0]!.timeSignatureNumerator).toBe(6)
    expect(sixScore.masterBars[0]!.timeSignatureDenominator).toBe(8)
    expect(
      beatsByBar(sixScore)[0]!.reduce(
        (total, beat) => total + beat.playbackDuration,
        0,
      ),
    ).toBe(3 * 960)

    const sevenEight = makeProject({
      timeSignature: { numerator: 7, denominator: 8 },
      notes: [
        makeNote({
          id: 'seven-eight',
          pitch: 64,
          startBeat: 0,
          durationBeats: 3.5,
          position: makePosition(1, 0),
        }),
      ],
    })
    const sevenResult = projectToAlphaTex(sevenEight)
    const sevenScore = loadScore(sevenResult.tex)
    expect(sevenResult.tex).toContain('\\ts (7 8)')
    expect(sevenResult.tex).toContain('0.1.2{d} 0.1{t}.8')
    expect(beatsByBar(sevenScore)[0]![1]!.notes).toMatchObject([
      { isTieDestination: true, string: 6, fret: 0 },
    ])
    expect(
      beatsByBar(sevenScore)[0]!.reduce(
        (total, beat) => total + beat.playbackDuration,
        0,
      ),
    ).toBe(3.5 * 960)
  })

  it('omits unpositioned notes from tablature and reports them', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'placed',
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'unplaced',
          pitch: 59,
          startBeat: 10,
          durationBeats: 1,
          position: null,
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const allNotes = beatsByBar(score)
      .flat()
      .flatMap((beat) => beat.notes)

    expect(result.omittedNotes.map((note) => note.id)).toEqual(['unplaced'])
    expect(result.measureCount).toBe(3)
    expect(score.tracks[0]!.staves[0]!.bars).toHaveLength(3)
    expect(allNotes).toHaveLength(1)
    expect(allNotes[0]).toMatchObject({ fret: 0, string: 6, realValue: 64 })
  })

  it('renders one full rest bar when no notes can be placed', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'unplaced-only',
          pitch: 59,
          startBeat: 0,
          durationBeats: 1,
          position: null,
        }),
      ],
    })

    const result = projectToAlphaTex(project)
    const score = loadScore(result.tex)
    const beats = beatsByBar(score)[0]!

    expect(result.omittedNotes).toHaveLength(1)
    expect(result.measureCount).toBe(1)
    expect(beats).toHaveLength(1)
    expect(beats[0]).toMatchObject({ isRest: true, playbackDuration: 3840 })
    expect(result.tex.split('\n').at(-1)).toBe('r.1')
  })

  it('maps alphaTab note targets back to the matching Project note', () => {
    const project = makeProject({
      notes: [
        makeNote({
          id: 'held',
          pitch: 64,
          startBeat: 0,
          durationBeats: 2,
          position: makePosition(1, 0),
        }),
        makeNote({
          id: 'second-string',
          pitch: 60,
          startBeat: 0.5,
          durationBeats: 0.5,
          position: makePosition(2, 1),
        }),
      ],
    })

    expect(
      findNoteForAlphaTabNote(project, {
        string: 6,
        fret: 0,
        beat: 0.5,
        isTieDestination: true,
      })?.id,
    ).toBe('held')
    expect(
      findNoteForAlphaTabNote(project, {
        string: 5,
        fret: 1,
        beat: 0.5,
        isTieDestination: false,
      })?.id,
    ).toBe('second-string')
    expect(
      findNoteForAlphaTabNote(project, {
        string: 5,
        fret: 2,
        beat: 0.5,
        isTieDestination: false,
      }),
    ).toBeNull()
  })

  it('maps alphaTab targets using the active projection grid', () => {
    const note = makeNote({
      id: 'fractional',
      pitch: 64,
      startBeat: 0.65,
      durationBeats: 0.3,
      position: makePosition(1, 0),
    })
    const eighthProject = makeProject({
      quantization: { enabled: true, grid: '1/8' },
      notes: [note],
    })
    const disabledProject = makeProject({
      quantization: { enabled: false, grid: '1/8' },
      notes: [note],
    })
    const target = { string: 6, fret: 0, beat: 0.5, isTieDestination: false }

    expect(findNoteForAlphaTabNote(eighthProject, target)?.id).toBe('fractional')
    expect(findNoteForAlphaTabNote(disabledProject, target)).toBeNull()
    expect(
      findNoteForAlphaTabNote(disabledProject, { ...target, beat: 0.75 })?.id,
    ).toBe('fractional')
  })
})
