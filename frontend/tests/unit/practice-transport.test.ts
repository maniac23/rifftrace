import { describe, expect, it, vi } from 'vitest'
import {
  PracticeTransport,
  audibleSourceTimeAt,
  createPracticeTransport,
  type PracticeTransportEngine,
  type PracticeTransportSnapshot,
} from '~/lib/practice-transport'

class FakeEngine implements PracticeTransportEngine {
  readonly waveformPeaks = [0.1, 0.8, 0.3]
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
  readonly getSourceTime = vi.fn(() => this.position)

  constructor(initialPosition = 0) {
    this.position = initialPosition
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

function setup(options: { startSeconds?: number; durationSeconds?: number; initial?: number } = {}) {
  const engine = new FakeEngine(options.initial ?? options.startSeconds ?? 0)
  const snapshots: PracticeTransportSnapshot[] = []
  const transport = createPracticeTransport('http://example.test/audio', 'project-1', {
    durationSeconds: options.durationSeconds ?? 10,
    startSeconds: options.startSeconds,
    createEngine: async () => engine,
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
    expect(engine.start).not.toHaveBeenCalled()
    expect(engine.resume).not.toHaveBeenCalled()
    expect(transport.tick()).toBe(0)
    expect(transport.view.status).toBe('unavailable')
  })

  it('becomes unavailable when the running engine reports a fatal audio error', async () => {
    const { engine, transport } = setup()
    await transport.initialize()
    await transport.play()
    engine.advance(0.4)
    transport.tick()

    engine.errorHandler?.(new Error('The audio context was closed.'))
    expect(transport.view.status).toBe('unavailable')
    expect(transport.view.playback).toBe('stopped')
    expect(transport.view.message).toContain('The audio context was closed.')
    expect(engine.isDisposed).toBe(true)
    expect(transport.tick()).toBe(0.4)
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

describe('audibleSourceTimeAt', () => {
  it('removes engine and output latency from the Source Time reported to UI', () => {
    expect(
      audibleSourceTimeAt({
        engineInputTime: 2,
        engineLatencySeconds: 0.05,
        contextOutputLatencySeconds: 0.02,
        elapsedSinceEngineUpdateSeconds: 0.1,
      }),
    ).toBeCloseTo(2.03, 6)

    expect(
      audibleSourceTimeAt({
        engineInputTime: 2,
        engineLatencySeconds: 0.05,
        contextOutputLatencySeconds: 0.02,
        elapsedSinceEngineUpdateSeconds: 0.1,
        rate: 0.5,
      }),
    ).toBeCloseTo(2 - 0.07 * 0.5 + 0.1 * 0.5, 6)
  })

  it('never adds negative latency or negative elapsed time', () => {
    expect(
      audibleSourceTimeAt({
        engineInputTime: 1.5,
        engineLatencySeconds: -0.1,
        contextOutputLatencySeconds: -0.2,
        elapsedSinceEngineUpdateSeconds: -1,
      }),
    ).toBe(1.5)
  })
})
