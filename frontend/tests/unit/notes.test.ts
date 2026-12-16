import { describe, expect, it } from 'vitest'
import {
  FLAG_CLASSES,
  FLAG_ICONS,
  FLAG_LABELS,
  countOutOfRangeNotes,
  formatBeat,
  formatConfidence,
  formatCountLabel,
  formatMeasureCountLabel,
  formatNoteCountLabel,
  formatPosition,
  noteOriginLabel,
  noteReviewLabel,
} from '../../app/lib/notes'
import type { Flag, Note } from '../../app/lib/schemas'

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note_1',
    pitch: 64,
    startBeat: 0,
    durationBeats: 1,
    velocity: 100,
    confidence: 0.8,
    source: 'detected',
    reviewStatus: 'unreviewed',
    editedByUser: false,
    position: { string: 1, fret: 0, locked: false },
    flags: [],
    ...overrides,
  }
}

describe('note presentation helpers', () => {
  it('defines icon-label-color metadata for every canonical flag', () => {
    const flags: Flag[] = ['low-confidence', 'out-of-range', 'string-overlap']
    const labels = flags.map((flag) => FLAG_LABELS[flag])
    const classes = flags.map((flag) => FLAG_CLASSES[flag])
    const icons = flags.map((flag) => FLAG_ICONS[flag])

    expect(new Set(labels).size).toBe(3)
    expect(new Set(classes).size).toBe(3)
    expect(new Set(icons).size).toBe(3)
    expect(FLAG_CLASSES['low-confidence']).toContain('flag-low')
    expect(FLAG_CLASSES['out-of-range']).toContain('flag-out')
    expect(FLAG_CLASSES['string-overlap']).toContain('flag-overlap')
    for (const value of classes) {
      expect(value).toContain('border-flag-')
      expect(value).toContain('bg-flag-')
      expect(value).toContain('text-flag-')
    }
  })

  it('formats confidence, beats, position, origin, and review state for the Note List', () => {
    expect(formatConfidence(null)).toBe('—')
    expect(formatConfidence(0)).toBe('0%')
    expect(formatConfidence(0.876)).toBe('88%')
    expect(formatConfidence(1)).toBe('100%')

    expect(formatBeat(0)).toBe('0')
    expect(formatBeat(0.25)).toBe('0.25')
    expect(formatBeat(1.5)).toBe('1.5')
    expect(formatBeat(2)).toBe('2')

    expect(formatPosition({ string: 1, fret: 0, locked: false })).toBe('String 1 · Fret 0')
    expect(formatPosition({ string: 6, fret: 12, locked: true })).toBe(
      'String 6 · Fret 12 · Locked',
    )
    expect(formatPosition(null)).toBe('Unpositioned')

    expect(noteOriginLabel(makeNote())).toBe('Detected')
    expect(noteOriginLabel(makeNote({ source: 'user', confidence: null }))).toBe('Added by you')
    expect(noteOriginLabel(makeNote({ editedByUser: true }))).toBe('Edited by you')
    expect(noteReviewLabel(makeNote())).toBe('Unreviewed')
    expect(noteReviewLabel(makeNote({ reviewStatus: 'confirmed' }))).toBe('Confirmed')
  })

  it('formats singular and plural counts consistently', () => {
    expect(formatCountLabel(0, 'note', 'notes')).toBe('0 notes')
    expect(formatCountLabel(1, 'note', 'notes')).toBe('1 note')
    expect(formatCountLabel(2, 'note', 'notes')).toBe('2 notes')
    expect(formatNoteCountLabel(1)).toBe('1 note')
    expect(formatMeasureCountLabel(3)).toBe('3 measures')
  })

  it('counts out-of-range flags without dropping any note', () => {
    const notes = [
      makeNote({
        id: 'flagged',
        confidence: 0.2,
        position: null,
        flags: ['low-confidence', 'out-of-range'],
      }),
      makeNote({
        id: 'overlap',
        position: { string: 2, fret: 5, locked: false },
        flags: ['string-overlap'],
      }),
      makeNote({ id: 'clean' }),
    ]

    expect(countOutOfRangeNotes(notes)).toBe(1)
    expect(notes).toHaveLength(3)
  })
})
