import type {
  PracticeMeasure,
  PracticeProject,
  PracticeRational,
} from '~/lib/practice-schemas'
import {
  addRationals,
  cloneRational,
  compareRationals,
  rational,
  rationalToNumber,
  subtractRationals,
} from '~/lib/practice-rational'
import { scoreBeatAtSourceTime, sourceTimeAtScoreBeat } from '~/lib/studio-timeline'
import { LOOP_MIN_SOURCE_SPAN_SECONDS } from './loop-source-time'

export { LOOP_MIN_SOURCE_SPAN_SECONDS, wrapSourceTime } from './loop-source-time'

export const LOOP_UI_TICKS_PER_BEAT = 960

export const LOOP_MODES = {
  MEASURE: 'measure',
  FREE: 'free',
} as const

export type LoopMode = (typeof LOOP_MODES)[keyof typeof LOOP_MODES]

export const LOOP_INVALID_REASONS = {
  DEGENERATE: 'degenerate',
  NON_OVERLAPPING: 'non-overlapping',
  OUTSIDE_SOURCE_AUDIO: 'outside-source-audio',
} as const

export type LoopInvalidReason = (typeof LOOP_INVALID_REASONS)[keyof typeof LOOP_INVALID_REASONS]

export const LOOP_NOTICES = {
  degenerate: 'Loop Region has no playable span. Adjust its start and end so start comes before end.',
  'non-overlapping': 'Loop Region falls outside Source Audio. Looping is off.',
  'outside-source-audio': 'Loop Region starts outside Source Audio. Looping is off.',
} as const satisfies Record<LoopInvalidReason, string>

const END_OF_RECORDING_EPSILON_SECONDS = 0.0001
const SOURCE_ZERO_EPSILON_SECONDS = 0.001
const LOOP_POSITION_EPSILON_SECONDS = 0.000001
const ROW_POSITION_EPSILON = 0.000001
const DEFAULT_KEY_NUDGE_BEATS = 1 / 16

const ZERO_RATIONAL = rational(0, 1)
const MIN_RATIONAL_DENOMINATOR = 1
const MISSING_MEASURE_POSITION = -1
const HALF_UNIT_MULTIPLIER = 2

export interface LoopRegion {
  startBeat: PracticeRational
  endBeat: PracticeRational
  mode: LoopMode
}

export interface ResolvedLoopBounds {
  startBeat: PracticeRational
  endBeat: PracticeRational
  startSeconds: number
  endSeconds: number
  preRollStartBeat: PracticeRational
  preRollStartSeconds: number
  hasPreRollContext: boolean
}

export type LoopResolution =
  | {
      isValid: true
      bounds: ResolvedLoopBounds
      reason: null
      notice: null
    }
  | {
      isValid: false
      bounds: null
      reason: LoopInvalidReason
      notice: string
    }

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function isUsableRational(value: PracticeRational): boolean {
  return (
    Number.isInteger(value.numerator)
    && Number.isInteger(value.denominator)
    && value.denominator >= MIN_RATIONAL_DENOMINATOR
  )
}

function quantizeNumeratorDenominator(numerator: number, denominator: number): PracticeRational {
  const scaledNumerator = numerator * LOOP_UI_TICKS_PER_BEAT
  const sign = scaledNumerator < 0 ? -1 : 1
  // Exact integer half-away-from-zero rounding avoids float drift at .5-tick boundaries.
  const ticks = Math.floor(
    (HALF_UNIT_MULTIPLIER * Math.abs(scaledNumerator) + denominator) / (HALF_UNIT_MULTIPLIER * denominator),
  )
  return rational(sign * ticks, LOOP_UI_TICKS_PER_BEAT)
}

export function quantizeBeatToLoopUiRational(beat: number | PracticeRational): PracticeRational {
  if (typeof beat !== 'number') {
    if (!Number.isFinite(beat.numerator) || !Number.isFinite(beat.denominator) || beat.denominator <= 0) {
      return cloneRational(ZERO_RATIONAL)
    }
    return quantizeNumeratorDenominator(beat.numerator, beat.denominator)
  }
  if (!Number.isFinite(beat)) return cloneRational(ZERO_RATIONAL)
  return rational(Math.round(beat * LOOP_UI_TICKS_PER_BEAT), LOOP_UI_TICKS_PER_BEAT)
}

