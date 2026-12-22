import type { PracticeTransportEngine } from '~/lib/practice-transport'

export interface CompatibilityAudioOptions {
  audioUrl: string
  projectId: string
  limiterWorkletUrl: string
}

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
    return await soundTouchFactory(audioOptions)
  } catch (error) {
    soundTouchError = error
  }

  try {
    return await mediaFactory(audioOptions)
  } catch (mediaError) {
    throw new Error(
      `Compatibility audio could not start. ${errorMessage(soundTouchError)} ${errorMessage(mediaError)}`,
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

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Unknown compatibility audio error.'
}
