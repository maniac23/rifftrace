import { Layers, OctagonX, TriangleAlert } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { Flag, Note, Position } from '~/lib/schemas'

export const FLAG_ORDER = [
  'low-confidence',
  'out-of-range',
  'string-overlap',
] as const satisfies readonly Flag[]

export const FLAG_LABELS = {
  'low-confidence': 'Low confidence',
  'out-of-range': 'Out of range',
  'string-overlap': 'String overlap',
} as const satisfies Record<Flag, string>

export const FLAG_CLASSES = {
  'low-confidence':
    'border-dashed border-flag-low-base bg-flag-low-subtle text-flag-low-text',
  'out-of-range': 'border-solid border-flag-out-base bg-flag-out-subtle text-flag-out-text',
  'string-overlap':
    'border-dotted border-flag-overlap-base bg-flag-overlap-subtle text-flag-overlap-text',
} as const satisfies Record<Flag, string>

export const FLAG_ICONS = {
  'low-confidence': TriangleAlert,
  'out-of-range': OctagonX,
  'string-overlap': Layers,
} as const satisfies Record<Flag, Component>

export function formatConfidence(confidence: number | null): string {
  if (confidence === null) return '—'
  return `${Math.round(confidence * 100)}%`
}

export function formatBeat(value: number): string {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0)
  if (Number.isInteger(safe)) return String(safe)
  return safe.toFixed(2).replace(/\.?0+$/, '')
}

export function formatPosition(position: Position | null): string {
  if (position === null) return 'Unpositioned'
  const lockedSuffix = position.locked ? ' · Locked' : ''
  return `String ${position.string} · Fret ${position.fret}${lockedSuffix}`
}

export function formatCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function formatNoteCountLabel(count: number): string {
  return formatCountLabel(count, 'note', 'notes')
}

export function formatMeasureCountLabel(count: number): string {
  return formatCountLabel(count, 'measure', 'measures')
}

export function noteOriginLabel(note: Note): string {
  if (note.source === 'user') return 'Added by you'
  if (note.editedByUser) return 'Edited by you'
  return 'Detected'
}

export function noteReviewLabel(note: Note): string {
  return note.reviewStatus === 'confirmed' ? 'Confirmed' : 'Unreviewed'
}

export function countOutOfRangeNotes(notes: Note[]): number {
  return notes.filter((note) => note.flags.includes('out-of-range')).length
}

export function getFlagCounts(notes: Note[]): Record<Flag, number> {
  const counts: Record<Flag, number> = {
    'low-confidence': 0,
    'out-of-range': 0,
    'string-overlap': 0,
  }
  for (const note of notes) {
    for (const flag of note.flags) counts[flag] += 1
  }
  return counts
}

const PITCH_CLASS_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const

export function formatPitchName(pitch: number): string {
  const rounded = Math.round(pitch)
  const pitchClass = ((rounded % 12) + 12) % 12
  const octave = Math.floor(rounded / 12) - 1
  return `${PITCH_CLASS_NAMES[pitchClass]}${octave}`
}

export function formatOverlapPartnerLabel(note: Note): string {
  return `${formatPitchName(note.pitch)} · beat ${formatBeat(note.startBeat)}`
}

export function findOverlapPartners(note: Note, notes: Note[]): Note[] {
  const position = note.position
  if (position === null) return []
  const noteEnd = note.startBeat + note.durationBeats
  return notes
    .filter((candidate) => {
      if (candidate.id === note.id || candidate.position === null) return false
      if (candidate.position.string !== position.string) return false
      return (
        candidate.startBeat < noteEnd &&
        note.startBeat < candidate.startBeat + candidate.durationBeats
      )
    })
    .sort(
      (left, right) =>
        left.startBeat - right.startBeat ||
        right.pitch - left.pitch ||
        left.id.localeCompare(right.id),
    )
}

export function flagRationale(
  flag: Flag,
  note: Note,
  lowConfidenceThreshold: number,
): string {
  switch (flag) {
    case 'low-confidence':
      return `Detected with ${formatConfidence(note.confidence)} confidence, below the ${formatConfidence(lowConfidenceThreshold)} review threshold.`
    case 'out-of-range':
      return 'No string and fret in the current tuning can play this pitch, so it has no position.'
    case 'string-overlap': {
      const location =
        note.position === null ? '' : ` on String ${note.position.string}`
      return `Overlaps another note${location} at the same time.`
    }
  }
}