export function freeLoopBeatAtSourceTime(
  project: PracticeProject,
  sourceSeconds: number,
): PracticeRational {
  const duration = Math.max(0, project.sourceAudio.durationSec)
  const safeSource = Number.isFinite(sourceSeconds) ? clamp(sourceSeconds, 0, duration) : 0
  const scoreBeat = scoreBeatAtSourceTime(project, safeSource)
  return quantizeBeatToLoopUiRational(scoreBeat)
}

function measureEndBeat(measure: PracticeMeasure): PracticeRational {
  return addRationals(measure.startBeat, measure.durationBeats)
}

export function createMeasureLoopRegion(
  measures: PracticeMeasure[],
  startMeasureIndex: number,
  endMeasureIndex: number,
): LoopRegion | null {
  if (measures.length === 0) return null
  const startPosition = measures.findIndex((item) => item.index === startMeasureIndex)
  const endPosition = measures.findIndex((item) => item.index === endMeasureIndex)
  if (startPosition === MISSING_MEASURE_POSITION || endPosition === MISSING_MEASURE_POSITION) {
    return null
  }
  const lowPosition = Math.min(startPosition, endPosition)
  const highPosition = Math.max(startPosition, endPosition)
  const startMeasure = measures[lowPosition]!
  const endMeasure = measures[highPosition]!
  return {
    startBeat: cloneRational(startMeasure.startBeat),
    endBeat: measureEndBeat(endMeasure),
    mode: LOOP_MODES.MEASURE,
  }
}

export function measureLoopRangeFromRegion(
  measures: PracticeMeasure[],
  region: LoopRegion | null,
): { startMeasureIndex: number; endMeasureIndex: number } | null {
  if (!region || measures.length === 0) return null
  const startPosition = measurePositionForStartBeat(measures, region.startBeat)
  const endPosition = measurePositionForEndBeat(measures, region.endBeat, startPosition)
  return {
    startMeasureIndex: measures[startPosition]!.index,
    endMeasureIndex: measures[endPosition]!.index,
  }
}

function measurePositionForStartBeat(
  measures: PracticeMeasure[],
  startBeat: PracticeRational,
): number {
  const found = measures.findIndex((item) => compareRationals(measureEndBeat(item), startBeat) > 0)
  if (found !== MISSING_MEASURE_POSITION) return found
  return measures.length - 1
}

function measurePositionForEndBeat(
  measures: PracticeMeasure[],
  endBeat: PracticeRational,
  minimumPosition: number,
): number {
  let lastBeforeEnd = minimumPosition
  for (let position = minimumPosition; position < measures.length; position += 1) {
    const item = measures[position]!
    if (compareRationals(item.startBeat, endBeat) < 0) {
      lastBeforeEnd = position
    } else {
      break
    }
  }
  return lastBeforeEnd
}

export function createFreeLoopRegion(
  startBeat: number | PracticeRational,
  endBeat: number | PracticeRational,
): LoopRegion {
  return {
    startBeat: quantizeBeatToLoopUiRational(startBeat),
    endBeat: quantizeBeatToLoopUiRational(endBeat),
    mode: LOOP_MODES.FREE,
  }
}

export function preRollStartBeatForLoop(
  project: PracticeProject,
  startBeat: PracticeRational,
): PracticeRational {
  const measures = project.importedTab.measures
  if (measures.length === 0) return cloneRational(ZERO_RATIONAL)

  // The Measure immediately before loop start is the last Measure starting strictly before it.
  let precedingMeasure = measures[0]!
  let hasPreceding = false
  for (const item of measures) {
    if (compareRationals(item.startBeat, startBeat) < 0) {
      precedingMeasure = item
      hasPreceding = true
    } else {
      break
    }
  }

  const duration = hasPreceding
    ? precedingMeasure.durationBeats
    : measures[0]!.durationBeats
  const candidate = subtractRationals(startBeat, duration)
  return compareRationals(candidate, ZERO_RATIONAL) < 0 ? cloneRational(ZERO_RATIONAL) : candidate
}

function invalidResolution(reason: LoopInvalidReason): LoopResolution {
  return {
    isValid: false,
    bounds: null,
    reason,
    notice: LOOP_NOTICES[reason],
  }
}

