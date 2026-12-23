import { describe, expect, it, vi } from 'vitest'
import {
  PracticeTransport,
  audibleSourceTimeAt,
  createPracticeTransport,
  type PracticeTransportEngine,
  type PracticeTransportEngineMode,
  type PracticeTransportSnapshot,
} from '~/lib/practice-transport'
import { PLAYBACK_SPEED_OPTIONS } from '~/lib/practice-speed'
import { LOOP_PLAYBACK_PHASE, wrapSourceTime } from '~/lib/practice-loop'
import type { PocketEqSettings } from '~/lib/audio/pocket-eq'

class FakeEngine implements PracticeTransportEngine {
  readonly waveformPeaks = [0.1, 0.8, 0.3]
  readonly mode: PracticeTransportEngineMode
  readonly compatibilityNotice?: string
  createFallbackEngine?: () => Promise<PracticeTransportEngine>
  position: number
  rate = 1
  isRunning = false
  isDisposed = false
  errorHandler: ((error: unknown) => void) | null = null
  readonly start = vi.fn(async (positionSeconds: number) => {
    this.position = positionSeconds
    this.isRunning = true
  })
  readonly resume = vi.fn(async () => {
    this.isRunning = true
  })
  readonly pause = vi.fn(async () => {
    this.isRunning = false
    return this.position
  })
  readonly stop = vi.fn(async (positionSeconds: number) => {
    this.position = positionSeconds
    this.isRunning = false
  })
  readonly seek = vi.fn(async (positionSeconds: number) => {
    this.position = positionSeconds
  })
  readonly setPlaybackSpeed = vi.fn(async (rate: number) => {
    this.rate = rate
  })
  pocketEq: PocketEqSettings | null = null
  readonly setPocketEq = vi.fn(async (settings: PocketEqSettings) => {
    this.pocketEq = settings
  })
  readonly getSourceTime = vi.fn(() => this.position)

  constructor(
    initialPosition = 0,
    mode: PracticeTransportEngineMode = 'default',
    compatibilityNotice?: string,
  ) {
    this.position = initialPosition
    this.mode = mode
    this.compatibilityNotice = compatibilityNotice
  }

  advance(seconds: number): void {
    if (this.isRunning) this.position += seconds * this.rate
  }

  setErrorHandler(handler: (error: unknown) => void): void {
    this.errorHandler = handler
  }

  dispose(): void {
    this.isDisposed = true
    this.isRunning = false
  }
}

function setup(options: {
  startSeconds?: number
  durationSeconds?: number
  initial?: number
  compatibilityEngine?: FakeEngine
} = {}) {
  const engine = new FakeEngine(options.initial ?? options.startSeconds ?? 0)
  const snapshots: PracticeTransportSnapshot[] = []
  const transport = createPracticeTransport('http://example.test/audio', 'project-1', {
    durationSeconds: options.durationSeconds ?? 10,
    startSeconds: options.startSeconds,
    createEngine: async () => engine,
    createCompatibilityEngine: async () => {
      if (options.compatibilityEngine) return options.compatibilityEngine
      throw new Error('Compatibility audio is unavailable.')
    },
    onSnapshot: (snapshot) => snapshots.push(snapshot),
  })
  return { engine, snapshots, transport }
}

