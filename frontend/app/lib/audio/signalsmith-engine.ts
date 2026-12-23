import SignalsmithStretch from 'signalsmith-stretch'
import type { SignalsmithStretchNode } from 'signalsmith-stretch'
import {
  computeWaveformPeaks,
  decodeNormalizedMonoWav,
} from './pcm-wav'
import {
  SafeStretchScheduler,
  type StretchSchedulerTarget,
  type StretchSegmentState,
} from './safe-stretch-scheduler'
import { StretchTimeTracker } from './stretch-time-tracker'
import { wrapSourceTime, LOOP_MIN_SOURCE_SPAN_SECONDS } from '~/lib/loop-source-time'
import type { PracticeTransportEngine } from '~/lib/practice-transport'
import { apiFetch } from '~/lib/local-api'
import {
  assertPositivePlaybackSpeed,
  closeAudioContextSafely,
  createInteractiveAudioContext,
  disconnectAudioNode,
  formatAudioError,
  readContextOutputLatencySeconds,
  type AudioEngineOptions,
} from './audio-engine-helpers'
import {
  LIMITER_CEILING,
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  MILLISECONDS_PER_SECOND,
  SOURCE_GAIN,
} from './audio-output-constants'
import { createPocketEqChain, type PocketEqSettings } from './pocket-eq'

export {
  LIMITER_CEILING,
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  SOURCE_GAIN,
}
export const STRETCH_UPDATE_INTERVAL_SECONDS = 0.02
export const STRETCH_PUMP_INTERVAL_MS = 10
const STRETCH_INPUT_LATENCY_RATIO = 0.5

export type SignalsmithEngineOptions = AudioEngineOptions