export function resolveLoopBounds(
  project: PracticeProject,
  region: LoopRegion | null,
  audioDurationSeconds: number,
): LoopResolution {
  if (!region) return invalidResolution(LOOP_INVALID_REASONS.DEGENERATE)
  if (!isUsableRational(region.startBeat) || !isUsableRational(region.endBeat)) {
    return invalidResolution(LOOP_INVALID_REASONS.DEGENERATE)
  }
  if (compareRationals(region.endBeat, region.startBeat) <= 0) {
    return invalidResolution(LOOP_INVALID_REASONS.DEGENERATE)
  }
  if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds <= 0) {
    return invalidResolution(LOOP_INVALID_REASONS.OUTSIDE_SOURCE_AUDIO)
  }

  const startRaw = sourceTimeAtScoreBeat(project, rationalToNumber(region.startBeat))
  const endRaw = sourceTimeAtScoreBeat(project, rationalToNumber(region.endBeat))
  if (!Number.isFinite(startRaw) || !Number.isFinite(endRaw)) {
    return invalidResolution(LOOP_INVALID_REASONS.OUTSIDE_SOURCE_AUDIO)
  }
  if (endRaw <= 0) {
    return invalidResolution(LOOP_INVALID_REASONS.NON_OVERLAPPING)
  }
  if (startRaw >= audioDurationSeconds) {
    return invalidResolution(LOOP_INVALID_REASONS.OUTSIDE_SOURCE_AUDIO)
  }

  const startSeconds = clamp(startRaw, 0, audioDurationSeconds)
  const endSeconds = clamp(endRaw, 0, audioDurationSeconds)
  if (endSeconds - startSeconds < LOOP_MIN_SOURCE_SPAN_SECONDS) {
    return invalidResolution(LOOP_INVALID_REASONS.DEGENERATE)
  }

  const preRollStartBeat = preRollStartBeatForLoop(project, region.startBeat)
  const preRollRaw = sourceTimeAtScoreBeat(project, rationalToNumber(preRollStartBeat))
  const preRollStartSeconds = clamp(
    Number.isFinite(preRollRaw) ? preRollRaw : 0,
    0,
    audioDurationSeconds,
  )
  const hasPreRollContext =
    startSeconds > SOURCE_ZERO_EPSILON_SECONDS
    && startSeconds - preRollStartSeconds > SOURCE_ZERO_EPSILON_SECONDS

  return {
    isValid: true,
    bounds: {
      startBeat: cloneRational(region.startBeat),
      endBeat: cloneRational(region.endBeat),
      startSeconds,
      endSeconds,
      preRollStartBeat,
      preRollStartSeconds,
      hasPreRollContext,
    },
    reason: null,
    notice: null,
  }
}

export const LOOP_PLAYBACK_PHASE = {
  PRE_ROLL: 'pre-roll',
  LOOP: 'loop',
} as const

export type LoopPlaybackPhase = (typeof LOOP_PLAYBACK_PHASE)[keyof typeof LOOP_PLAYBACK_PHASE]

export type TransportPlaybackStatus = 'stopped' | 'paused' | 'playing'

export interface LoopPlaybackConfig {
  startSeconds: number
  endSeconds: number
  preRollStartSeconds: number
  hasPreRollContext: boolean
  isLoopEnabled: boolean
  isPreRollEnabled: boolean
}

export interface LoopPlaybackState {
  isEntryActive: boolean
  phase: LoopPlaybackPhase | null
  loopWrapCount: number
}

export interface LoopPlayInput {
  config: LoopPlaybackConfig | null
  playback: TransportPlaybackStatus
  positionSeconds: number
  transportStartSeconds: number
  durationSeconds: number
  state: LoopPlaybackState
}

export interface LoopPlayDecision {
  isLooping: boolean
  action: 'start' | 'resume'
  startSeconds: number
  nextState: LoopPlaybackState
}

export type LoopMarkerSide = 'start' | 'end'

const LOOP_WRAP_DETECTION_FRACTION = 0.5
const LOOP_WHOLE_BEAT_KEY_NUDGE = 1
const FIRST_END_BOUNDARY_POSITION = 1
const LAST_END_MEASURE_OFFSET = 1

