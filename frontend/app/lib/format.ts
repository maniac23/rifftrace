import type { ProjectSummary, Tuning } from '~/lib/schemas'

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export function midiToNoteName(pitch: number): string {
  const value = Math.round(pitch)
  const name = SHARP_NAMES[((value % 12) + 12) % 12] ?? 'C'
  return `${name}${Math.floor(value / 12) - 1}`
}

export function tuningSequence(tuning: Tuning): string {
  return [...tuning.strings]
    .sort((a, b) => b.string - a.string)
    .map((entry) => SHARP_NAMES[((Math.round(entry.openPitch) % 12) + 12) % 12] ?? 'C')
    .join(' ')
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  if (Number.isInteger(safe)) return `${safe} s`
  return `${safe.toFixed(2).replace(/\.?0+$/, '')} s`
}

export function formatTempo(bpm: number): string {
  const rounded = Math.round(bpm * 100) / 100
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, '')} BPM`
}

export function formatTempoConfidence(confidence: number | null): string {
  if (confidence === null) return 'Manual'
  return `Detected · ${Math.round(confidence * 100)}% confidence`
}

export function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function matchesProjectSearch(summary: ProjectSummary, query: string): boolean {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return [summary.title, summary.originalFilename, summary.tuningName, summary.format].some((value) =>
    value.toLowerCase().includes(normalized),
  )
}