describe('PracticeTransport', () => {
  it('owns audio initialization and exposes copied waveform peaks without taking playback away from the engine', async () => {
    const { engine, snapshots, transport } = setup()
    expect(transport.view.status).toBe('idle')
    expect(transport.view.canPlay).toBe(false)

    await transport.initialize()
    expect(engine.isDisposed).toBe(false)
    expect(transport.view.status).toBe('ready')
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.waveformPeaks).toEqual([0.1, 0.8, 0.3])
    expect(transport.view.waveformPeaks).not.toBe(engine.waveformPeaks)
    expect(transport.view.canPlay).toBe(true)
    expect(transport.view.canStop).toBe(false)
    expect(snapshots.map((snapshot) => snapshot.status)).toEqual(['loading', 'ready'])
  })

  it('plays, pauses at the actual audible position, resumes, and stops at the configured start', async () => {
    const { engine, transport } = setup({ startSeconds: 1.25 })
    await transport.initialize()
    expect(transport.view.sourceSeconds).toBe(1.25)
    expect(transport.view.canStop).toBe(false)

    await transport.play()
    expect(engine.start).toHaveBeenCalledOnce()
    expect(engine.start).toHaveBeenCalledWith(1.25)
    expect(transport.view.playback).toBe('playing')

    engine.advance(1.5)
    expect(transport.tick()).toBeCloseTo(2.75, 6)
    await transport.pause()
    expect(engine.pause).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('paused')
    expect(transport.view.sourceSeconds).toBeCloseTo(2.75, 6)

    await transport.play()
    expect(engine.resume).toHaveBeenCalledOnce()
    expect(engine.start).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('playing')
    engine.advance(0.5)
    expect(transport.tick()).toBeCloseTo(3.25, 6)

    await transport.stop()
    expect(engine.stop).toHaveBeenCalledWith(1.25)
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.sourceSeconds).toBe(1.25)
    expect(transport.view.canStop).toBe(false)
  })

  it('treats Play as idempotent while already playing and does not restart the engine', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    await transport.play()
    engine.advance(0.75)
    transport.tick()

    await transport.play()
    await transport.togglePlayback()
    expect(engine.start).toHaveBeenCalledOnce()
    expect(engine.resume).not.toHaveBeenCalled()
    expect(transport.view.playback).toBe('paused')
    expect(transport.view.sourceSeconds).toBeCloseTo(0.75, 6)

    await transport.togglePlayback()
    expect(engine.resume).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('playing')
  })

  it('seeks while stopped and paused without changing the engine playback state', async () => {
    const { engine, transport } = setup()
    await transport.initialize()

    await transport.seek(4.5)
    expect(transport.view.sourceSeconds).toBe(4.5)
    expect(engine.seek).toHaveBeenCalledWith(4.5)
    expect(transport.view.playback).toBe('stopped')

    await transport.play()
    expect(engine.start).toHaveBeenCalledWith(4.5)
    engine.advance(0.5)
    transport.tick()
    await transport.pause()
    expect(transport.view.sourceSeconds).toBeCloseTo(5, 6)

    await transport.seek(2)
    expect(transport.view.sourceSeconds).toBe(2)
    expect(transport.view.playback).toBe('paused')
    expect(engine.pause).toHaveBeenCalledOnce()

    await transport.play()
    expect(engine.resume).toHaveBeenCalledOnce()
    engine.advance(0.25)
    expect(transport.tick()).toBeCloseTo(2.25, 6)
  })

  it('clamps Source Time to the recording bounds while ticking', async () => {
    const { engine, transport } = setup({ durationSeconds: 2 })
    await transport.initialize()
    await transport.play()
    engine.advance(10)
    expect(transport.tick()).toBe(2)

    await transport.seek(-4)
    expect(transport.view.sourceSeconds).toBe(0)
    await transport.seek(99)
    expect(transport.view.sourceSeconds).toBe(2)
  })

  it('reports an explanatory unavailable state on initialization failure and never fakes playhead movement', async () => {
    const engine = new FakeEngine()
    const snapshots: PracticeTransportSnapshot[] = []
    const transport = new PracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 8,
      createEngine: async () => {
        throw new Error('AudioWorklet is not supported in this browser.')
      },
      onSnapshot: (snapshot) => snapshots.push(snapshot),
    })

    await transport.initialize()
    expect(transport.view.status).toBe('unavailable')
    expect(transport.view.message).toContain('AudioWorklet is not supported')
    expect(transport.view.canPlay).toBe(false)
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.waveformPeaks).toEqual([])
    expect(snapshots.at(-1)?.status).toBe('unavailable')

    await transport.play()
    await transport.togglePlayback()
    await transport.stop()
    await transport.seek(4)
    expect(engine.start).not.toHaveBeenCalled()
    expect(engine.resume).not.toHaveBeenCalled()
    expect(engine.seek).not.toHaveBeenCalled()
    expect(transport.view.sourceSeconds).toBe(0)
    expect(transport.tick()).toBe(0)
    expect(transport.view.status).toBe('unavailable')
  })

  it('becomes unavailable when the running engine reports a fatal audio error and compatibility also fails', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    await transport.play()
    engine.advance(0.4)
    transport.tick()

    engine.errorHandler?.(new Error('The audio context was closed.'))
    expect(transport.view.status).toBe('loading')
    await transport.waitUntilReady()
    expect(transport.view.status).toBe('unavailable')
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.message).toContain('The audio context was closed.')
    expect(transport.view.message).toContain('Compatibility audio is unavailable.')
    expect(engine.isDisposed).toBe(true)
    expect(transport.tick()).toBe(0.4)
  })

  it('falls back to compatibility mode on runtime failure while preserving speed, Source Time, and playback', async () => {
    const compatibilityEngine = new FakeEngine(
      0,
      'compatibility',
      'Compatibility mode: using browser pitch-preserved media playback.',
    )
    const { engine, snapshots, transport } = setup({ compatibilityEngine })
    await transport.initialize()
    expect(transport.view.engineMode).toBe('default')
    expect(transport.view.compatibilityNotice).toBeNull()
    await transport.play()
    engine.advance(1)
    expect(transport.tick()).toBeCloseTo(1, 6)
    await transport.setPlaybackSpeed(0.65)
    engine.advance(0.5)
    expect(transport.tick()).toBeCloseTo(1 + 0.5 * 0.65, 6)

    engine.errorHandler?.(new Error('The audio context was closed.'))
    await transport.waitUntilReady()

    expect(engine.isDisposed).toBe(true)
    expect(transport.view.status).toBe('ready')
    expect(transport.view.playback).toBe('playing')
    expect(transport.view.engineMode).toBe('compatibility')
    expect(transport.view.compatibilityNotice).toContain('Compatibility mode')
    expect(transport.view.sourceSeconds).toBeCloseTo(1.325, 6)
    expect(compatibilityEngine.setPlaybackSpeed).toHaveBeenCalledWith(0.65)
    expect(compatibilityEngine.start).toHaveBeenCalledWith(
      expect.closeTo(1.325, 5),
    )
    expect(compatibilityEngine.isRunning).toBe(true)
    expect(snapshots.at(-1)?.compatibilityNotice).toContain('Compatibility mode')

    compatibilityEngine.advance(0.5)
    expect(transport.tick()).toBeCloseTo(1.325 + 0.5 * 0.65, 6)
    transport.dispose()
    expect(compatibilityEngine.isDisposed).toBe(true)
  })

  it('tries the remaining compatibility engine when the first compatibility engine fails fatally', async () => {
    const soundTouchEngine = new FakeEngine(
      0,
      'compatibility',
      'Compatibility mode: using the SoundTouchJS audio worklet.',
    )
    const mediaEngine = new FakeEngine(
      0,
      'compatibility',
      'Compatibility mode: using browser pitch-preserved media playback.',
    )
    const createFallbackEngine = vi.fn(async () => mediaEngine)
    soundTouchEngine.createFallbackEngine = createFallbackEngine
    const { engine, transport } = setup({ compatibilityEngine: soundTouchEngine })
    await transport.initialize()
    await transport.play()
    engine.advance(1.5)
    transport.tick()
    engine.errorHandler?.(new Error('The audio context was closed.'))
    await transport.waitUntilReady()
    expect(transport.view.engineMode).toBe('compatibility')
    expect(transport.view.compatibilityNotice).toContain('SoundTouchJS')
    soundTouchEngine.advance(0.5)
    transport.tick()
    soundTouchEngine.errorHandler?.(new Error('The SoundTouch audio worklet failed.'))
    await transport.waitUntilReady()

    expect(createFallbackEngine).toHaveBeenCalledOnce()
    expect(soundTouchEngine.isDisposed).toBe(true)
    expect(transport.view.status).toBe('ready')
    expect(transport.view.playback).toBe('playing')
    expect(transport.view.compatibilityNotice).toBe(
      'Compatibility mode: using browser pitch-preserved media playback.',
    )
    expect(transport.view.sourceSeconds).toBeCloseTo(2, 6)
    expect(mediaEngine.start).toHaveBeenCalledWith(expect.closeTo(2, 5))
    mediaEngine.advance(0.5)
    expect(transport.tick()).toBeCloseTo(2.5, 6)
    transport.dispose()
  })

  it('falls back to compatibility mode when the default engine cannot initialize', async () => {
    const compatibilityEngine = new FakeEngine(
      0,
      'compatibility',
      'Compatibility mode: using the SoundTouchJS audio worklet.',
    )
    const transport = createPracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 10,
      createEngine: async () => {
        throw new Error('AudioWorklet is not supported in this browser.')
      },
      createCompatibilityEngine: async () => compatibilityEngine,
    })
    await transport.setPlaybackSpeed(0.8)
    await transport.initialize()
    expect(transport.view.status).toBe('ready')
    expect(transport.view.engineMode).toBe('compatibility')
    expect(transport.view.compatibilityNotice).toBe(
      'Compatibility mode: using the SoundTouchJS audio worklet.',
    )
    expect(compatibilityEngine.setPlaybackSpeed).toHaveBeenCalledWith(0.8)
    await transport.play()
    compatibilityEngine.advance(1)
    expect(transport.tick()).toBeCloseTo(0.8, 6)
  })

  it('offers the exact pitch-preserving speed choices with 100% as the default', async () => {
    expect(PLAYBACK_SPEED_OPTIONS.map((option) => option.value)).toEqual([0.5, 0.65, 0.8, 1])
    expect(PLAYBACK_SPEED_OPTIONS.map((option) => option.label)).toEqual([
      '50%',
      '65%',
      '80%',
      '100%',
    ])
    const { engine, transport } = setup()
    expect(transport.view.playbackSpeed).toBe(1)
    await transport.initialize()
    await expect(transport.setPlaybackSpeed(0.7)).rejects.toThrow(/Unsupported playback speed/)

    for (const option of PLAYBACK_SPEED_OPTIONS) {
      await transport.setPlaybackSpeed(option.value)
      expect(transport.view.playbackSpeed).toBe(option.value)
    }
    expect(engine.setPlaybackSpeed).toHaveBeenLastCalledWith(1)
  })

  it('changes speed during playback without restarting, seeking, or moving Source Time backwards', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    await transport.play()
    engine.advance(2)
    expect(transport.tick()).toBeCloseTo(2, 6)

    await transport.setPlaybackSpeed(0.5)
    expect(transport.view.playback).toBe('playing')
    expect(transport.view.sourceSeconds).toBeCloseTo(2, 6)
    expect(engine.start).toHaveBeenCalledOnce()
    expect(engine.resume).not.toHaveBeenCalled()
    expect(engine.seek).not.toHaveBeenCalled()
    expect(engine.setPlaybackSpeed).toHaveBeenCalledWith(0.5)

    engine.advance(1)
    expect(transport.tick()).toBeCloseTo(2.5, 6)
    await transport.setPlaybackSpeed(0.8)
    engine.advance(1)
    expect(transport.tick()).toBeCloseTo(3.3, 6)
  })

  it('applies Pocket EQ defaults and live session changes to the engine and preserves them across failover', async () => {
    const compatibilityEngine = new FakeEngine(
      0,
      'compatibility',
      'Compatibility mode: using browser pitch-preserved media playback.',
    )
    const { engine, transport } = setup({ compatibilityEngine })
    const defaults: PocketEqSettings = {
      lowCutHz: 90,
      midGainDb: 2.5,
      highCutHz: 6500,
      isBypassed: false,
    }
    const custom: PocketEqSettings = {
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    }

    await transport.initialize()
    expect(engine.setPocketEq).toHaveBeenCalledWith(defaults)
    await expect(transport.setPocketEq({ ...custom, lowCutHz: 92 })).rejects.toThrow(/steps of 5/)

    await transport.play()
    engine.advance(1)
    transport.tick()
    await transport.setPocketEq(custom)
    expect(engine.setPocketEq).toHaveBeenLastCalledWith(custom)
    expect(transport.view.playback).toBe('playing')
    expect(transport.view.sourceSeconds).toBeCloseTo(1, 6)
    expect(engine.start).toHaveBeenCalledOnce()
    expect(engine.seek).not.toHaveBeenCalled()

    engine.errorHandler?.(new Error('The audio context was closed.'))
    await transport.waitUntilReady()
    expect(transport.view.engineMode).toBe('compatibility')
    expect(compatibilityEngine.setPocketEq).toHaveBeenCalledWith(custom)
    expect(compatibilityEngine.start).toHaveBeenCalledWith(expect.closeTo(1, 5))
    expect(transport.view.playback).toBe('playing')
  })

  it('reports unavailable with both errors when neither engine can start', async () => {
    const transport = createPracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 10,
      createEngine: async () => {
        throw new Error('Default engine failed.')
      },
      createCompatibilityEngine: async () => {
        throw new Error('Compatibility engine failed.')
      },
    })
    await transport.initialize()
    expect(transport.view.status).toBe('unavailable')
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.message).toContain('Default engine failed.')
    expect(transport.view.message).toContain('Compatibility engine failed.')
    expect(transport.view.canPlay).toBe(false)
  })

  it('waits for initialization if Play is requested while loading and disposes the engine once', async () => {
    let resolveEngine: (engine: FakeEngine) => void = () => undefined
    const engine = new FakeEngine()
    const transport = new PracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 5,
      createEngine: () =>
        new Promise<FakeEngine>((resolve) => {
          resolveEngine = resolve
        }),
    })
    const playing = transport.play()
    expect(transport.view.status).toBe('loading')
    resolveEngine(engine)
    await playing
    expect(engine.start).toHaveBeenCalledWith(0)
    expect(transport.view.playback).toBe('playing')

    transport.dispose()
    transport.dispose()
    expect(engine.isDisposed).toBe(true)
    await transport.play()
    expect(engine.start).toHaveBeenCalledOnce()
  })
})

