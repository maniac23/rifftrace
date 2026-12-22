import type { PracticeTransportEngine } from '~/lib/practice-transport'
import {
  AUDIO_CONTEXT_SAMPLE_RATE,
  POST_STRETCH_INSERT_GAIN,
  SOURCE_GAIN,
} from './audio-output-constants'
import { computeWaveformPeaks, decodeNormalizedMonoWav } from './pcm-wav'

export const MEDIA_COMPATIBILITY_NOTICE =
  'Compatibility mode: using browser pitch-preserved media playback.'

const MEDIA_HAVE_METADATA = 1
const MEDIA_READY_TIMEOUT_MS = 5000
const MEDIA_SEEK_TIMEOUT_MS = 500
const MEDIA_SEEK_EPSILON_SECONDS = 0.001
const MEDIA_RESYNC_THRESHOLD_SECONDS = 0.15
const WEBKIT_PRESERVES_PITCH_KEY = 'webkitPreservesPitch'
const MOZ_PRESERVES_PITCH_KEY = 'mozPreservesPitch'

type PitchPreservingAudioElement = HTMLAudioElement
type PitchPreservingCapabilities = HTMLAudioElement & Record<string, unknown>

export interface MediaElementEngineOptions {
  audioUrl: string
  projectId: string
  limiterWorkletUrl: string
}

export async function createMediaElementEngine(
  options: MediaElementEngineOptions,
): Promise<PracticeTransportEngine> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('HTML media playback is not supported in this browser.')
  }
  const contextConstructor = (window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
    typeof AudioContext | undefined
  if (!contextConstructor) {
    throw new Error('Web Audio is not supported in this browser.')
  }

  const response = await fetch(options.audioUrl)
  if (!response.ok) {
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }
  const decoded = decodeNormalizedMonoWav(await response.arrayBuffer())
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  const audio = document.createElement('audio') as PitchPreservingAudioElement
  const canPreservePitch = validatePitchPreservationSupport(audio)
  if (!canPreservePitch) {
    throw new Error('This browser cannot preserve pitch during slow playback.')
  }
  ensurePitchPreservation(audio)
  audio.preload = 'auto'
  audio.crossOrigin = 'anonymous'
  audio.src = options.audioUrl

  const context = new contextConstructor({
    sampleRate: AUDIO_CONTEXT_SAMPLE_RATE,
    latencyHint: 'interactive',
  })

  let mediaSource: MediaElementAudioSourceNode | null = null
  let postStretchInsert: GainNode | null = null
  let sourceGain: GainNode | null = null
  let limiterNode: AudioWorkletNode | null = null
  let errorHandler: ((error: unknown) => void) | null = null
  let isDisposed = false
  let isPlaying = false
  let playbackRate = 1
  let frozenPosition = 0
  let anchorSource = 0
  let anchorContext = 0
  let lastRawMediaTime = 0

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
    disconnectNode(mediaSource)
    disconnectNode(postStretchInsert)
    disconnectNode(sourceGain)
    disconnectNode(limiterNode)
  }

  const reportError = (error: unknown): void => {
    if (!isDisposed) errorHandler?.(error)
  }

  const handleAudioError = (): void => {
    reportError(new Error('The compatibility audio element could not play the source.'))
  }
  const handleStateChange = (): void => {
    if (!isDisposed && context.state === 'closed') {
      reportError(new Error('The compatibility audio context was closed.'))
    }
  }
  audio.addEventListener('error', handleAudioError)
  context.addEventListener('statechange', handleStateChange)

  try {
    await waitForMediaMetadata(audio)
    mediaSource = context.createMediaElementSource(audio)
    postStretchInsert = context.createGain()
    postStretchInsert.gain.value = POST_STRETCH_INSERT_GAIN
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN
    if (typeof AudioWorkletNode !== 'undefined' && context.audioWorklet) {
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
    }
    mediaSource.connect(postStretchInsert)
    postStretchInsert.connect(sourceGain)
    if (limiterNode) {
      sourceGain.connect(limiterNode)
      limiterNode.connect(context.destination)
    } else {
      sourceGain.connect(context.destination)
    }
  } catch (error) {
    audio.removeEventListener('error', handleAudioError)
    context.removeEventListener('statechange', handleStateChange)
    audio.removeAttribute('src')
    disconnectGraph()
    await safeClose(context)
    throw new Error(`Compatibility audio could not start. ${errorMessage(error)}`, { cause: error })
  }

  const ensureContextRunning = async (): Promise<void> => {
    if (isDisposed) throw new Error('The transport has been disposed.')
    if (context.state !== 'running') await context.resume()
  }

  const resetAnchor = (sourceSeconds: number): void => {
    anchorSource = sourceSeconds
    anchorContext = context.currentTime
    lastRawMediaTime = audio.currentTime
  }

  const getCurrentSourceTime = (): number => {
    if (isDisposed || !isPlaying) return frozenPosition
    const now = context.currentTime
    const raw = audio.currentTime
    const projected = anchorSource + Math.max(0, now - anchorContext) * playbackRate
    if (
      Math.abs(raw - projected) > MEDIA_RESYNC_THRESHOLD_SECONDS
      || raw < lastRawMediaTime - MEDIA_RESYNC_THRESHOLD_SECONDS
    ) {
      anchorSource = raw
      anchorContext = now
    }
    lastRawMediaTime = raw
    const latency = contextLatencySeconds()
    const elapsed = Math.max(0, now - anchorContext - latency)
    return Math.max(0, anchorSource + elapsed * playbackRate)
  }

  const setMediaPosition = async (position: number): Promise<void> => {
    if (Math.abs(audio.currentTime - position) <= MEDIA_SEEK_EPSILON_SECONDS) {
      audio.currentTime = position
      return
    }
    await new Promise<void>((resolve) => {
      let isSettled = false
      const finish = (): void => {
        if (isSettled) return
        isSettled = true
        window.clearTimeout(timeout)
        audio.removeEventListener('seeked', finish)
        resolve()
      }
      const timeout = window.setTimeout(finish, MEDIA_SEEK_TIMEOUT_MS)
      audio.addEventListener('seeked', finish)
      try {
        audio.currentTime = position
      } catch {
        finish()
      }
    })
  }

  const engine: PracticeTransportEngine = {
    mode: 'compatibility',
    compatibilityNotice: MEDIA_COMPATIBILITY_NOTICE,
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await ensureContextRunning()
      if (isDisposed) return
      const position = Math.max(0, positionSeconds)
      ensurePitchPreservation(audio)
      audio.playbackRate = playbackRate
      await setMediaPosition(position)
      if (isDisposed) return
      await audio.play()
      if (isDisposed) return
      frozenPosition = position
      isPlaying = true
      resetAnchor(position)
    },
    async resume(): Promise<void> {
      await ensureContextRunning()
      if (isDisposed) return
      ensurePitchPreservation(audio)
      audio.playbackRate = playbackRate
      await setMediaPosition(frozenPosition)
      if (isDisposed) return
      await audio.play()
      if (isDisposed) return
      isPlaying = true
      resetAnchor(frozenPosition)
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const position = getCurrentSourceTime()
      audio.pause()
      isPlaying = false
      frozenPosition = position
      try {
        audio.currentTime = position
      } catch {
        // The media element may reject seeking before metadata is ready.
      }
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      audio.pause()
      isPlaying = false
      frozenPosition = Math.max(0, positionSeconds)
      try {
        audio.currentTime = frozenPosition
      } catch {
        // The media element may reject seeking before metadata is ready.
      }
    },
    async seek(positionSeconds: number): Promise<void> {
      const position = Math.max(0, positionSeconds)
      await setMediaPosition(position)
      frozenPosition = position
      if (isPlaying) resetAnchor(position)
      else lastRawMediaTime = audio.currentTime
    },
    async setPlaybackSpeed(rate: number): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Playback speed must be positive.')
      }
      if (rate === playbackRate) return
      ensurePitchPreservation(audio)
      const current = isPlaying ? getCurrentSourceTime() : frozenPosition
      playbackRate = rate
      audio.playbackRate = rate
      if (isPlaying) resetAnchor(current)
    },
    getSourceTime(): number {
      return getCurrentSourceTime()
    },
    setErrorHandler(handler: (error: unknown) => void): void {
      errorHandler = handler
    },
    dispose(): void {
      if (isDisposed) return
      isDisposed = true
      isPlaying = false
      audio.pause()
      audio.removeEventListener('error', handleAudioError)
      context.removeEventListener('statechange', handleStateChange)
      audio.removeAttribute('src')
      try {
        audio.load()
      } catch {
        // Releasing the media source is best-effort.
      }
      disconnectGraph()
      void safeClose(context)
    },
  }

  return engine
}

