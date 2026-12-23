const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export function midiToNoteName(pitch: number): string {
  const value = Math.round(pitch)
  const name = SHARP_NAMES[((value % 12) + 12) % 12] ?? 'C'
  return `${name}${Math.floor(value / 12) - 1}`
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  if (Number.isInteger(safe)) return `${safe} s`
  return `${safe.toFixed(2).replace(/\.?0+$/, '')} s`
}

const DEFAULT_DECIMAL_PLACES = 2

export function formatDecimal(value: number, decimalPlaces = DEFAULT_DECIMAL_PLACES): string {
  const factor = 10 ** decimalPlaces
  const rounded = Math.round(value * factor) / factor
  if (Number.isInteger(rounded)) return String(rounded)
  return rounded.toFixed(decimalPlaces).replace(/\.?0+$/, '')
}

export function formatTempo(bpm: number): string {
  return `${formatDecimal(bpm)} BPM`
}

export function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