describe('PracticeTransport serialized operations and end of recording', () => {
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0)
    })

  function deferred(): { promise: Promise<void>; release: () => void } {
    let release: () => void = () => undefined
    const promise = new Promise<void>((resolve) => {
      release = resolve
    })
    return { promise, release }
  }

  it('ignores a second Play while the first start is pending', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    const gate = deferred()
    engine.start.mockImplementationOnce(async (positionSeconds: number) => {
      await gate.promise
      engine.position = positionSeconds
      engine.isRunning = true
    })

    const first = transport.play()
    const second = transport.play()
    await flush()
    expect(engine.start).toHaveBeenCalledOnce()
    gate.release()
    await Promise.all([first, second])
    expect(engine.start).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('playing')
  })

  it('Pause runs after a pending Play instead of being ignored', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    const gate = deferred()
    engine.start.mockImplementationOnce(async (positionSeconds: number) => {
      await gate.promise
      engine.position = positionSeconds
      engine.isRunning = true
    })

    const play = transport.play()
    const pause = transport.pause()
    await flush()
    expect(engine.pause).not.toHaveBeenCalled()
    gate.release()
    await Promise.all([play, pause])
    expect(engine.start).toHaveBeenCalledOnce()
    expect(engine.pause).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('paused')
  })

  it('Stop and seek stay ordered behind a pending Play', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    const stopGate = deferred()
    engine.start.mockImplementationOnce(async (positionSeconds: number) => {
      await stopGate.promise
      engine.position = positionSeconds
      engine.isRunning = true
    })

    const play = transport.play()
    const stop = transport.stop()
    await flush()
    expect(engine.stop).not.toHaveBeenCalled()
    stopGate.release()
    await Promise.all([play, stop])
    expect(engine.stop).toHaveBeenCalledOnce()
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.sourceSeconds).toBe(0)

    const seekGate = deferred()
    engine.start.mockImplementationOnce(async (positionSeconds: number) => {
      await seekGate.promise
      engine.position = positionSeconds
      engine.isRunning = true
    })
    const nextPlay = transport.play()
    const seek = transport.seek(4)
    await flush()
    expect(engine.seek).not.toHaveBeenCalled()
    seekGate.release()
    await Promise.all([nextPlay, seek])
    expect(engine.seek).toHaveBeenCalledWith(4)
    expect(transport.view.sourceSeconds).toBe(4)
    expect(transport.view.playback).toBe('playing')
  })

  it('preserves a seek made while initialization is loading', async () => {
    const engine = new FakeEngine()
    let resolveEngine: (value: FakeEngine) => void = () => undefined
    const transport = new PracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 10,
      createEngine: () =>
        new Promise<FakeEngine>((resolve) => {
          resolveEngine = resolve
        }),
    })

    const initialization = transport.initialize()
    const playback = transport.play()
    await transport.seek(3.25)
    expect(transport.view.status).toBe('loading')
    expect(transport.view.sourceSeconds).toBe(3.25)
    resolveEngine(engine)
    await initialization
    await playback
    expect(transport.view.sourceSeconds).toBe(3.25)
    expect(engine.start).toHaveBeenCalledWith(3.25)
    expect(transport.view.playback).toBe('playing')
  })

  it('pauses at duration at natural end, stops the engine, and replays from start', async () => {
    const { engine, transport } = setup({ durationSeconds: 2, startSeconds: 0.5 })
    await transport.initialize()
    await transport.play()
    engine.advance(10)

    expect(transport.tick()).toBe(2)
    expect(transport.view.playback).toBe('paused')
    expect(transport.view.sourceSeconds).toBe(2)
    await flush()
    expect(engine.stop).toHaveBeenCalledWith(2)
    expect(engine.isRunning).toBe(false)

    await transport.play()
    expect(engine.start).toHaveBeenLastCalledWith(0.5)
    expect(transport.view.playback).toBe('playing')
    expect(transport.view.sourceSeconds).toBe(0.5)
  })
})

