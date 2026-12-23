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

export const LOOP_SOURCE_SPAN_EPSILON_SECONDS = 0.0001
export const SOURCE_ZERO_EPSILON_SECONDS = 0.001
export const LOOP_POSITION_EPSILON_SECONDS = 0.000001

const ZERO_RATIONAL = rational(0, 1)
const MIN_RATIONAL_DENOMINATOR = 1
const MISSING_MEASURE_POSITION = -1
const HALF_UNIT_MULTIPLIER = 2

export interface LoopRegion {
  startBeat: PracticeRational
  endBeat: PracticeRational
  mode: LoopMode
}

export interface LoopSessionConfig {
  region: LoopRegion | null
  isLoopEnabled: boolean
  isPreRollEnabled: boolean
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
  if (endSeconds - startSeconds <= LOOP_SOURCE_SPAN_EPSILON_SECONDS) {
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
  pausedSourceSeconds: number | null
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
  isPreRollEntry: boolean
  nextState: LoopPlaybackState
}

export interface LoopRevalidationResult {
  isLoopEnabled: boolean
  notice: string | null
  resolution: LoopResolution | null
  isDisabledByRevalidation: boolean
}

export const LOOP_WRAP_DETECTION_FRACTION = 0.5

function isActiveLoopConfig(config: LoopPlaybackConfig | null): config is LoopPlaybackConfig {
  return Boolean(
    config
    && config.isLoopEnabled
    && Number.isFinite(config.startSeconds)
    && Number.isFinite(config.endSeconds)
    && config.endSeconds - config.startSeconds > LOOP_SOURCE_SPAN_EPSILON_SECONDS,
  )
}

export function createLoopPlaybackState(): LoopPlaybackState {
  return {
    isEntryActive: false,
    phase: null,
    pausedSourceSeconds: null,
    loopWrapCount: 0,
  }
}

export function wrapSourceTime(
  unwrappedSeconds: number,
  startSeconds: number,
  endSeconds: number,
): number {
  const span = endSeconds - startSeconds
  if (!Number.isFinite(unwrappedSeconds) || !Number.isFinite(span) || span <= 0) {
    return unwrappedSeconds
  }
  // Positions below A are Pre-roll context and must play straight through into A.
  if (unwrappedSeconds < startSeconds) return unwrappedSeconds
  const remainder = (unwrappedSeconds - startSeconds) % span
  const positiveOffset = remainder < 0 ? remainder + span : remainder
  const wrapped = startSeconds + positiveOffset
  return wrapped >= endSeconds ? startSeconds : wrapped
}

export function decideLoopPlay(input: LoopPlayInput): LoopPlayDecision {
  const duration = Math.max(0, input.durationSeconds)
  const safePosition = clamp(
    Number.isFinite(input.positionSeconds) ? input.positionSeconds : 0,
    0,
    duration,
  )
  const isAtEnd =
    duration > 0 && safePosition >= duration - LOOP_SOURCE_SPAN_EPSILON_SECONDS

  if (!isActiveLoopConfig(input.config)) {
    const action =
      input.playback === 'paused' && !isAtEnd && safePosition >= 0 ? 'resume' : 'start'
    const startSeconds = isAtEnd ? clamp(input.transportStartSeconds, 0, duration) : safePosition
    return {
      isLooping: false,
      action,
      startSeconds: action === 'resume' ? safePosition : startSeconds,
      isPreRollEntry: false,
      nextState: createLoopPlaybackState(),
    }
  }

  const config = input.config
  const canResumeEntry =
    input.playback === 'paused'
    && !isAtEnd
    && input.state.isEntryActive
    && input.state.pausedSourceSeconds !== null
    && Math.abs(safePosition - input.state.pausedSourceSeconds) <= LOOP_POSITION_EPSILON_SECONDS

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
      isPreRollEntry: false,
      nextState: {
        isEntryActive: true,
        phase,
        pausedSourceSeconds: null,
        loopWrapCount: input.state.loopWrapCount,
      },
    }
  }

  const playhead = isAtEnd
    ? clamp(input.transportStartSeconds, 0, duration)
    : safePosition
  const isInsideLoop =
    playhead >= config.startSeconds - LOOP_POSITION_EPSILON_SECONDS
    && playhead < config.endSeconds

  if (isInsideLoop) {
    const startSeconds = clamp(playhead, config.startSeconds, config.endSeconds)
    return {
      isLooping: true,
      action: 'start',
      startSeconds,
      isPreRollEntry: false,
      nextState: {
        isEntryActive: true,
        phase: LOOP_PLAYBACK_PHASE.LOOP,
        pausedSourceSeconds: null,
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
    isPreRollEntry: isPreRollSelected,
    nextState: {
      isEntryActive: true,
      phase: isPreRollSelected ? LOOP_PLAYBACK_PHASE.PRE_ROLL : LOOP_PLAYBACK_PHASE.LOOP,
      pausedSourceSeconds: null,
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
    pausedSourceSeconds: positionSeconds,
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

export function decideLoopStop(): LoopPlaybackState {
  return createLoopPlaybackState()
}

export function revalidateLoopSession(
  config: LoopSessionConfig,
  project: PracticeProject,
  audioDurationSeconds: number,
): LoopRevalidationResult {
  if (!config.region) {
    return {
      isLoopEnabled: false,
      notice: null,
      resolution: null,
      isDisabledByRevalidation: config.isLoopEnabled,
    }
  }
  const resolution = resolveLoopBounds(project, config.region, audioDurationSeconds)
  if (resolution.isValid) {
    return {
      isLoopEnabled: config.isLoopEnabled,
      notice: null,
      resolution,
      isDisabledByRevalidation: false,
    }
  }
  return {
    isLoopEnabled: false,
    notice: resolution.notice,
    resolution,
    isDisabledByRevalidation: config.isLoopEnabled,
  }
}