export function isActiveLoopConfig(config: LoopPlaybackConfig | null): config is LoopPlaybackConfig {
  return Boolean(
    config
    && config.isLoopEnabled
    && Number.isFinite(config.startSeconds)
    && Number.isFinite(config.endSeconds)
    && config.endSeconds - config.startSeconds >= LOOP_MIN_SOURCE_SPAN_SECONDS,
  )
}

export function isInsideLoopSourceTime(
  positionSeconds: number,
  startSeconds: number,
  endSeconds: number,
): boolean {
  return (
    positionSeconds >= startSeconds - LOOP_POSITION_EPSILON_SECONDS
    && positionSeconds < endSeconds
  )
}

export function createLoopPlaybackState(): LoopPlaybackState {
  return {
    isEntryActive: false,
    phase: null,
    loopWrapCount: 0,
  }
}

export function decideLoopPlay(input: LoopPlayInput): LoopPlayDecision {
  const duration = Math.max(0, input.durationSeconds)
  const safePosition = clamp(
    Number.isFinite(input.positionSeconds) ? input.positionSeconds : 0,
    0,
    duration,
  )
  const isAtEnd =
    duration > 0 && safePosition >= duration - END_OF_RECORDING_EPSILON_SECONDS

  if (!isActiveLoopConfig(input.config)) {
    const action = input.playback === 'paused' && !isAtEnd ? 'resume' : 'start'
    const startSeconds = isAtEnd ? clamp(input.transportStartSeconds, 0, duration) : safePosition
    return {
      isLooping: false,
      action,
      startSeconds,
      nextState: createLoopPlaybackState(),
    }
  }

  const config = input.config
  const canResumeEntry =
    input.playback === 'paused'
    && !isAtEnd
    && input.state.isEntryActive

  if (canResumeEntry) {
    const phase =
      input.state.phase === LOOP_PLAYBACK_PHASE.LOOP
      || safePosition >= config.startSeconds - LOOP_POSITION_EPSILON_SECONDS
        ? LOOP_PLAYBACK_PHASE.LOOP
        : LOOP_PLAYBACK_PHASE.PRE_ROLL
    return {
      isLooping: true,
      action: 'resume',
      startSeconds: safePosition,
      nextState: {
        isEntryActive: true,
        phase,
        loopWrapCount: input.state.loopWrapCount,
      },
    }
  }

  const playhead = isAtEnd
    ? clamp(input.transportStartSeconds, 0, duration)
    : safePosition
  const isInsideLoop = isInsideLoopSourceTime(playhead, config.startSeconds, config.endSeconds)

  if (isInsideLoop) {
    const startSeconds = clamp(playhead, config.startSeconds, config.endSeconds)
    return {
      isLooping: true,
      action: 'start',
      startSeconds,
      nextState: {
        isEntryActive: true,
        phase: LOOP_PLAYBACK_PHASE.LOOP,
        loopWrapCount: 0,
      },
    }
  }

  const isPreRollSelected =
    config.isPreRollEnabled
    && config.hasPreRollContext
    && config.startSeconds > SOURCE_ZERO_EPSILON_SECONDS
    && config.preRollStartSeconds < config.startSeconds - SOURCE_ZERO_EPSILON_SECONDS

  return {
    isLooping: true,
    action: 'start',
    startSeconds: isPreRollSelected ? config.preRollStartSeconds : config.startSeconds,
    nextState: {
      isEntryActive: true,
      phase: isPreRollSelected ? LOOP_PLAYBACK_PHASE.PRE_ROLL : LOOP_PLAYBACK_PHASE.LOOP,
      loopWrapCount: 0,
    },
  }
}

export function decideLoopPause(
  state: LoopPlaybackState,
  positionSeconds: number,
  bounds: { startSeconds: number; endSeconds: number } | null,
): LoopPlaybackState {
  const phase =
    state.phase === LOOP_PLAYBACK_PHASE.LOOP
    || (bounds !== null && positionSeconds >= bounds.startSeconds - LOOP_POSITION_EPSILON_SECONDS)
      ? LOOP_PLAYBACK_PHASE.LOOP
      : state.phase
  return {
    ...state,
    phase,
  }
}

