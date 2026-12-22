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

export const SOURCE_GAIN = 0.85
export const LIMITER_CEILING = 0.98
export const LIMITER_LOOKAHEAD_MS = 5
export const LIMITER_RELEASE_MS = 20
export const STRETCH_UPDATE_INTERVAL_SECONDS = 0.02
export const STRETCH_PUMP_INTERVAL_MS = 10
const AUDIO_CONTEXT_SAMPLE_RATE = 44100
const MILLISECONDS_PER_SECOND = 1000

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
    for (const node of [stretchNode, sourceGain, limiterNode]) {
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
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN

    // Slice 1 connects the stretched signal directly to source gain. A future
    // Pocket EQ chain can be inserted on this edge without changing transport.
    stretchNode.connect(sourceGain)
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
  const gain = sourceGain
  if (!target || !limiter || !gain || !tracker) {
    disconnectGraph()
    await safeClose(context)
    throw new Error('Audio processing could not start.')
  }

  let isDisposed = false
  let isPlaying = false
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
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      const position = Math.max(0, positionSeconds)
      const handle = scheduler.enqueue({
        active: true,
        input: position,
        rate: 1,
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
      const handle = scheduler.enqueue({ active: true })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      isPlaying = true
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const handle = scheduler.enqueue({ active: false })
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
      const handle = scheduler.enqueue({ active: false, input: position })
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
        ? scheduler.enqueue({ input: position })
        : scheduler.enqueue({ active: false, input: position })
      const state = await handle.committed
      if (isDisposed) return
      activeState = state
      tracker.setSegment(state)
      frozenPosition = position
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