function validatePitchPreservationSupport(audio: PitchPreservingAudioElement): boolean {
  const capabilities = audio as PitchPreservingCapabilities
  return 'preservesPitch' in capabilities
    || WEBKIT_PRESERVES_PITCH_KEY in capabilities
    || MOZ_PRESERVES_PITCH_KEY in capabilities
}

function ensurePitchPreservation(audio: PitchPreservingAudioElement): void {
  const capabilities = audio as PitchPreservingCapabilities
  if (!validatePitchPreservationSupport(audio)) {
    throw new Error('This browser cannot preserve pitch during slow playback.')
  }
  audio.preservesPitch = true
  if (WEBKIT_PRESERVES_PITCH_KEY in capabilities) capabilities[WEBKIT_PRESERVES_PITCH_KEY] = true
  if (MOZ_PRESERVES_PITCH_KEY in capabilities) capabilities[MOZ_PRESERVES_PITCH_KEY] = true
}

async function waitForMediaMetadata(audio: HTMLAudioElement): Promise<void> {
  if (audio.readyState >= MEDIA_HAVE_METADATA) return
  await new Promise<void>((resolve, reject) => {
    let isSettled = false
    const cleanup = (): void => {
      window.clearTimeout(timeout)
      audio.removeEventListener('loadedmetadata', handleLoaded)
      audio.removeEventListener('error', handleError)
    }
    const handleLoaded = (): void => {
      if (isSettled) return
      isSettled = true
      cleanup()
      resolve()
    }
    const handleError = (): void => {
      if (isSettled) return
      isSettled = true
      cleanup()
      reject(new Error('The compatibility audio element could not load the source.'))
    }
    const timeout = window.setTimeout(() => {
      if (isSettled) return
      isSettled = true
      cleanup()
      reject(new Error('Timed out loading compatibility audio.'))
    }, MEDIA_READY_TIMEOUT_MS)
    audio.addEventListener('loadedmetadata', handleLoaded)
    audio.addEventListener('error', handleError)
    audio.load()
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