export function observeLoopPosition(
  state: LoopPlaybackState,
  positionSeconds: number,
  previousPositionSeconds: number,
  bounds: { startSeconds: number; endSeconds: number },
): LoopPlaybackState {
  if (!state.isEntryActive) return state
  const span = bounds.endSeconds - bounds.startSeconds
  const hasWrapped =
    span > 0
    && positionSeconds < previousPositionSeconds - span * LOOP_WRAP_DETECTION_FRACTION
  const phase =
    state.phase === LOOP_PLAYBACK_PHASE.LOOP
    || positionSeconds >= bounds.startSeconds
      ? LOOP_PLAYBACK_PHASE.LOOP
      : LOOP_PLAYBACK_PHASE.PRE_ROLL
  return {
    ...state,
    phase,
    loopWrapCount: hasWrapped ? state.loopWrapCount + 1 : state.loopWrapCount,
  }
}

function formatLoopBeatRational(value: PracticeRational): string {
  return value.denominator === MIN_RATIONAL_DENOMINATOR
    ? String(value.numerator)
    : `${value.numerator}/${value.denominator}`
}

export function formatLoopHandleLabel(
  side: LoopMarkerSide,
  region: LoopRegion | null,
  measureRange: { startMeasureIndex: number; endMeasureIndex: number } | null,
): string {
  if (!region) return side === 'start' ? 'Loop start' : 'Loop end'
  const name = side === 'start' ? 'Loop start' : 'Loop end'
  if (region.mode === LOOP_MODES.MEASURE && measureRange) {
    const index = side === 'start'
      ? measureRange.startMeasureIndex
      : measureRange.endMeasureIndex
    return `${name} · Measure ${index + 1}`
  }
  const beat = side === 'start' ? region.startBeat : region.endBeat
  return `${name} · Beat ${formatLoopBeatRational(beat)}`
}

export function formatLoopHandleAriaLabel(
  side: LoopMarkerSide,
  region: LoopRegion | null,
  measureRange: { startMeasureIndex: number; endMeasureIndex: number } | null,
): string {
  const label = formatLoopHandleLabel(side, region, measureRange)
  return `${label}. Use Left and Right arrows or drag to adjust the Loop Region ${side}.`
}

export function loopFreeKeyNudgeStepBeats(modifiers: {
  isAltKey: boolean
  isShiftKey: boolean
}): number {
  if (modifiers.isAltKey) return 1 / LOOP_UI_TICKS_PER_BEAT
  if (modifiers.isShiftKey) return LOOP_WHOLE_BEAT_KEY_NUDGE
  return DEFAULT_KEY_NUDGE_BEATS
}

export function measureLoopBoundStepIndex(
  measures: PracticeMeasure[],
  range: { startMeasureIndex: number; endMeasureIndex: number } | null,
  side: LoopMarkerSide,
  direction: -1 | 1,
): number | null {
  if (!range || measures.length === 0) return null
  const currentIndex = side === 'start' ? range.startMeasureIndex : range.endMeasureIndex
  const found = measures.findIndex((item) => item.index === currentIndex)
  const position = found >= 0 ? found : 0
  const nextPosition = Math.min(measures.length - 1, Math.max(0, position + direction))
  return measures[nextPosition]!.index
}

/**
 * Maps a waveform position to an inclusive Measure index for a loop handle.
 * Measure boundaries (including the exclusive final end boundary) are resolved
 * through the Sync Map so the end handle snaps to boundaries rather than jumping
 * a whole Measure ahead.
 */
export function measureLoopHandleTargetIndex(
  project: PracticeProject,
  side: LoopMarkerSide,
  sourceSeconds: number,
): number | null {
  const measures = project.importedTab.measures
  if (measures.length === 0 || !Number.isFinite(sourceSeconds)) return null

  const boundarySourceTimes = measures.map((item) =>
    sourceTimeAtScoreBeat(project, rationalToNumber(item.startBeat)),
  )
  const lastMeasure = measures[measures.length - 1]!
  boundarySourceTimes.push(
    sourceTimeAtScoreBeat(project, rationalToNumber(measureEndBeat(lastMeasure))),
  )

  const lowBoundary = side === 'start' ? 0 : FIRST_END_BOUNDARY_POSITION
  const highBoundary = side === 'start' ? measures.length - 1 : measures.length
  let bestBoundary = lowBoundary
  let bestDistance = Math.abs(boundarySourceTimes[lowBoundary]! - sourceSeconds)
  for (let boundary = lowBoundary + 1; boundary <= highBoundary; boundary += 1) {
    const distance = Math.abs(boundarySourceTimes[boundary]! - sourceSeconds)
    if (distance < bestDistance) {
      bestDistance = distance
      bestBoundary = boundary
    }
  }

  const measurePosition = side === 'start'
    ? bestBoundary
    : bestBoundary - LAST_END_MEASURE_OFFSET
  return measures[measurePosition]!.index
}

