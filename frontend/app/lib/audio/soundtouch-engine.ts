import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import soundtouchProcessorUrl from '@soundtouchjs/audio-worklet/processor?url'
import type { PracticeTransportEngine } from '~/lib/practice-transport'
import {
  AUDIO_CONTEXT_SAMPLE_RATE,
  POST_STRETCH_INSERT_GAIN,
  SOURCE_GAIN,
} from './audio-output-constants'
import { computeWaveformPeaks, decodeNormalizedMonoWav } from './pcm-wav'

export const SOUNDTOUCH_COMPATIBILITY_NOTICE =
  'Compatibility mode: using the SoundTouchJS audio worklet.'
export const SOUNDTOUCH_INITIAL_LATENCY_SECONDS = 0.13

export interface SoundTouchEngineOptions {
  audioUrl: string
  projectId: string
  limiterWorkletUrl: string
}

interface PlaybackTimeline {
  sourceSeconds: number
  audibleGraphStart: number
  rate: number
}

export async function createSoundTouchEngine(
  options: SoundTouchEngineOptions,
): Promise<PracticeTransportEngine> {
  const context = createCompatibilityAudioContext()
  if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    await safeClose(context)
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  const response = await fetch(options.audioUrl)
  if (!response.ok) {
    await safeClose(context)
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }
  const decoded = decodeNormalizedMonoWav(await response.arrayBuffer())
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  let sourceNode: AudioBufferSourceNode | null = null
  let soundTouchNode: SoundTouchNode | null = null
  let postStretchInsert: GainNode | null = null
  let sourceGain: GainNode | null = null
  let limiterNode: AudioWorkletNode | null = null
  let buffer: AudioBuffer
  let errorHandler: ((error: unknown) => void) | null = null
  let isDisposed = false
  let isPlaying = false
  let playbackRate = 1
  let frozenPosition = 0
  let timeline: PlaybackTimeline | null = null
  let previousTimeline: PlaybackTimeline | null = null

  const contextLatencySeconds = (): number => {
    const outputLatency = (context as AudioContext & { outputLatency?: number }).outputLatency
    if (typeof outputLatency === 'number' && Number.isFinite(outputLatency) && outputLatency > 0) {
      return outputLatency
    }
    return Number.isFinite(context.baseLatency) && context.baseLatency > 0
      ? context.baseLatency
      : 0
  }

  const disconnectNode = (node: AudioNode | null): void => {
    if (!node) return
    try {
      node.disconnect()
    } catch {
      // Already disconnected nodes need no further cleanup.
    }
  }

  const disconnectGraph = (): void => {
    disconnectNode(sourceNode)
    disconnectNode(soundTouchNode)
    disconnectNode(postStretchInsert)
    disconnectNode(sourceGain)
    disconnectNode(limiterNode)
  }

  const disposeSource = (): void => {
    if (!sourceNode) return
    try {
      sourceNode.stop()
    } catch {
      // A source that has not started or already ended cannot always stop.
    }
    disconnectNode(sourceNode)
    sourceNode = null
  }

  try {
    await SoundTouchNode.register(context, soundtouchProcessorUrl)
    try {
      await context.audioWorklet.addModule(options.limiterWorkletUrl)
      limiterNode = new AudioWorkletNode(context, 'rifftrace-safety-limiter', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
      })
    } catch {
      limiterNode = null
    }
    postStretchInsert = context.createGain()
    postStretchInsert.gain.value = POST_STRETCH_INSERT_GAIN
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN
    postStretchInsert.connect(sourceGain)
    if (limiterNode) {
      sourceGain.connect(limiterNode)
      limiterNode.connect(context.destination)
    } else {
      sourceGain.connect(context.destination)
    }
    buffer = context.createBuffer(1, decoded.samples.length, decoded.sampleRate)
    buffer.getChannelData(0).set(decoded.samples)
  } catch (error) {
    disconnectGraph()
    await safeClose(context)
    throw new Error(`Compatibility audio could not start. ${errorMessage(error)}`, { cause: error })
  }

  const insert = postStretchInsert
  const gain = sourceGain
  const audioBuffer = buffer
  if (!insert || !gain || !audioBuffer) {
    disconnectGraph()
    await safeClose(context)
    throw new Error('Compatibility audio could not start.')
  }

  const reportError = (error: unknown): void => {
    if (!isDisposed) errorHandler?.(error)
  }

  const replaceSoundTouchNode = (): SoundTouchNode => {
    const previous = soundTouchNode
    const next = new SoundTouchNode({ context, outputChannelCount: 1 })
    next.pitch.value = 1
    next.playbackRate.value = playbackRate
    next.connect(insert)
    next.addEventListener('processorerror', () => {
      if (next === soundTouchNode) reportError(new Error('The SoundTouch audio worklet failed.'))
    })
    soundTouchNode = next
    disconnectNode(previous)
    return next
  }

  const startSourceAt = (position: number): void => {
    disposeSource()
    const node = replaceSoundTouchNode()
    const source = context.createBufferSource()
    source.buffer = audioBuffer
    source.playbackRate.value = playbackRate
    source.connect(node)
    source.start(context.currentTime, position)
    sourceNode = source
    const audibleGraphStart = context.currentTime + SOUNDTOUCH_INITIAL_LATENCY_SECONDS
    previousTimeline = null
    timeline = { sourceSeconds: position, audibleGraphStart, rate: playbackRate }
  }

  const timelineSourceAt = (contextTime: number): number => {
    const audibleGraphTime = contextTime - contextLatencySeconds()
    if (!timeline) return frozenPosition
    const active = audibleGraphTime >= timeline.audibleGraphStart
      ? timeline
      : previousTimeline
    if (!active) return timeline.sourceSeconds
    const elapsed = Math.max(0, audibleGraphTime - active.audibleGraphStart)
    return active.sourceSeconds + elapsed * active.rate
  }

  const handleStateChange = (): void => {
    if (!isDisposed && context.state === 'closed') {
      reportError(new Error('The compatibility audio context was closed.'))
    }
  }
  context.addEventListener('statechange', handleStateChange)

  const ensureContextRunning = async (): Promise<void> => {
    if (isDisposed) throw new Error('The transport has been disposed.')
    if (context.state !== 'running') await context.resume()
  }

  const engine: PracticeTransportEngine = {
    mode: 'compatibility',
    compatibilityNotice: SOUNDTOUCH_COMPATIBILITY_NOTICE,
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      if (isDisposed) return
      const position = Math.max(0, positionSeconds)
      startSourceAt(position)
      frozenPosition = position
      isPlaying = true
    },
    async resume(): Promise<void> {
      await ensureContextRunning()
      if (isDisposed) return
      startSourceAt(frozenPosition)
      isPlaying = true
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const position = Math.max(0, timelineSourceAt(context.currentTime))
      disposeSource()
      soundTouchNode = null
      timeline = null
      previousTimeline = null
      frozenPosition = position
      isPlaying = false
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      disposeSource()
      disconnectNode(soundTouchNode)
      soundTouchNode = null
      timeline = null
      previousTimeline = null
      frozenPosition = Math.max(0, positionSeconds)
      isPlaying = false
    },
    async seek(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      if (isPlaying) {
        startSourceAt(position)
      } else {
        timeline = null
        previousTimeline = null
      }
      frozenPosition = position
    },
    async setPlaybackSpeed(rate: number): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Playback speed must be positive.')
      }
      if (rate === playbackRate) return
      const oldRate = playbackRate
      const current = isPlaying ? timelineSourceAt(context.currentTime) : frozenPosition
      playbackRate = rate
      if (!isPlaying || !sourceNode || !soundTouchNode) return
      const now = context.currentTime
      sourceNode.playbackRate.setValueAtTime(rate, now)
      soundTouchNode.playbackRate.setValueAtTime(rate, now)
      const transitionGraphStart = now + SOUNDTOUCH_INITIAL_LATENCY_SECONDS
      previousTimeline = timeline
      timeline = {
        sourceSeconds: current + SOUNDTOUCH_INITIAL_LATENCY_SECONDS * oldRate,
        audibleGraphStart: transitionGraphStart,
        rate,
      }
    },
    getSourceTime(): number {
      if (isDisposed || !isPlaying) return frozenPosition
      return Math.max(0, timelineSourceAt(context.currentTime))
    },
    setErrorHandler(handler: (error: unknown) => void): void {
      errorHandler = handler
      if (isDisposed) reportError(new Error('The compatibility audio engine is unavailable.'))
    },
    dispose(): void {
      if (isDisposed) return
      isDisposed = true
      disposeSource()
      context.removeEventListener('statechange', handleStateChange)
      disconnectGraph()
      void safeClose(context)
    },
  }

  return engine
}

function createCompatibilityAudioContext(): AudioContext {
  if (typeof window === 'undefined') {
    throw new Error('Web Audio is not supported in this browser.')
  }
  const constructor = (window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
    typeof AudioContext | undefined
  if (!constructor) {
    throw new Error('Web Audio is not supported in this browser.')
  }
  return new constructor({
    sampleRate: AUDIO_CONTEXT_SAMPLE_RATE,
    latencyHint: 'interactive',
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Unknown audio error.'
}

async function safeClose(context: AudioContext): Promise<void> {
  try {
    if (context.state !== 'closed') await context.close()
  } catch {
    // Closing an interrupted context is harmless during failure cleanup.
  }
}
