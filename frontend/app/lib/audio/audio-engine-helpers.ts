import { AUDIO_CONTEXT_SAMPLE_RATE } from './audio-output-constants'

export interface AudioEngineOptions {
  audioUrl: string
  projectId: string
  limiterWorkletUrl: string
}

export function createInteractiveAudioContext(): AudioContext {
  if (typeof window === 'undefined') {
    throw new Error('Web Audio is not supported in this browser.')
  }
  const contextConstructor = (window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as
    typeof AudioContext | undefined
  if (!contextConstructor) {
    throw new Error('Web Audio is not supported in this browser.')
  }
  return new contextConstructor({
    sampleRate: AUDIO_CONTEXT_SAMPLE_RATE,
    latencyHint: 'interactive',
  })
}

export function readContextOutputLatencySeconds(context: AudioContext): number {
  const outputLatency = (context as AudioContext & { outputLatency?: number }).outputLatency
  if (typeof outputLatency === 'number' && Number.isFinite(outputLatency) && outputLatency > 0) {
    return outputLatency
  }
  return Number.isFinite(context.baseLatency) && context.baseLatency > 0
    ? context.baseLatency
    : 0
}

export function disconnectAudioNode(node: AudioNode | null): void {
  if (!node) return
  try {
    node.disconnect()
  } catch {
    // A disconnected or already closed node needs no further cleanup.
  }
}

export async function closeAudioContextSafely(context: AudioContext): Promise<void> {
  try {
    if (context.state !== 'closed') await context.close()
  } catch {
    // Closing an already interrupted context is harmless during failure cleanup.
  }
}

export function formatAudioError(error: unknown, fallback = 'Unknown audio error.'): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function assertPositivePlaybackSpeed(rate: number): void {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error('Playback speed must be positive.')
  }
}
