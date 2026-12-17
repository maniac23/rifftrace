export const DRIFT_CORRECTION_MS = 80
export const DRIFT_CORRECTION_HALF_MS = DRIFT_CORRECTION_MS / 2
export const TICKS_PER_QUARTER = 960
export const MIN_LOOP_REGION_MS = 100
export const DEFAULT_LOOP_REGION_MS = 2000
export const SEEK_ECHO_TOLERANCE_MS = 25
export const SEEK_ECHO_TOLERANCE_TICKS = 2
export const SEEK_CONSTRAINT_EPSILON_MS = 1
export const MS_PER_SECOND = 1000
export const SECONDS_PER_MINUTE = 60
export const MS_PER_MINUTE = MS_PER_SECOND * SECONDS_PER_MINUTE
export const PERCENT_SCALE = 100
const TENTHS_PER_SECOND = 10
const TRANSPORT_CLOCK_STEP_MS = MS_PER_SECOND / TENTHS_PER_SECOND
const TENTHS_PER_MINUTE = SECONDS_PER_MINUTE * TENTHS_PER_SECOND
const CLOCK_FIELD_WIDTH = 2
const QUARTERS_PER_WHOLE_NOTE = 4
const DEFAULT_TIME_SIGNATURE_NUMERATOR = 4
const DEFAULT_TIME_SIGNATURE_DENOMINATOR = 4

export interface LoopRegion {
  startMs: number
  endMs: number
}

export interface BarBeatPosition {
  bar: number
  beat: number
  label: string
}

export interface TimeSignatureLike {
  numerator: number
  denominator: number
}

export function clampTimeMs(timeMs: number, durationMs: number): number {
  const safeTime = Number.isFinite(timeMs) ? timeMs : 0
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0
  return Math.max(0, Math.min(safeTime, safeDuration))
}

export function normalizeLoopRegion(
  startMs: number,
  endMs: number,
  durationMs: number,
): LoopRegion | null {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null
  const safeDuration =
    Number.isFinite(durationMs) && durationMs > 0
      ? durationMs
      : Math.max(startMs, endMs, 0)
  const start = Math.max(0, Math.min(Math.min(startMs, endMs), safeDuration))
  const end = Math.max(0, Math.min(Math.max(startMs, endMs), safeDuration))
  if (end - start < MIN_LOOP_REGION_MS) return null
  return { startMs: start, endMs: end }
}

export function createDefaultLoopRegion(
  timeMs: number,
  durationMs: number,
): LoopRegion | null {
  if (!Number.isFinite(durationMs) || durationMs < MIN_LOOP_REGION_MS) return null
  const lengthMs = Math.min(DEFAULT_LOOP_REGION_MS, durationMs)
  const playheadMs = clampTimeMs(timeMs, durationMs)
  const startMs = Math.max(0, Math.min(playheadMs, durationMs - lengthMs))
  return normalizeLoopRegion(startMs, startMs + lengthMs, durationMs)
}

export function clampTimeToLoopRegion(timeMs: number, region: LoopRegion | null): number {
  if (!region) return timeMs
  const safeTime = Number.isFinite(timeMs) ? timeMs : 0
  if (safeTime >= region.startMs && safeTime < region.endMs) return safeTime
  return region.startMs
}

export function shouldCorrectDrift(
  masterMs: number,
  mirrorMs: number,
  thresholdMs: number = DRIFT_CORRECTION_MS,
): boolean {
  if (!Number.isFinite(masterMs) || !Number.isFinite(mirrorMs)) return false
  return Math.abs(masterMs - mirrorMs) > thresholdMs
}

export function beatsToSeconds(beat: number, bpm: number): number {
  if (!Number.isFinite(beat) || !Number.isFinite(bpm) || bpm <= 0) return 0
  return (Math.max(0, beat) * SECONDS_PER_MINUTE) / bpm
}

export function flagMarkerPercent(
  startBeat: number,
  bpm: number,
  durationSeconds: number,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0
  const seconds = beatsToSeconds(startBeat, bpm)
  return Math.max(
    0,
    Math.min(PERCENT_SCALE, (seconds / durationSeconds) * PERCENT_SCALE),
  )
}

export function formatTransportClock(timeMs: number): string {
  const safeMs = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
  const totalTenths = Math.floor(safeMs / TRANSPORT_CLOCK_STEP_MS)
  const minutes = Math.floor(totalTenths / TENTHS_PER_MINUTE)
  const seconds = Math.floor(
    (totalTenths % TENTHS_PER_MINUTE) / TENTHS_PER_SECOND,
  )
  const tenths = totalTenths % TENTHS_PER_SECOND
  return `${minutes}:${String(seconds).padStart(CLOCK_FIELD_WIDTH, '0')}.${tenths}`
}

export function computeBarBeat(
  beatPosition: number,
  timeSignature: TimeSignatureLike,
): BarBeatPosition {
  const safeBeat = Number.isFinite(beatPosition) ? Math.max(0, beatPosition) : 0
  const numerator =
    Number.isFinite(timeSignature.numerator) && timeSignature.numerator > 0
      ? timeSignature.numerator
      : DEFAULT_TIME_SIGNATURE_NUMERATOR
  const denominator =
    Number.isFinite(timeSignature.denominator) && timeSignature.denominator > 0
      ? timeSignature.denominator
      : DEFAULT_TIME_SIGNATURE_DENOMINATOR
  const beatUnitQuarters = QUARTERS_PER_WHOLE_NOTE / denominator
  const measureQuarters = numerator * beatUnitQuarters
  const bar = Math.floor(safeBeat / measureQuarters) + 1
  const positionInBar = safeBeat - (bar - 1) * measureQuarters
  const beat = Math.min(numerator, Math.floor(positionInBar / beatUnitQuarters) + 1)
  return { bar, beat, label: `${bar}.${beat}` }
}