describe('audibleSourceTimeAt', () => {
  it('removes engine and output latency from the Source Time reported to UI', () => {
    expect(
      audibleSourceTimeAt({
        engineInputTime: 2,
        engineInputLatencySeconds: 0.025,
        engineOutputLatencySeconds: 0.025,
        contextOutputLatencySeconds: 0.02,
        elapsedSinceEngineUpdateSeconds: 0.1,
      }),
    ).toBeCloseTo(2.03, 6)

    expect(
      audibleSourceTimeAt({
        engineInputTime: 2,
        engineInputLatencySeconds: 0.025,
        engineOutputLatencySeconds: 0.025,
        contextOutputLatencySeconds: 0.02,
        elapsedSinceEngineUpdateSeconds: 0.1,
        rate: 0.5,
      }),
    ).toBeCloseTo(2 - 0.025 - 0.045 * 0.5 + 0.1 * 0.5, 6)
  })

  it('never adds negative latency or negative elapsed time', () => {
    expect(
      audibleSourceTimeAt({
        engineInputTime: 1.5,
        engineInputLatencySeconds: -0.1,
        engineOutputLatencySeconds: -0.1,
        contextOutputLatencySeconds: -0.2,
        elapsedSinceEngineUpdateSeconds: -1,
      }),
    ).toBe(1.5)
  })
})

