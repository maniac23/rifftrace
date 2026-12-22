import SignalsmithStretch from 'signalsmith-stretch'
import type { SignalsmithStretchNode } from 'signalsmith-stretch'
import {
  computeWaveformPeaks,
  decodeNormalizedMonoWav,
} from './pcm-wav'
import {
  SafeStretchScheduler,
  type StretchSegmentState,
} from './safe-stretch-scheduler'
import {
  audibleSourceTimeAt,
  type PracticeTransportEngine,
} from '~/lib/practice-transport'

export const SOURCE_GAIN = 0.85
export const LIMITER_CEILING = 0.98
export const LIMITER_LOOKAHEAD_MS = 5
export const LIMITER_RELEASE_MS = 20
export const STRETCH_UPDATE_INTERVAL_SECONDS = 0.02
export const STRETCH_PUMP_INTERVAL_MS = 10
const AUDIO_CONTEXT_SAMPLE_RATE = 44100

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

  let stretchNode: SignalsmithStretchNode
  let limiterNode: AudioWorkletNode
  let sourceGain: GainNode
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
  } catch (error) {
    await safeClose(context)
    throw new Error(`Audio processing could not start. ${errorMessage(error)}`, { cause: error })
  }

  // Pocket EQ extension point: three biquads belong after the stretch stage and
  // before source gain. Slice 1 leaves the bypassed direct path in place.
  const highPass = context.createBiquadFilter()
  const peaking = context.createBiquadFilter()
  const lowPass = context.createBiquadFilter()
  const pocketEqFilters = [highPass, peaking, lowPass]
  highPass.type = 'highpass'
  peaking.type = 'peaking'
  lowPass.type = 'lowpass'
  stretchNode.connect(sourceGain)
  sourceGain.connect(limiterNode)
  limiterNode.connect(context.destination)

  try {
    await stretchNode.addBuffers(
      [decoded.samples],
      [decoded.samples.buffer],
    )
  } catch (error) {
    disconnectGraph()
    await safeClose(context)
    throw new Error(`The source audio could not be prepared. ${errorMessage(error)}`, { cause: error })
  }

  let isDisposed = false
  let isPlaying = false
  let frozenPosition = 0
  let currentRate = 1
  let activeState: StretchSegmentState | null = null
  let stretchLatencySeconds = 0
  let workletInputTime = 0
  let workletUpdatedAtContextTime = 0
  let hasWorkletInputTime = false
  let errorHandler: ((error: unknown) => void) | null = null

  const reportError = (error: unknown): void => {
    if (!isDisposed) errorHandler?.(error)
  }

  const scheduler = new SafeStretchScheduler({
    now: () => context.currentTime,
    target: stretchNode,
    onError: reportError,
  })
  const pumpTimer = window.setInterval(
    () => scheduler.pump(),
    STRETCH_PUMP_INTERVAL_MS,
  )

  context.addEventListener('statechange', () => {
    if (!isDisposed && context.state === 'closed') {
      reportError(new Error('The audio context was closed.'))
    }
  })

  const syncLatency = async (): Promise<void> => {
    try {
      const latency = await stretchNode.latency()
      if (Number.isFinite(latency) && latency >= 0) stretchLatencySeconds = latency
    } catch (error) {
      reportError(error)
    }
  }
  await syncLatency()
  await stretchNode.setUpdateInterval(
    STRETCH_UPDATE_INTERVAL_SECONDS,
    (value: number) => {
      if (!Number.isFinite(value)) return
      workletInputTime = value
      workletUpdatedAtContextTime = context.currentTime
      hasWorkletInputTime = true
    },
  )

  const contextLatencySeconds = (): number => {
    const outputLatency = (context as AudioContext & { outputLatency?: number }).outputLatency
    if (typeof outputLatency === 'number' && Number.isFinite(outputLatency) && outputLatency > 0) {
      return outputLatency
    }
    return Number.isFinite(context.baseLatency) && context.baseLatency > 0
      ? context.baseLatency
      : 0
  }

  const projectedSourceTime = (state: StretchSegmentState): number => {
    if (!state.active) return state.input
    const audibleGraphTime = context.currentTime - contextLatencySeconds()
    return state.input + Math.max(0, audibleGraphTime - state.output) * state.rate
  }

  const ensureContextRunning = async (): Promise<void> => {
    if (isDisposed) throw new Error('The transport has been disposed.')
    if (context.state !== 'running') await context.resume()
  }

  const wire: PracticeTransportEngine = {
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      const handle = scheduler.enqueue({
        active: true,
        input: Math.max(0, positionSeconds),
        rate: currentRate,
      })
      const state = await handle.committed
      activeState = state
      frozenPosition = Math.max(0, positionSeconds)
      currentRate = state.rate
      isPlaying = true
      hasWorkletInputTime = false
    },
    async resume(): Promise<void> {
      await ensureContextRunning()
      const handle = scheduler.enqueue({ active: true, rate: currentRate })
      const state = await handle.committed
      activeState = state
      isPlaying = true
      hasWorkletInputTime = false
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const handle = scheduler.enqueue({ active: false })
      const state = await handle.committed
      activeState = state
      frozenPosition = Math.max(0, state.input)
      isPlaying = false
      hasWorkletInputTime = false
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      const handle = scheduler.enqueue({ active: false, input: position })
      const state = await handle.committed
      activeState = state
      frozenPosition = position
      isPlaying = false
      hasWorkletInputTime = false
    },
    async seek(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      if (!isPlaying) {
        const handle = scheduler.enqueue({ active: false, input: position })
        const state = await handle.committed
        activeState = state
        frozenPosition = position
        return
      }
      const handle = scheduler.enqueue({ input: position })
      const state = await handle.committed
      activeState = state
      frozenPosition = position
      hasWorkletInputTime = false
    },
    async setRate(rate: number): Promise<void> {
      if (!Number.isFinite(rate) || rate <= 0) throw new Error('Playback speed must be positive.')
      currentRate = rate
      if (!isPlaying) return
      const handle = scheduler.enqueue({ rate })
      const state = await handle.committed
      activeState = state
      hasWorkletInputTime = false
    },
    getSourceTime(): number {
      if (isDisposed) return frozenPosition
      if (!isPlaying) return frozenPosition
      const latency = contextLatencySeconds()
      const audibleGraphTime = context.currentTime - latency
      if (activeState && audibleGraphTime < activeState.output) {
        return activeState.input
      }
      if (hasWorkletInputTime && activeState && workletUpdatedAtContextTime >= activeState.output) {
        const source = audibleSourceTimeAt({
          engineInputTime: workletInputTime,
          engineLatencySeconds: stretchLatencySeconds,
          contextOutputLatencySeconds: latency,
          elapsedSinceEngineUpdateSeconds: context.currentTime - workletUpdatedAtContextTime,
          rate: currentRate,
        })
        if (Number.isFinite(source)) return source
      }
      return activeState ? projectedSourceTime(activeState) : frozenPosition
    },
    setErrorHandler(handler: (error: unknown) => void): void {
      errorHandler = handler
    },
    dispose(): void {
      if (isDisposed) return
      isDisposed = true
      window.clearInterval(pumpTimer)
      scheduler.dispose()
      disconnectGraph()
      void safeClose(context)
    },
  }

  function disconnectGraph(): void {
    for (const node of [stretchNode, ...pocketEqFilters, sourceGain, limiterNode]) {
      try {
        node.disconnect()
      } catch {
        // A disconnected or already closed node needs no further cleanup.
      }
    }
  }

  return wire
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
