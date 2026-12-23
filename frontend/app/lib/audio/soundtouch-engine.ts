import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import soundtouchProcessorUrl from '@soundtouchjs/audio-worklet/processor?url'
import type { PracticeTransportEngine } from '~/lib/practice-transport'
import { apiFetch } from '~/lib/local-api'
import {
  assertPositivePlaybackSpeed,
  type AudioEngineOptions,
  closeAudioContextSafely,
  createInteractiveAudioContext,
  disconnectAudioNode,
  formatAudioError,
  readContextOutputLatencySeconds,
} from './audio-engine-helpers'
import { SOURCE_GAIN } from './audio-output-constants'
import { computeWaveformPeaks, decodeNormalizedMonoWav } from './pcm-wav'
import { createPocketEqChain, type PocketEqSettings } from './pocket-eq'

export const SOUNDTOUCH_COMPATIBILITY_NOTICE =
  'Compatibility mode: using the SoundTouchJS audio worklet.'
export const SOUNDTOUCH_INITIAL_LATENCY_SECONDS = 0.13

export type SoundTouchEngineOptions = AudioEngineOptions

interface PlaybackTimeline {
  sourceSeconds: number
  audibleGraphStart: number
  rate: number
}

export async function createSoundTouchEngine(
  options: SoundTouchEngineOptions,
): Promise<PracticeTransportEngine> {
  const context = createInteractiveAudioContext()
  if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    await closeAudioContextSafely(context)
    throw new Error('AudioWorklet is not supported in this browser.')
  }

  const response = await apiFetch(options.audioUrl)
  if (!response.ok) {
    await closeAudioContextSafely(context)
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }
  const decoded = decodeNormalizedMonoWav(await response.arrayBuffer())
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  let sourceNode: AudioBufferSourceNode | null = null
  let soundTouchNode: SoundTouchNode | null = null
  let pocketEq: ReturnType<typeof createPocketEqChain> | null = null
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

  const contextLatencySeconds = (): number => readContextOutputLatencySeconds(context)

  const disconnectGraph = (): void => {
    disconnectAudioNode(sourceNode)
    disconnectAudioNode(soundTouchNode)
    pocketEq?.disconnect()
    disconnectAudioNode(sourceGain)
    disconnectAudioNode(limiterNode)
  }

  const disposeSource = (): void => {
    if (!sourceNode) return
    try {
      sourceNode.stop()
    } catch {
      // A source that has not started or already ended cannot always stop.
    }
    disconnectAudioNode(sourceNode)
    sourceNode = null
  }

  const clearPlayback = (position: number): void => {
    disposeSource()
    disconnectAudioNode(soundTouchNode)
    soundTouchNode = null
    timeline = null
    previousTimeline = null
    frozenPosition = position
    isPlaying = false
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
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN
    pocketEq = createPocketEqChain(context)
    pocketEq.setOutput(sourceGain)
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
    await closeAudioContextSafely(context)
    throw new Error(`Compatibility audio could not start. ${formatAudioError(error)}`, { cause: error })
  }

  const eq = pocketEq
  const gain = sourceGain
  const audioBuffer = buffer
  if (!eq || !gain || !audioBuffer) {
    disconnectGraph()
    await closeAudioContextSafely(context)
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
    eq.setInput(next)
    next.addEventListener('processorerror', () => {
      if (next === soundTouchNode) reportError(new Error('The SoundTouch audio worklet failed.'))
    })
    soundTouchNode = next
    disconnectAudioNode(previous)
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
      clearPlayback(position)
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      clearPlayback(Math.max(0, positionSeconds))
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
      assertPositivePlaybackSpeed(rate)
      if (rate === playbackRate) return
      const oldRate = playbackRate
      const current = isPlaying ? timelineSourceAt(context.currentTime) : frozenPosition
      playbackRate = rate
      if (!isPlaying || !sourceNode || !soundTouchNode) return
      const now = context.currentTime
      const nowAudibleGraph = now - contextLatencySeconds()
      sourceNode.playbackRate.setValueAtTime(rate, now)
      soundTouchNode.playbackRate.setValueAtTime(rate, now)
      previousTimeline = timeline
      timeline = {
        sourceSeconds: current + SOUNDTOUCH_INITIAL_LATENCY_SECONDS * oldRate,
        audibleGraphStart: nowAudibleGraph + SOUNDTOUCH_INITIAL_LATENCY_SECONDS,
        rate,
      }
    },
    async setPocketEq(settings: PocketEqSettings): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      eq.apply(settings)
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
      void closeAudioContextSafely(context)
    },
  }

  return engine
}
