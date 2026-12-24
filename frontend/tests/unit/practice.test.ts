import { describe, expect, it } from 'vitest'
import {
  PRACTICE_MAX_AUDIO_BYTES,
  formatMeasureCount,
  formatPracticeNotePosition,
  formatRational,
  formatRationalNumber,
  formatTuningDisplay,
  matchesPracticeProjectSearch,
  validateMidiFile,
  validatePracticeAudioUpload,
} from '~/lib/practice'
import type { PracticePreviewNote, PracticeProjectSummary } from '~/lib/practice-schemas'

function makeFile(name: string, size: number, type = 'audio/wav'): File {
  const content = size > 0 ? new Uint8Array(size) : new Uint8Array(0)
  return new File([content], name, { type })
}

const summary: PracticeProjectSummary = {
  id: 'proj_1',
  name: 'Practice Piece',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  audioDurationSec: 2,
  audioOriginalFilename: 'riff.wav',
  tabFormat: 'midi',
  tabTitle: 'Riff',
  measureCount: 1,
  noteCount: 2,
  tuningName: 'Standard E',
}

const mappedNote: PracticePreviewNote = {
  id: 'note-1',
  trackId: 'midi-track-1',
  pitch: 64,
  startBeat: { numerator: 0, denominator: 1 },
  durationBeats: { numerator: 1, denominator: 1 },
  velocity: 90,
  position: { string: 1, fret: 0 },
  soundingPitch: 64,
  derived: true,
  locked: false,
  unmapped: false,
  excluded: false,
}

describe('practice helpers', () => {
  it('validates audio extension, emptiness, and size', () => {
    expect(validatePracticeAudioUpload(makeFile('riff.wav', 10))).toBeNull()
    expect(validatePracticeAudioUpload(makeFile('riff.txt', 10))?.code).toBe('INVALID_AUDIO')
    expect(validatePracticeAudioUpload(makeFile('riff.wav', 0))?.code).toBe('INVALID_AUDIO')
    expect(
      validatePracticeAudioUpload(makeFile('riff.wav', PRACTICE_MAX_AUDIO_BYTES + 1))?.code,
    ).toBe('AUDIO_TOO_LARGE')
  })

  it('validates MIDI extensions and emptiness', () => {
    expect(validateMidiFile(makeFile('riff.mid', 4, 'audio/midi'))).toBeNull()
    expect(validateMidiFile(makeFile('riff.midi', 4, 'audio/midi'))).toBeNull()
    expect(validateMidiFile(makeFile('riff.gp5', 4))).toContain('.mid')
    expect(validateMidiFile(makeFile('riff.mid', 0))).toContain('empty')
  })

  it('formats rationals, measures, and note positions', () => {
    expect(formatRational({ numerator: 3, denominator: 2 })).toBe('3/2')
    expect(formatRational({ numerator: 4, denominator: 1 })).toBe('4')
    expect(formatRationalNumber({ numerator: 120, denominator: 1 })).toBe('120')
    expect(formatRationalNumber({ numerator: 100, denominator: 3 })).toBe('33.33')
    expect(formatMeasureCount(1)).toBe('1 measure')
    expect(formatMeasureCount(3)).toBe('3 measures')
    expect(formatPracticeNotePosition(mappedNote)).toBe('String 1 · Fret 0')
    expect(formatPracticeNotePosition({ ...mappedNote, position: null })).toBe('Outside tuning')
  })

  it('formats readable tuning names while preserving the full stored string', () => {
    expect(formatTuningDisplay('Guitar Standard Tuning (E2 A2 D3 G3 B3 E4)')).toEqual({
      name: 'Standard E',
      detail: '(E A D G B E)',
      fullName: 'Guitar Standard Tuning (E2 A2 D3 G3 B3 E4)',
    })
    expect(formatTuningDisplay('Guitar Drop D Tuning (D2 A2 D3 G3 B3 E4)')).toEqual({
      name: 'Drop D',
      detail: '(D A D G B E)',
      fullName: 'Guitar Drop D Tuning (D2 A2 D3 G3 B3 E4)',
    })
    expect(formatTuningDisplay('Drop D')).toEqual({
      name: 'Drop D',
      detail: '(D A D G B E)',
      fullName: 'Drop D',
    })
    expect(formatTuningDisplay('Guitar DADGAD Tuning (D2 A2 D3 G3 A3 D4)')).toEqual({
      name: 'DADGAD',
      detail: '(D A D G A D)',
      fullName: 'Guitar DADGAD Tuning (D2 A2 D3 G3 A3 D4)',
    })
    expect(formatTuningDisplay('Guitar Open Dsus4 Tuning (D2 A2 D3 G3 A3 D4)')).toEqual({
      name: 'DADGAD',
      detail: '(D A D G A D)',
      fullName: 'Guitar Open Dsus4 Tuning (D2 A2 D3 G3 A3 D4)',
    })
    expect(formatTuningDisplay('Open C (C2 G2 C3 G3 C4 E4)')).toEqual({
      name: 'Open C',
      detail: '(C G C G C E)',
      fullName: 'Open C (C2 G2 C3 G3 C4 E4)',
    })
    expect(formatTuningDisplay('')).toEqual({
      name: 'Custom tuning',
      detail: '',
      fullName: 'Custom tuning',
    })
  })

  it('searches practice project summaries', () => {
    expect(matchesPracticeProjectSearch(summary, '')).toBe(true)
    expect(matchesPracticeProjectSearch(summary, 'riff')).toBe(true)
    expect(matchesPracticeProjectSearch(summary, 'standard')).toBe(true)
    expect(matchesPracticeProjectSearch(summary, 'metal')).toBe(false)
  })
})
