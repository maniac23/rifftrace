import { describe, expect, it, vi } from 'vitest'
import { createCompatibilityEngine } from '~/lib/audio/compatibility-engine'
import type { PracticeTransportEngine } from '~/lib/practice-transport'

function makeEngine(
  notice: string,
): PracticeTransportEngine {
  return {
    mode: 'compatibility',
    compatibilityNotice: notice,
    start: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
    pause: vi.fn(async () => 0),
    stop: vi.fn(async () => undefined),
    seek: vi.fn(async () => undefined),
    setPlaybackSpeed: vi.fn(async () => undefined),
    setPocketEq: vi.fn(async () => undefined),
    getSourceTime: vi.fn(() => 0),
    dispose: vi.fn(),
  }
}

const baseOptions = {
  audioUrl: 'http://example.test/audio',
  projectId: 'project-1',
  limiterWorkletUrl: 'http://example.test/worklets/safety-limiter.js',
}

describe('createCompatibilityEngine', () => {
  it('selects the SoundTouchJS worklet engine when it is available', async () => {
    const soundTouch = makeEngine('Compatibility mode: using the SoundTouchJS audio worklet.')
    const media = makeEngine('Compatibility mode: using browser pitch-preserved media playback.')
    const createSoundTouchEngine = vi.fn(async () => soundTouch)
    const createMediaElementEngine = vi.fn(async () => media)

    const engine = await createCompatibilityEngine({
      ...baseOptions,
      createSoundTouchEngine,
      createMediaElementEngine,
    })

    expect(engine).toBe(soundTouch)
    expect(createSoundTouchEngine).toHaveBeenCalledWith(baseOptions)
    expect(createMediaElementEngine).not.toHaveBeenCalled()
    expect(soundTouch.createFallbackEngine).toBeTypeOf('function')
  })

  it('selects HTML media playback with pitch preservation when the worklet cannot start', async () => {
    const media = makeEngine('Compatibility mode: using browser pitch-preserved media playback.')
    const createSoundTouchEngine = vi.fn(async () => {
      throw new Error('AudioWorklet is not supported in this browser.')
    })
    const createMediaElementEngine = vi.fn(async () => media)

    const engine = await createCompatibilityEngine({
      ...baseOptions,
      createSoundTouchEngine,
      createMediaElementEngine,
    })

    expect(engine).toBe(media)
    expect(createMediaElementEngine).toHaveBeenCalledWith(baseOptions)
  })

  it('fails with both compatibility errors when neither fallback engine can start', async () => {
    await expect(
      createCompatibilityEngine({
        ...baseOptions,
        createSoundTouchEngine: async () => {
          throw new Error('SoundTouch unavailable.')
        },
        createMediaElementEngine: async () => {
          throw new Error('Media unavailable.')
        },
      }),
    ).rejects.toThrow(/SoundTouch unavailable.*Media unavailable/)
  })
})