export async function createSignalsmithEngine(
  options: SignalsmithEngineOptions,
): Promise<PracticeTransportEngine> {
  if (typeof window === 'undefined' || !window.AudioContext && !('webkitAudioContext' in window)) {
    throw new Error('Web Audio is not supported in this browser.')
  }
  if (typeof AudioWorkletNode === 'undefined') {
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  const response = await apiFetch(options.audioUrl)
  if (!response.ok) {
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }

  const decoded = decodeNormalizedMonoWav(await response.arrayBuffer())
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  const context = createInteractiveAudioContext()

  if (!context.audioWorklet) {
    await closeAudioContextSafely(context)
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  let stretchNode: SignalsmithStretchNode | null = null
  let limiterNode: AudioWorkletNode | null = null
  let pocketEq: ReturnType<typeof createPocketEqChain> | null = null
  let sourceGain: GainNode | null = null

  const contextLatencySeconds = (): number => readContextOutputLatencySeconds(context)

  const disconnectGraph = (): void => {
    for (const node of [stretchNode, sourceGain, limiterNode]) {
      disconnectAudioNode(node)
    }
    pocketEq?.disconnect()
  }

  let tracker: StretchTimeTracker | null = null
  try {
    await context.audioWorklet.addModule(options.limiterWorkletUrl)
    stretchNode = await SignalsmithStretch(context, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    })
    limiterNode = new AudioWorkletNode(context, 'rifftrace-safety-limiter', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN
    pocketEq = createPocketEqChain(context)
    pocketEq.setOutput(sourceGain)
    pocketEq.setInput(stretchNode)
    sourceGain.connect(limiterNode)
    limiterNode.connect(context.destination)

    await stretchNode.addBuffers(
      [decoded.samples],
      [decoded.samples.buffer],
    )

    const reportedLatency = await stretchNode.latency()
    if (!Number.isFinite(reportedLatency) || reportedLatency < 0) {
      throw new Error('The stretch engine did not report a valid latency.')
    }
    // signalsmith-stretch@1.3.2's default preset has symmetric 60 ms input
    // and output latency at 44.1 kHz, while latency() returns only their sum.
    // Keep the split explicit: input latency is unscaled by rate, output
    // latency advances by rate.
    const engineInputLatencySeconds = reportedLatency * STRETCH_INPUT_LATENCY_RATIO
    const engineOutputLatencySeconds = reportedLatency - engineInputLatencySeconds
    const initializedTracker = new StretchTimeTracker({
      getContextTime: () => context.currentTime,
      getContextOutputLatencySeconds: contextLatencySeconds,
      engineInputLatencySeconds,
      engineOutputLatencySeconds,
    })
    tracker = initializedTracker
    await stretchNode.setUpdateInterval(
      STRETCH_UPDATE_INTERVAL_SECONDS,
      (value: number) => initializedTracker.acceptWorkletTime(value),
    )
  } catch (error) {
    disconnectGraph()
    await closeAudioContextSafely(context)
    throw new Error(`Audio processing could not start. ${formatAudioError(error)}`, { cause: error })
  }

  const target = stretchNode
  const limiter = limiterNode
  const eq = pocketEq
  const gain = sourceGain
  if (!target || !limiter || !eq || !gain || !tracker) {
    disconnectGraph()
    await closeAudioContextSafely(context)
    throw new Error('Audio processing could not start.')
  }

  let isDisposed = false
  let isPlaying = false
  let playbackRate = 1
  let frozenPosition = 0
  let loopRegion: { startSeconds: number; endSeconds: number } | null = null
  let activeState: StretchSegmentState | null = null
  let errorHandler: ((error: unknown) => void) | null = null

  const loopScheduleFields = (): { loopStart: number; loopEnd: number } => ({
    loopStart: loopRegion ? loopRegion.startSeconds : 0,
    loopEnd: loopRegion ? loopRegion.endSeconds : 0,
  })

  const withLoopWrap = (positionSeconds: number): number => (
    loopRegion
      ? wrapSourceTime(positionSeconds, loopRegion.startSeconds, loopRegion.endSeconds)
      : positionSeconds
  )

  const reportError = (error: unknown): void => {
    if (!isDisposed) errorHandler?.(error)
  }

  const schedulerTarget: StretchSchedulerTarget = {
    schedule(change: Record<string, unknown>) {
      tracker.noteScheduleDispatched()
      return target.schedule(change)
    },
  }
  const scheduler = new SafeStretchScheduler({
    now: () => context.currentTime,
    target: schedulerTarget,
    onError: reportError,
  })
  const pumpTimer = window.setInterval(
    () => scheduler.pump(),
    STRETCH_PUMP_INTERVAL_MS,
  )

  const handleStateChange = (): void => {
    if (!isDisposed && context.state === 'closed') {
      reportError(new Error('The audio context was closed.'))
    }
  }
  context.addEventListener('statechange', handleStateChange)

  const ensureContextRunning = async (): Promise<void> => {
    if (isDisposed) throw new Error('The transport has been disposed.')
    if (context.state !== 'running') await context.resume()
  }

  const waitForAudibleOutput = async (outputTime: number): Promise<void> => {
    if (isDisposed) return
    const audibleAt = outputTime + contextLatencySeconds()
    const remainingMs = Math.max(
      0,
      Math.ceil((audibleAt - context.currentTime) * MILLISECONDS_PER_SECOND),
    )
    if (remainingMs <= 0) return
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, remainingMs)
    })
  }

  const readSourceTime = (): number => {
    if (isDisposed || !isPlaying) return frozenPosition
    const tracked = tracker.getAudibleSourceTime(context.currentTime)
    const position = Number.isFinite(tracked)
      ? tracked
      : projectedSourceTime(activeState, context.currentTime)
    return withLoopWrap(position)
  }

  const engine: PracticeTransportEngine = {
    mode: 'default',
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      const position = withLoopWrap(Math.max(0, positionSeconds))
      const handle = scheduler.enqueue({
        active: true,
        input: position,
        rate: playbackRate,
        ...loopScheduleFields(),
      })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      frozenPosition = position
      isPlaying = true
    },
    async resume(): Promise<void> {
      await ensureContextRunning()
      const handle = scheduler.enqueue(
        loopRegion
          ? { active: true, input: frozenPosition, rate: playbackRate, ...loopScheduleFields() }
          : { active: true, rate: playbackRate, ...loopScheduleFields() },
      )
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      isPlaying = true
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const handle = scheduler.enqueue({ active: false, rate: playbackRate, ...loopScheduleFields() })
      const state = await handle.committed
      if (isDisposed) return frozenPosition
      activeState = state
      const pausedPosition = loopRegion ? withLoopWrap(state.input) : Math.max(0, state.input)
      tracker.setSegment({ ...state, input: pausedPosition })
      await waitForAudibleOutput(state.output)
      if (isDisposed) return frozenPosition
      frozenPosition = pausedPosition
      isPlaying = false
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      const handle = scheduler.enqueue({ active: false, input: position, rate: playbackRate, ...loopScheduleFields() })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      await waitForAudibleOutput(state.output)
      frozenPosition = position
      isPlaying = false
    },
    async seek(positionSeconds: number): Promise<void> {
      // Seeks always land on the exact requested Source Time; callers clear native loop
      // bounds first when moving outside the loop so worklet loop fields cannot fold it.
      const position = Math.max(0, positionSeconds)
      const handle = isPlaying
        ? scheduler.enqueue({ input: position, rate: playbackRate, ...loopScheduleFields() })
        : scheduler.enqueue({ active: false, input: position, rate: playbackRate, ...loopScheduleFields() })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      frozenPosition = position
    },
    async setPlaybackSpeed(rate: number): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      assertPositivePlaybackSpeed(rate)
      if (rate === playbackRate) return
      playbackRate = rate
      if (!isPlaying) return
      const handle = scheduler.enqueue({ rate, ...loopScheduleFields() })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
    },
    async setPocketEq(settings: PocketEqSettings): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      eq.apply(settings)
    },
    async setLoopRegion(region: { startSeconds: number; endSeconds: number } | null): Promise<void> {
      if (isDisposed) return
      const currentAudiblePosition = isPlaying ? readSourceTime() : 0
      const nextRegion = region && region.endSeconds - region.startSeconds >= LOOP_MIN_SOURCE_SPAN_SECONDS
        ? { startSeconds: region.startSeconds, endSeconds: region.endSeconds }
        : null
      loopRegion = nextRegion
      if (!isPlaying) {
        if (activeState) {
          activeState = { ...activeState, ...loopScheduleFields() }
          tracker.setSegment(activeState)
        }
        return
      }
      // Explicitly anchor at the audible position so span edits after wraps never inherit
      // main-thread unwrapped drift or offset the tracker from worklet reports.
      const anchoredInput = nextRegion
        ? wrapSourceTime(currentAudiblePosition, nextRegion.startSeconds, nextRegion.endSeconds)
        : currentAudiblePosition
      const handle = scheduler.enqueue({
        input: anchoredInput,
        rate: playbackRate,
        ...loopScheduleFields(),
      })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      frozenPosition = anchoredInput
      tracker.setSegment(state)
    },
    getSourceTime: readSourceTime,
    setErrorHandler(handler: (error: unknown) => void): void {
      errorHandler = handler
    },
    dispose(): void {
      if (isDisposed) return
      isDisposed = true
      window.clearInterval(pumpTimer)
      context.removeEventListener('statechange', handleStateChange)
      scheduler.dispose()
      tracker.clear()
      disconnectGraph()
      void closeAudioContextSafely(context)
    },
  }

  function projectedSourceTime(state: StretchSegmentState | null, contextTime: number): number {
    if (!state) return frozenPosition
    if (!state.active) return state.input
    const audibleGraphTime = contextTime - contextLatencySeconds()
    return state.input + Math.max(0, audibleGraphTime - state.output) * state.rate
  }

  return engine
}
