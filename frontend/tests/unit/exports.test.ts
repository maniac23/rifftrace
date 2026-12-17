import { describe, expect, it } from 'vitest'
import * as alphaTab from '@coderline/alphatab'
import { exportGuitarPro7 } from '../../app/lib/client-exports'
import { EXPORT_GROUPS, exportFilename } from '../../app/lib/exports'
import {
  printScoreResources,
  registerScorePrinter,
  requestScorePrint,
  SCORE_PRINT_NOT_READY_MESSAGE,
  type ScorePrintCallbacks,
} from '../../app/lib/score-print'
import {
  DADGAD_TUNING,
  makeNote,
  makePosition,
  makeProject,
} from '../fixtures/projects'

describe('client export filenames', () => {
  it('derives a safe Guitar Pro filename from the Project title', () => {
    expect(exportFilename('Café Riff', 'gp7')).toBe('Cafe Riff.gp')
    expect(exportFilename('  A/B:C*D?  ', 'gp7')).toBe('A B C D.gp')
    expect(exportFilename('CON', 'gp7')).toBe('_CON.gp')
    expect(exportFilename('...', 'gp7')).toBe('project.gp')
  })

  it('truncates long titles without leaving trailing punctuation', () => {
    expect(exportFilename('a'.repeat(85), 'gp7')).toBe(`${'a'.repeat(80)}.gp`)
    expect(exportFilename(`${'b'.repeat(79)} ...more`, 'gp7')).toBe(
      `${'b'.repeat(79)}.gp`,
    )
  })
})

describe('client export options', () => {
  it('groups Print / Save as PDF and Guitar Pro 7 with the omission warning', () => {
    const scoreGroup = EXPORT_GROUPS.find((group) => group.id === 'score')
    expect(scoreGroup?.hasNotationOmissionWarning).toBe(true)
    expect(scoreGroup?.options.map((option) => option.format)).toEqual([
      'musicxml',
      'ascii',
      'pdf',
      'gp7',
    ])
    expect(scoreGroup?.options.find((option) => option.format === 'pdf')).toMatchObject({
      label: 'Print / Save as PDF',
      extension: '.pdf',
    })
    expect(scoreGroup?.options.find((option) => option.format === 'gp7')).toMatchObject({
      label: 'Guitar Pro 7',
      extension: '.gp',
    })
  })
})

describe('print score resources', () => {
  it('reads dark print ink from semantic print score tokens', () => {
    const tokenValues: Record<string, string> = {
      '--rt-score-print-line': '#6f675b',
      '--rt-score-print-ink-muted': '#4a453c',
      '--rt-score-print-ink': '#1b1916',
    }
    expect(printScoreResources((token) => tokenValues[token] ?? '')).toEqual({
      staffLineColor: '#6f675b',
      barSeparatorColor: '#6f675b',
      barNumberColor: '#4a453c',
      mainGlyphColor: '#1b1916',
      secondaryGlyphColor: '#4a453c',
      scoreInfoColor: '#1b1916',
    })
    expect(printScoreResources(() => '')).toEqual({})
  })
})

describe('score print handoff', () => {
  it('reports not-ready and wrong-project print requests without calling a stale printer', () => {
    expect(() => requestScorePrint('missing-project')).toThrowError(
      SCORE_PRINT_NOT_READY_MESSAGE,
    )
    let calls = 0
    const unregister = registerScorePrinter('project-a', () => {
      calls += 1
    })
    try {
      expect(() => requestScorePrint('project-b')).toThrowError(
        SCORE_PRINT_NOT_READY_MESSAGE,
      )
      expect(calls).toBe(0)
    } finally {
      unregister()
    }
    expect(() => requestScorePrint('project-a')).toThrowError(
      SCORE_PRINT_NOT_READY_MESSAGE,
    )
  })

  it('routes a print request to the active project printer with callbacks', () => {
    let receivedCallbacks: ScorePrintCallbacks | undefined
    const unregister = registerScorePrinter('project-a', (callbacks) => {
      receivedCallbacks = callbacks
    })
    try {
      const callbacks: ScorePrintCallbacks = {
        onPreviewReady: () => undefined,
        onPrintFailed: () => undefined,
      }
      requestScorePrint('project-a', callbacks)
      expect(receivedCallbacks).toBe(callbacks)
    } finally {
      unregister()
    }
  })
})

describe('Guitar Pro 7 export', () => {
  it('round-trips the single-voice projected score and omits unpositioned notes', async () => {
    const project = makeProject({
      title: 'Café Riff',
      tempo: { bpm: 132, source: 'manual', confidence: null },
      timeSignature: { numerator: 3, denominator: 4 },
      tuning: DADGAD_TUNING,
      notes: [
        makeNote({
          id: 'measure-head',
          pitch: 57,
          startBeat: 0,
          durationBeats: 1,
          position: makePosition(2, 0, true),
        }),
        makeNote({
          id: 'tied-high-d',
          pitch: 62,
          startBeat: 2,
          durationBeats: 2,
          position: makePosition(1, 0, true),
        }),
        makeNote({
          id: 'tied-bass-d',
          pitch: 38,
          startBeat: 2,
          durationBeats: 2,
          position: makePosition(6, 0, true),
        }),
        makeNote({
          id: 'out-of-range',
          pitch: 0,
          startBeat: 0,
          durationBeats: 1,
          position: null,
        }),
      ],
    })

    const result = await exportGuitarPro7(project)

    expect(result.filename).toBe('Cafe Riff.gp')
    expect(Array.from(result.bytes.subarray(0, 2))).toEqual([0x50, 0x4b])

    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(result.bytes)
    const staff = score.tracks[0]!.staves[0]!
    expect(score.title).toBe('Café Riff')
    expect(score.tempo).toBe(132)
    expect(score.masterBars).toHaveLength(2)
    expect(
      score.masterBars.map((bar) => [
        bar.timeSignatureNumerator,
        bar.timeSignatureDenominator,
      ]),
    ).toEqual([
      [3, 4],
      [3, 4],
    ])
    expect(staff.tuning).toEqual([62, 57, 55, 50, 45, 38])
    expect(staff.bars).toHaveLength(2)
    expect(staff.bars.every((bar) => bar.voices.length === 1)).toBe(true)

    const beats = staff.bars.map((bar) =>
      bar.voices[0]!.beats.map((beat) => ({
        isRest: beat.isRest,
        playbackDuration: beat.playbackDuration,
        notes: beat.notes.map((note) => ({
          string: note.string,
          fret: note.fret,
          realValue: note.realValue,
          isTieOrigin: note.isTieOrigin,
          isTieDestination: note.isTieDestination,
        })),
      })),
    )

    expect(beats[0]).toEqual([
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 5,
            fret: 0,
            realValue: 57,
            isTieOrigin: false,
            isTieDestination: false,
          },
        ],
      },
      { isRest: true, playbackDuration: 960, notes: [] },
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 6,
            fret: 0,
            realValue: 62,
            isTieOrigin: true,
            isTieDestination: false,
          },
          {
            string: 1,
            fret: 0,
            realValue: 38,
            isTieOrigin: true,
            isTieDestination: false,
          },
        ],
      },
    ])
    expect(beats[1]).toEqual([
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 6,
            fret: 0,
            realValue: 62,
            isTieOrigin: false,
            isTieDestination: true,
          },
          {
            string: 1,
            fret: 0,
            realValue: 38,
            isTieOrigin: false,
            isTieDestination: true,
          },
        ],
      },
      { isRest: true, playbackDuration: 1920, notes: [] },
    ])
  })
})
