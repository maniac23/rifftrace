const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export const STRING_LABELS: Record<number, string> = {
  1: '1 · high',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6 · low',
}

export const EMPTY_TUNING: number[] = [40, 45, 50, 55, 59, 64]

export function midiToNoteName(pitch: number): string {
  const value = Math.round(pitch)
  const name = SHARP_NAMES[((value % 12) + 12) % 12] ?? 'C'
  return `${name}${Math.floor(value / 12) - 1}`
}

export function midiToPitchClass(pitch: number): string {
  return SHARP_NAMES[((Math.round(pitch) % 12) + 12) % 12] ?? 'C'
}

/** Open-string label for UI, ordered string 1 → 6 (high → low) */
export function tuningStringLabel(openPitches: number[], stringNumber: number): string {
  const index = 6 - stringNumber
  const pitch = openPitches[index]
  return pitch == null ? '—' : `${stringNumber} ${midiToNoteName(pitch)}`
}

/** Conventional sequence low → high, e.g. E A D G B E */
export function tuningSequence(openPitches: number[]): string {
  return openPitches.map(midiToPitchClass).join(' ')
}

export function beatsToSeconds(beats: number, tempo: number): number {
  return (beats * 60) / tempo
}

export function secondsToBeats(seconds: number, tempo: number): number {
  return (seconds * tempo) / 60
}

export function measureDurationBeats(numerator: number, denominator: number): number {
  return numerator * (4 / denominator)
}

export function formatClock(seconds: number, showTenths = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const whole = Math.floor(safe)
  const minutes = Math.floor(whole / 60)
  const secs = whole % 60
  const tenths = Math.floor((safe - whole) * 10)
  const base = `${minutes}:${secs.toString().padStart(2, '0')}`
  return showTenths ? `${base}.${tenths}` : base
}

export function formatBeat(beat: number): string {
  const rounded = Math.round(beat * 100) / 100
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(2).replace(/0$/, '')
}

/** Duration in beats with correct singular/plural: "1 beat", "0.5 beats". */
export function formatBeats(beats: number): string {
  const rounded = Math.round(beats * 100) / 100
  return `${formatBeat(beats)} ${rounded === 1 ? 'beat' : 'beats'}`
}

export function beatLabel(beat: number, numerator: number, denominator: number): string {
  const mlen = measureDurationBeats(numerator, denominator)
  const clamped = Math.max(0, beat)
  const measureIndex = Math.floor(clamped / mlen) + 1
  const inMeasure = clamped - (measureIndex - 1) * mlen
  // Beat position in the measure is expressed in quarter-note beats for clarity.
  return `${measureIndex}.${formatBeat(inMeasure + 1)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Deterministic PRNG so mock waveforms and ids stay stable between reloads. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
