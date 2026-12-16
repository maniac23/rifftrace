import { Layers, OctagonX, TriangleAlert } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { Flag, Note, Position } from '~/lib/schemas'

export const FLAG_LABELS = {
  'low-confidence': 'Low confidence',
  'out-of-range': 'Out of range',
  'string-overlap': 'String overlap',
} as const satisfies Record<Flag, string>

export const FLAG_CLASSES = {
  'low-confidence': 'border-flag-low-base bg-flag-low-subtle text-flag-low-text',
  'out-of-range': 'border-flag-out-base bg-flag-out-subtle text-flag-out-text',
  'string-overlap': 'border-flag-overlap-base bg-flag-overlap-subtle text-flag-overlap-text',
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
  if (note.editedByUser) return 'Edited by you'
  return note.source === 'user' ? 'Added by you' : 'Detected'
}

export function noteReviewLabel(note: Note): string {
  return note.reviewStatus === 'confirmed' ? 'Confirmed' : 'Unreviewed'
}

export function countOutOfRangeNotes(notes: Note[]): number {
  return notes.filter((note) => note.flags.includes('out-of-range')).length
}
