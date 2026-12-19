import { describe, expect, it } from 'vitest'
import {
  FLAG_CLASSES,
  FLAG_ICONS,
  FLAG_LABELS,
  FLAG_ORDER,
  confidencePercent,
  countFlaggedNotes,
  countOutOfRangeNotes,
  findOverlapPartners,
  flagRationale,
  formatBeat,
  formatBendSemitones,
  formatConfidence,
  formatCountLabel,
  formatMeasureCountLabel,
  formatNoteCountLabel,
  formatOverlapPartnerLabel,
  formatPosition,
  getFlagCounts,
  hasActiveFlags,
  isDetectedBelowThreshold,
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
    bend: null,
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
    expect(FLAG_ORDER).toEqual(['low-confidence', 'out-of-range', 'string-overlap'])
    expect(FLAG_CLASSES['low-confidence']).toContain('flag-low')
    expect(FLAG_CLASSES['low-confidence']).toContain('border-dashed')
    expect(FLAG_CLASSES['out-of-range']).toContain('flag-out')
    expect(FLAG_CLASSES['out-of-range']).toContain('border-solid')
    expect(FLAG_CLASSES['string-overlap']).toContain('flag-overlap')
    expect(FLAG_CLASSES['string-overlap']).toContain('border-dotted')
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
    expect(confidencePercent(null)).toBeNull()
    expect(confidencePercent(0.876)).toBe(88)
    expect(confidencePercent(1.5)).toBe(100)
    expect(confidencePercent(-0.5)).toBe(0)

    expect(formatBeat(0)).toBe('0')
    expect(formatBeat(0.25)).toBe('0.25')
    expect(formatBeat(1.5)).toBe('1.5')
    expect(formatBeat(2)).toBe('2')

    expect(formatPosition({ string: 1, fret: 0, locked: false })).toBe('String 1 · Fret 0')
    expect(formatPosition({ string: 6, fret: 12, locked: true })).toBe(
      'String 6 · Fret 12 · Locked',
    )
    expect(formatPosition(null)).toBe('Unpositioned')

    expect(formatBendSemitones(0)).toBe('0 st')
    expect(formatBendSemitones(1)).toBe('+1 st')
    expect(formatBendSemitones(-0.5)).toBe('-0.5 st')
    expect(formatBendSemitones(0.666666)).toBe('+0.67 st')

    expect(noteOriginLabel(makeNote())).toBe('Detected')
    expect(noteOriginLabel(makeNote({ source: 'user', confidence: null }))).toBe('Added by you')
    expect(
      noteOriginLabel(
        makeNote({ source: 'user', confidence: null, editedByUser: true }),
      ),
    ).toBe('Added by you')
    expect(noteOriginLabel(makeNote({ editedByUser: true }))).toBe('Edited by you')
    expect(noteReviewLabel(makeNote())).toBe('Unreviewed')
    expect(noteReviewLabel(makeNote({ reviewStatus: 'confirmed' }))).toBe('Confirmed')

    expect(isDetectedBelowThreshold(makeNote({ confidence: 0.2 }), 0.5)).toBe(true)
    expect(isDetectedBelowThreshold(makeNote({ confidence: 0.5 }), 0.5)).toBe(false)
    expect(isDetectedBelowThreshold(makeNote(), 0.5)).toBe(false)
    expect(
      isDetectedBelowThreshold(makeNote({ source: 'user', confidence: null }), 0.5),
    ).toBe(false)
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
    expect(countFlaggedNotes(notes)).toBe(2)
    expect(hasActiveFlags(notes[0]!)).toBe(true)
    expect(hasActiveFlags(notes[2]!)).toBe(false)
    expect(notes).toHaveLength(3)
  })

  it('summarizes each flag type with its own count', () => {
    const notes = [
      makeNote({
        id: 'low',
        confidence: 0.2,
        flags: ['low-confidence', 'out-of-range'],
      }),
      makeNote({ id: 'overlap', flags: ['string-overlap'] }),
      makeNote({ id: 'clean' }),
    ]

    expect(getFlagCounts(notes)).toEqual({
      'low-confidence': 1,
      'out-of-range': 1,
      'string-overlap': 1,
    })
    expect(getFlagCounts([makeNote()])).toEqual({
      'low-confidence': 0,
      'out-of-range': 0,
      'string-overlap': 0,
    })
  })

  it('finds time-overlapping partners on the same string for string-overlap', () => {
    const target = makeNote({
      id: 'target',
      pitch: 40,
      startBeat: 2,
      durationBeats: 1,
      position: { string: 6, fret: 0, locked: true },
      flags: ['string-overlap'],
    })
    const partner = makeNote({
      id: 'partner',
      pitch: 41,
      startBeat: 2,
      durationBeats: 1,
      position: { string: 6, fret: 1, locked: true },
    })
    const otherString = makeNote({
      id: 'other-string',
      startBeat: 2,
      position: { string: 1, fret: 0, locked: false },
    })
    const touching = makeNote({
      id: 'touching',
      startBeat: 3,
      position: { string: 6, fret: 0, locked: false },
    })
    const unpositioned = makeNote({ id: 'unpositioned', startBeat: 2, position: null })

    const partners = findOverlapPartners(target, [
      target,
      partner,
      otherString,
      touching,
      unpositioned,
    ])

    expect(partners.map((note) => note.id)).toEqual(['partner'])
    expect(formatOverlapPartnerLabel(partner)).toBe('F2 · beat 2')
  })

  it('explains each flag rationale with the note values and threshold', () => {
    const low = makeNote({
      confidence: 0.2,
      flags: ['low-confidence'],
    })
    const out = makeNote({ position: null, flags: ['out-of-range'] })
    const overlap = makeNote({
      position: { string: 2, fret: 5, locked: true },
      flags: ['string-overlap'],
    })

    expect(flagRationale('low-confidence', low, 0.5)).toBe(
      'Detected with 20% confidence, below the 50% review threshold.',
    )
    expect(
      flagRationale('low-confidence', makeNote({ confidence: 0.496 }), 0.5),
    ).toBe('Detected confidence is just below the 50% review threshold.')
    expect(flagRationale('out-of-range', out, 0.5)).toBe(
      'No string and fret in the current tuning can play this pitch, so it has no position.',
    )
    expect(flagRationale('string-overlap', overlap, 0.5)).toBe(
      'Overlaps another note on String 2 at the same time.',
    )
  })
})
