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

export const MEDIA_COMPATIBILITY_NOTICE =
  'Compatibility mode: using browser pitch-preserved media playback.'

const MEDIA_HAVE_METADATA = 1
const MEDIA_READY_TIMEOUT_MS = 5000
const MEDIA_SEEK_TIMEOUT_MS = 500
const MEDIA_SEEK_EPSILON_SECONDS = 0.001
const MEDIA_RESYNC_THRESHOLD_SECONDS = 0.15
const WEBKIT_PRESERVES_PITCH_KEY = 'webkitPreservesPitch'
const MOZ_PRESERVES_PITCH_KEY = 'mozPreservesPitch'

type PitchPreservationCapabilities = HTMLAudioElement & Record<string, unknown>

export type MediaElementEngineOptions = AudioEngineOptions

export async function createMediaElementEngine(
  options: MediaElementEngineOptions,
): Promise<PracticeTransportEngine> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('HTML media playback is not supported in this browser.')
  }
  const response = await apiFetch(options.audioUrl)
  if (!response.ok) {
    throw new Error(`The source audio could not be loaded (${response.status}).`)
  }
  const audioBytes = await response.arrayBuffer()
  const decoded = decodeNormalizedMonoWav(audioBytes)
  const peaks = computeWaveformPeaks(decoded.samples).maximum

  const audio = document.createElement('audio')
  ensurePitchPreservation(audio)
  audio.preload = 'auto'
  audio.crossOrigin = 'anonymous'
  const mediaObjectUrl = URL.createObjectURL(
    new Blob([audioBytes], { type: 'audio/wav' }),
  )
  audio.src = mediaObjectUrl

  const context = createInteractiveAudioContext()

  let mediaSource: MediaElementAudioSourceNode | null = null
  let pocketEq: ReturnType<typeof createPocketEqChain> | null = null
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

  const contextLatencySeconds = (): number => readContextOutputLatencySeconds(context)

  const disconnectGraph = (): void => {
    disconnectAudioNode(mediaSource)
    pocketEq?.disconnect()
    disconnectAudioNode(sourceGain)
    disconnectAudioNode(limiterNode)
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
    sourceGain = context.createGain()
    sourceGain.gain.value = SOURCE_GAIN
    pocketEq = createPocketEqChain(context)
    pocketEq.setOutput(sourceGain)
    pocketEq.setInput(mediaSource)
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
    URL.revokeObjectURL(mediaObjectUrl)
    disconnectGraph()
    await closeAudioContextSafely(context)
    throw new Error(`Compatibility audio could not start. ${formatAudioError(error)}`, { cause: error })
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

  const setMediaElementPosition = (position: number): void => {
    try {
      audio.currentTime = position
    } catch {
      // The media element may reject seeking before metadata is ready.
    }
  }

  const playFrom = async (positionSeconds: number): Promise<void> => {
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
  }

  const engine: PracticeTransportEngine = {
    mode: 'compatibility',
    compatibilityNotice: MEDIA_COMPATIBILITY_NOTICE,
    waveformPeaks: Array.from(peaks),
    async start(positionSeconds: number): Promise<void> {
      await playFrom(positionSeconds)
    },
    async resume(): Promise<void> {
      await playFrom(frozenPosition)
    },
    async pause(): Promise<number> {
      if (!isPlaying) return frozenPosition
      const position = getCurrentSourceTime()
      audio.pause()
      isPlaying = false
      frozenPosition = position
      setMediaElementPosition(position)
      return frozenPosition
    },
    async stop(positionSeconds: number): Promise<void> {
      audio.pause()
      isPlaying = false
      frozenPosition = Math.max(0, positionSeconds)
      setMediaElementPosition(frozenPosition)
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
      assertPositivePlaybackSpeed(rate)
      if (rate === playbackRate) return
      ensurePitchPreservation(audio)
      const current = isPlaying ? getCurrentSourceTime() : frozenPosition
      playbackRate = rate
      audio.playbackRate = rate
      if (isPlaying) resetAnchor(current)
    },
    async setPocketEq(settings: PocketEqSettings): Promise<void> {
      if (isDisposed) throw new Error('The transport has been disposed.')
      if (!pocketEq) throw new Error('Compatibility audio could not start.')
      pocketEq.apply(settings)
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
      URL.revokeObjectURL(mediaObjectUrl)
      try {
        audio.load()
      } catch {
        // Releasing the media source is best-effort.
      }
      disconnectGraph()
      void closeAudioContextSafely(context)
    },
  }

  return engine
}

function validatePitchPreservationSupport(audio: HTMLAudioElement): boolean {
  const capabilities = audio as PitchPreservationCapabilities
  return 'preservesPitch' in capabilities
    || WEBKIT_PRESERVES_PITCH_KEY in capabilities
    || MOZ_PRESERVES_PITCH_KEY in capabilities
}

function ensurePitchPreservation(audio: HTMLAudioElement): void {
  if (!validatePitchPreservationSupport(audio)) {
    throw new Error('This browser cannot preserve pitch during slow playback.')
  }
  const capabilities = audio as PitchPreservationCapabilities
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