describe('PracticeTransport Loop Region and Pre-roll', () => {
  const loopBounds = {
    startSeconds: 4,
    endSeconds: 6,
    preRollStartSeconds: 2,
    hasPreRollContext: true,
    isLoopEnabled: true,
    isPreRollEnabled: true,
  }

  class NativeLoopFakeEngine extends FakeEngine {
    loopRegion: { startSeconds: number; endSeconds: number } | null = null
    readonly setLoopRegion = vi.fn(async (region: { startSeconds: number; endSeconds: number } | null) => {
      this.loopRegion = region
    })

    override readonly getSourceTime = vi.fn(() => {
      if (this.isRunning && this.loopRegion) {
        return wrapSourceTime(this.position, this.loopRegion.startSeconds, this.loopRegion.endSeconds)
      }
      return this.position
    })

    override advance(seconds: number): void {
      if (this.isRunning) this.position += seconds * this.rate
    }
  }

  async function setupLoop<T extends FakeEngine>(
    EngineClass: new (initialPosition?: number) => T = FakeEngine as new (initialPosition?: number) => T,
  ) {
    const engine = new EngineClass(0)
    const transport = createPracticeTransport('http://example.test/audio', 'project-1', {
      durationSeconds: 20,
      startSeconds: 0,
      createEngine: async () => engine,
    })
    await transport.initialize()
    return { engine, transport }
  }

  it('enters Pre-roll once from outside when Pre-roll enabled and context exists, then loops without replay', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })

    expect(transport.view.loopPhase).toBeNull()
    await transport.play()

    expect(engine.start).toHaveBeenCalledTimes(1)
    expect(engine.start).toHaveBeenCalledWith(2)
    expect(engine.setLoopRegion).toHaveBeenCalledWith({ startSeconds: 4, endSeconds: 6 })
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

    // Advance within Pre-roll before A
    engine.position = 3.5
    expect(transport.tick()).toBeCloseTo(3.5, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

    // Cross A into loop
    engine.position = 4.2
    expect(transport.tick()).toBeCloseTo(4.2, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    // Simulate three wraps on the native engine (engine.position cycles 4..6; native tracker returns wrapped)
    for (let iteration = 0; iteration < 3; iteration += 1) {
      engine.position = 5.95
      transport.tick()
      engine.position = 4.05
      transport.tick()
      expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
      expect(engine.start).toHaveBeenCalledTimes(1) // never re-started for Pre-roll or wrap
      expect(engine.seek).not.toHaveBeenCalled()
    }
    expect(transport.view.loopWrapCount).toBe(3)
  })

  it('plays from inside [A, B) without Pre-roll even when Pre-roll is enabled', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.seek(4.75)

    await transport.play()
    expect(engine.start).toHaveBeenCalledWith(4.75)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
  })

  it('plays from outside at A when Pre-roll is disabled or has no context', async () => {
    const disabled = await setupLoop(NativeLoopFakeEngine)
    await disabled.transport.setLoopPlayback({
      ...loopBounds,
      isLoopEnabled: true,
      isPreRollEnabled: false,
    })
    await disabled.transport.seek(9)
    await disabled.transport.play()
    expect(disabled.engine.start).toHaveBeenCalledWith(4)
    expect(disabled.transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    const noContext = await setupLoop(NativeLoopFakeEngine)
    await noContext.transport.setLoopPlayback({
      ...loopBounds,
      startSeconds: 0,
      endSeconds: 2,
      preRollStartSeconds: 0,
      hasPreRollContext: false,
      isLoopEnabled: true,
    })
    await noContext.transport.play()
    expect(noContext.engine.start).toHaveBeenCalledWith(0)
    expect(noContext.transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
  })

  it('resumes from paused position inside Pre-roll and inside loop without restarting', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })

    await transport.play()
    engine.position = 3.2
    transport.tick()
    await transport.pause()
    expect(transport.view.playback).toBe('paused')
    expect(transport.view.sourceSeconds).toBeCloseTo(3.2, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

    await transport.play()
    expect(engine.resume).toHaveBeenCalledTimes(1)
    expect(engine.start).toHaveBeenCalledTimes(1)
    expect(transport.view.sourceSeconds).toBeCloseTo(3.2, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

    engine.position = 5.4
    transport.tick()
    await transport.pause()
    await transport.play()
    expect(engine.resume).toHaveBeenCalledTimes(2)
    expect(engine.start).toHaveBeenCalledTimes(1)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
  })

  it('Stop returns to configured start and clears loop entry so next Play re-evaluates inside vs outside', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })

    await transport.seek(4.5)
    await transport.play()
    expect(engine.start).toHaveBeenLastCalledWith(4.5)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    await transport.stop()
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.sourceSeconds).toBe(0)
    expect(transport.view.loopPhase).toBeNull()
    expect(transport.view.loopWrapCount).toBe(0)

    // Playhead at 0 is now outside [4, 6) → fresh entry enters Pre-roll
    await transport.play()
    expect(engine.start).toHaveBeenLastCalledWith(2)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
  })

  it('keeps loop bounds and current Source Time across Playback Speed changes', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.play()

    engine.position = 5.25
    transport.tick()
    const before = transport.view.sourceSeconds

    await transport.setPlaybackSpeed(0.65)
    expect(engine.setPlaybackSpeed).toHaveBeenLastCalledWith(0.65)
    expect(transport.view.sourceSeconds).toBeCloseTo(before, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
    expect(engine.loopRegion).toEqual({ startSeconds: 4, endSeconds: 6 })

    await transport.setPlaybackSpeed(0.5)
    await transport.setPlaybackSpeed(0.8)
    expect(transport.view.sourceSeconds).toBeCloseTo(before, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
  })

  it('wraps via seek fallback on engines without native loop support and never replays Pre-roll', async () => {
    const { engine, transport } = await setupLoop() // plain FakeEngine without setLoopRegion
    await transport.setLoopPlayback({
      ...loopBounds,
      isLoopEnabled: true,
      isPreRollEnabled: true,
    })
    await transport.play() // starts Pre-roll at 2
    expect(engine.start).toHaveBeenLastCalledWith(2)

    engine.position = 5.97
    transport.tick()
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    engine.position = 6.3 // past B → transport wraps to A + 0.3 = 4.3 via seek
    const wrapped = transport.tick()
    expect(wrapped).toBeGreaterThanOrEqual(4)
    expect(wrapped).toBeLessThan(6)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(engine.seek).toHaveBeenCalledWith(expect.closeTo(4.3, 5))
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
    expect(transport.view.loopWrapCount).toBe(1)
    expect(engine.start).toHaveBeenCalledTimes(1)

    // Disabling looping clears native/fallback loop state
    await transport.setLoopPlayback(null)
    expect(transport.view.loopPhase).toBeNull()
    engine.position = 6.4
    expect(transport.tick()).toBeCloseTo(6.4, 5)
    expect(transport.view.loopPhase).toBeNull()
  })

  it('keeps waveform seeks in Source Time while looping', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.seek(4.5)
    await transport.play()

    await transport.seek(5.5)
    expect(engine.seek).toHaveBeenLastCalledWith(5.5)
    expect(transport.view.sourceSeconds).toBeCloseTo(5.5, 6)
  })

  it('seeks past loop end to the exact Source Time without folding into loop on native engines', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.seek(4.5)
    await transport.play()
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    await transport.seek(12)
    expect(engine.seek).toHaveBeenLastCalledWith(12)
    expect(transport.view.sourceSeconds).toBeCloseTo(12, 6)
    expect(transport.view.loopPhase).toBeNull()
    expect(engine.loopRegion).toBeNull()

    engine.position = 12.5
    expect(transport.tick()).toBeCloseTo(12.5, 6)
    expect(transport.view.loopPhase).toBeNull()

    // Loop setting remains for future Play from outside (Stop → Pre-roll entry).
    await transport.stop()
    await transport.play()
    expect(engine.start).toHaveBeenLastCalledWith(2)
    expect(engine.loopRegion).toEqual({ startSeconds: 4, endSeconds: 6 })
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
  })

  it('seeks past loop end to the exact Source Time without folding into loop on fallback engines', async () => {
    const { engine, transport } = await setupLoop(FakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.play() // Pre-roll at 2
    engine.position = 4.8
    transport.tick()
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    await transport.seek(12)
    engine.position = 12.25
    expect(transport.tick()).toBeCloseTo(12.25, 6)
    expect(transport.view.loopPhase).toBeNull()
    expect(engine.seek).not.toHaveBeenCalledWith(expect.closeTo(4, 1))
  })

  it('resumes from the paused position after Pre-roll or loop bound edits while paused', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    await transport.play() // Pre-roll at 2
    engine.position = 3.2
    transport.tick()
    await transport.pause()
    expect(transport.view.sourceSeconds).toBeCloseTo(3.2, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)

    // Toggling Pre-roll or editing loop bounds during pause must not drop paused position or loop phase.
    await transport.setLoopPlayback({ ...loopBounds, isPreRollEnabled: false })
    await transport.setLoopPlayback({ ...loopBounds, isPreRollEnabled: false, endSeconds: 6.5 })
    await transport.play()

    expect(engine.resume).toHaveBeenCalledTimes(1)
    expect(engine.start).toHaveBeenCalledTimes(1)
    expect(transport.view.sourceSeconds).toBeCloseTo(3.2, 6)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
  })

  it('does not wrap or apply native worklet loop while playing outside loop when loop enabled mid-playback', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.seek(1)
    await transport.play()
    expect(transport.view.playback).toBe('playing')

    await transport.setLoopPlayback({
      startSeconds: 10,
      endSeconds: 12,
      preRollStartSeconds: 8,
      hasPreRollContext: true,
      isLoopEnabled: true,
      isPreRollEnabled: true,
    })

    expect(engine.loopRegion).toBeNull()
    expect(transport.view.loopPhase).toBeNull()
    engine.position = 11.5
    expect(transport.tick()).toBeCloseTo(11.5, 6)
    expect(transport.view.loopPhase).toBeNull()

    // Next Play from outside still enters configured Pre-roll once.
    await transport.stop()
    await transport.play()
    expect(engine.start).toHaveBeenLastCalledWith(8)
    expect(engine.loopRegion).toEqual({ startSeconds: 10, endSeconds: 12 })
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.PRE_ROLL)
  })

  it('starts looping immediately without Pre-roll when enabled mid-playback inside [A, B)', async () => {
    const { engine, transport } = await setupLoop(NativeLoopFakeEngine)
    await transport.seek(4.5)
    await transport.play()
    expect(transport.view.loopPhase).toBeNull()

    await transport.setLoopPlayback({ ...loopBounds, isLoopEnabled: true })
    expect(engine.loopRegion).toEqual({ startSeconds: 4, endSeconds: 6 })
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)

    engine.position = 6.25
    expect(transport.tick()).toBeCloseTo(4.25, 5)
    expect(transport.view.loopPhase).toBe(LOOP_PLAYBACK_PHASE.LOOP)
  })
})
