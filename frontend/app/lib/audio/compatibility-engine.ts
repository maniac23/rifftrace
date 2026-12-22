import type { PracticeTransportEngine } from '~/lib/practice-transport'
import { formatAudioError, type AudioEngineOptions } from './audio-engine-helpers'

export type CompatibilityAudioOptions = AudioEngineOptions

export type CompatibilityEngineFactory = (
  options: CompatibilityAudioOptions,
) => Promise<PracticeTransportEngine>

export interface CompatibilityEngineSelectionOptions extends CompatibilityAudioOptions {
  createSoundTouchEngine?: CompatibilityEngineFactory
  createMediaElementEngine?: CompatibilityEngineFactory
}

export async function createCompatibilityEngine(
  options: CompatibilityEngineSelectionOptions,
): Promise<PracticeTransportEngine> {
  const soundTouchFactory = options.createSoundTouchEngine ?? defaultCreateSoundTouchEngine
  const mediaFactory = options.createMediaElementEngine ?? defaultCreateMediaElementEngine
  const audioOptions: CompatibilityAudioOptions = {
    audioUrl: options.audioUrl,
    projectId: options.projectId,
    limiterWorkletUrl: options.limiterWorkletUrl,
  }

  let soundTouchError: unknown
  try {
    const engine = await soundTouchFactory(audioOptions)
    engine.createFallbackEngine = () => mediaFactory(audioOptions)
    return engine
  } catch (error) {
    soundTouchError = error
  }

  try {
    return await mediaFactory(audioOptions)
  } catch (mediaError) {
    throw new Error(
      `Compatibility audio could not start. ${formatAudioError(soundTouchError, 'Unknown compatibility audio error.')} ${formatAudioError(mediaError, 'Unknown compatibility audio error.')}`,
      { cause: mediaError },
    )
  }
}

async function defaultCreateSoundTouchEngine(
  options: CompatibilityAudioOptions,
): Promise<PracticeTransportEngine> {
  const { createSoundTouchEngine } = await import('./soundtouch-engine')
  return createSoundTouchEngine(options)
}

async function defaultCreateMediaElementEngine(
  options: CompatibilityAudioOptions,
): Promise<PracticeTransportEngine> {
  const { createMediaElementEngine } = await import('./media-element-engine')
  return createMediaElementEngine(options)
}
