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
import type { PracticeTransportEngine } from '~/lib/practice-transport'
import {
  AUDIO_CONTEXT_SAMPLE_RATE,
  LIMITER_CEILING,
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  MILLISECONDS_PER_SECOND,
  POST_STRETCH_INSERT_GAIN,
  SOURCE_GAIN,
} from './audio-output-constants'

export {
  LIMITER_CEILING,
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  SOURCE_GAIN,
}
export const STRETCH_UPDATE_INTERVAL_SECONDS = 0.02
export const STRETCH_PUMP_INTERVAL_MS = 10

export interface SignalsmithEngineOptions {
  audioUrl: string
  projectId: string
  limiterWorkletUrl: string
}

export async function createSignalsmithEngine(
  options: SignalsmithEngineOptions,
): Promise<PracticeTransportEngine> {
  if (typeof window === 'undefined' || !window.AudioContext && !('webkitAudioContext' in window)) {
    throw new Error('Web Audio is not supported in this browser.')
  }
  if (typeof AudioWorkletNode === 'undefined') {
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  const response = await fetch(options.audioUrl)
  if (!response.ok) {
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }

  const decoded = decodeNormalizedMonoWav(await response.arrayBuffer())
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  const contextConstructor = (window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext
  const context = new contextConstructor({
    sampleRate: AUDIO_CONTEXT_SAMPLE_RATE,
    latencyHint: 'interactive',
  })

  if (!context.audioWorklet) {
    await safeClose(context)
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  let stretchNode: SignalsmithStretchNode | null = null
  let limiterNode: AudioWorkletNode | null = null
  let postStretchInsert: GainNode | null = null
  let sourceGain: GainNode | null = null

  const contextLatencySeconds = (): number => {
    const outputLatency = (context as AudioContext & { outputLatency?: number }).outputLatency
    if (typeof outputLatency === 'number' && Number.isFinite(outputLatency) && outputLatency > 0) {
      return outputLatency
    }
    return Number.isFinite(context.baseLatency) && context.baseLatency > 0
      ? context.baseLatency
      : 0
  }

  const disconnectGraph = (): void => {
    for (const node of [stretchNode, postStretchInsert, sourceGain, limiterNode]) {
      if (!node) continue
      try {
        node.disconnect()
      } catch {
        // A disconnected or already closed node needs no further cleanup.
      }
    }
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
    postStretchInsert = context.createGain()
    postStretchInsert.gain.value = POST_STRETCH_INSERT_GAIN
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN

    // Post-stretch insert point for a future Pocket EQ chain. It stays
    // downstream of stretch and upstream of source gain and the limiter.
    stretchNode.connect(postStretchInsert)
    postStretchInsert.connect(sourceGain)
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
    const initializedTracker = new StretchTimeTracker({
      getContextTime: () => context.currentTime,
      getContextOutputLatencySeconds: contextLatencySeconds,
      engineLatencySeconds: reportedLatency,
    })
    tracker = initializedTracker
    await stretchNode.setUpdateInterval(
      STRETCH_UPDATE_INTERVAL_SECONDS,
      (value: number) => initializedTracker.acceptWorkletTime(value),
    )
  } catch (error) {
    disconnectGraph()
    await safeClose(context)
    throw new Error(`Audio processing could not start. ${errorMessage(error)}`, { cause: error })
  }

  const target = stretchNode
  const limiter = limiterNode
  const insert = postStretchInsert
  const gain = sourceGain
  if (!target || !limiter || !insert || !gain || !tracker) {
    disconnectGraph()
    await safeClose(context)
    throw new Error('Audio processing could not start.')
  }

  let isDisposed = false
  let isPlaying = false
  let playbackRate = 1
  let frozenPosition = 0
  let activeState: StretchSegmentState | null = null
  let errorHandler: ((error: unknown) => void) | null = null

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

  const engine: PracticeTransportEngine = {
    mode: 'default',
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      const position = Math.max(0, positionSeconds)
      const handle = scheduler.enqueue({
        active: true,
        input: position,
        rate: playbackRate,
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
      const handle = scheduler.enqueue({ active: true, rate: playbackRate })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      isPlaying = true
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const handle = scheduler.enqueue({ active: false, rate: playbackRate })
      const state = await handle.committed
      if (isDisposed) return frozenPosition
      activeState = state
      tracker.setSegment(state)
      await waitForAudibleOutput(state.output)
      if (isDisposed) return frozenPosition
      frozenPosition = Math.max(0, state.input)
      isPlaying = false
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      const handle = scheduler.enqueue({ active: false, input: position, rate: playbackRate })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      await waitForAudibleOutput(state.output)
      frozenPosition = position
      isPlaying = false
    },
    async seek(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      const handle = isPlaying
        ? scheduler.enqueue({ input: position, rate: playbackRate })
        : scheduler.enqueue({ active: false, input: position, rate: playbackRate })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      frozenPosition = position
    },
    async setPlaybackSpeed(rate: number): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Playback speed must be positive.')
      }
      if (rate === playbackRate) return
      playbackRate = rate
      if (!isPlaying) return
      const handle = scheduler.enqueue({ rate })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
    },
    getSourceTime(): number {
      if (isDisposed || !isPlaying) return frozenPosition
      const tracked = tracker.getAudibleSourceTime(context.currentTime)
      if (Number.isFinite(tracked)) return tracked
      return projectedSourceTime(activeState, context.currentTime)
    },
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
      void safeClose(context)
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

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Unknown audio error.'
}

async function safeClose(context: AudioContext): Promise<void> {
  try {
    if (context.state !== 'closed') await context.close()
  } catch {
    // Closing an already interrupted context is harmless during failure cleanup.
  }
}