export interface LoopScoreBeatPoint {
  scoreBeat: number
  x: number
}

export interface LoopScoreRowMeasure {
  measureIndex: number
  startBeat: number
  durationBeats: number
  left: number
  right: number
  points: LoopScoreBeatPoint[]
}

export interface LoopScoreRow {
  top: number
  bottom: number
  measures: LoopScoreRowMeasure[]
}

function distanceToRowSpan(row: LoopScoreRow, localY: number): number {
  if (localY < row.top) return row.top - localY
  if (localY > row.bottom) return localY - row.bottom
  return 0
}

function invertXInRow(measures: readonly LoopScoreRowMeasure[], x: number): number | null {
  if (measures.length === 0) return null
  const first = measures[0]!
  const last = measures[measures.length - 1]!
  if (x < first.left - ROW_POSITION_EPSILON) return first.startBeat
  if (x > last.right + ROW_POSITION_EPSILON) return null

  for (const item of measures) {
    if (x > item.right) continue
    const itemEnd = item.startBeat + item.durationBeats
    if (x <= item.left) return item.startBeat

    const knots = [
      { beat: item.startBeat, x: item.left },
      ...item.points
        .filter(
          (point) =>
            point.scoreBeat > item.startBeat + ROW_POSITION_EPSILON
            && point.scoreBeat < itemEnd - ROW_POSITION_EPSILON,
        )
        .map((point) => ({ beat: point.scoreBeat, x: point.x }))
        .sort((a, b) => a.beat - b.beat),
      { beat: itemEnd, x: item.right },
    ].reduce<Array<{ beat: number; x: number }>>((acc, knot) => {
      const previous = acc[acc.length - 1]
      if (!previous || knot.x > previous.x + ROW_POSITION_EPSILON) acc.push(knot)
      return acc
    }, [])

    for (let index = 0; index < knots.length - 1; index += 1) {
      const start = knots[index]!
      const end = knots[index + 1]!
      if (x <= end.x) {
        return start.beat + ((x - start.x) / (end.x - start.x)) * (end.beat - start.beat)
      }
    }
    return itemEnd
  }

  return last.startBeat + last.durationBeats
}

/**
 * Continuous inverse of score handle placement across staff rows ordered in reading
 * order. Horizontal overflow past a system end wraps into the next system's start so
 * dragging a handle past the right margin flows forward instead of sticking.
 */
export function scoreBeatAtRowPosition(
  rows: readonly LoopScoreRow[],
  localX: number,
  localY: number,
): number | null {
  if (rows.length === 0 || !Number.isFinite(localX) || !Number.isFinite(localY)) return null

  let rowIndex = 0
  let bestDistance = distanceToRowSpan(rows[0]!, localY)
  for (let index = 1; index < rows.length; index += 1) {
    const distance = distanceToRowSpan(rows[index]!, localY)
    if (distance < bestDistance) {
      bestDistance = distance
      rowIndex = index
    }
  }

  let currentRow = rows[rowIndex]!
  let x = localX
  for (;;) {
    const value = invertXInRow(currentRow.measures, x)
    if (value !== null) return value

    rowIndex += 1
    if (rowIndex >= rows.length) {
      const lastRow = rows[rows.length - 1]!
      const lastMeasure = lastRow.measures[lastRow.measures.length - 1]
      return lastMeasure ? lastMeasure.startBeat + lastMeasure.durationBeats : null
    }

    const nextRow = rows[rowIndex]!
    const previousLast = currentRow.measures[currentRow.measures.length - 1]
    const nextFirst = nextRow.measures[0]
    if (!previousLast || !nextFirst) {
      currentRow = nextRow
      continue
    }
    x = nextFirst.left + Math.max(0, x - previousLast.right)
    currentRow = nextRow
  }
}
