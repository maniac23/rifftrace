import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LIMITER_CEILING,
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
} from '~/lib/audio/audio-output-constants'
import {
  SOURCE_GAIN,
  STRETCH_PUMP_INTERVAL_MS,
  STRETCH_UPDATE_INTERVAL_SECONDS,
  createSignalsmithEngine,
} from '~/lib/audio/signalsmith-engine'

const mocks = vi.hoisted(() => ({
  createSignalsmith: vi.fn(),
}))

vi.mock('signalsmith-stretch', () => ({
  default: mocks.createSignalsmith,
}))

class FakeAudioParam {
  value = 0
}

class FakeNode {
  connections: unknown[] = []
  disconnect = vi.fn(() => {
    this.connections = []
  })

  connect(target: unknown): unknown {
    this.connections.push(target)
    return target
  }
}

class FakeGainNode extends FakeNode {
  gain = new FakeAudioParam()
}

class FakeBiquadFilterNode extends FakeNode {
  type = 'allpass'
  frequency = new FakeAudioParam()
  Q = new FakeAudioParam()
  gain = new FakeAudioParam()
}

class FakeLimiterNode extends FakeNode {
  static instances: FakeLimiterNode[] = []

  constructor(
    readonly context: FakeAudioContext,
    readonly name: string,
    readonly options: Record<string, unknown>,
  ) {
    super()
    FakeLimiterNode.instances.push(this)
  }
}

class FakeStretchNode extends FakeNode {
  scheduled: Array<Record<string, unknown>> = []
  timeCallback: ((value: number) => void) | null = null
  scheduleBehavior: ((change: Record<string, unknown>) => Promise<unknown>) | null = null
  addBuffers = vi.fn(async () => undefined)
  latency = vi.fn(async () => 0.06)
  setUpdateInterval = vi.fn(async (seconds: number, callback: (value: number) => void) => {
    this.timeCallback = callback
    return seconds
  })
  schedule = vi.fn((change: Record<string, unknown>) => {
    this.scheduled.push(change)
    if (this.scheduleBehavior) return this.scheduleBehavior(change)
    queueMicrotask(() => this.timeCallback?.(0))
    return Promise.resolve()
  })
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  static nextBaseLatency = 0.01
  static nextOutputLatency = 0.02

  state = 'running'
  currentTime = 0
  sampleRate: number
  baseLatency = FakeAudioContext.nextBaseLatency
  outputLatency = FakeAudioContext.nextOutputLatency
  destination = { name: 'destination' }
  audioWorklet = { addModule: vi.fn(async () => undefined) }
  listeners = new Map<string, Set<() => void>>()
  gainNodes: FakeGainNode[] = []
  biquadNodes: FakeBiquadFilterNode[] = []
  createGain = vi.fn(() => {
    const gain = new FakeGainNode()
    this.gainNodes.push(gain)
    return gain
  })
  createBiquadFilter = vi.fn(() => {
    const node = new FakeBiquadFilterNode()
    this.biquadNodes.push(node)
    return node
  })
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })
  constructor(readonly options: AudioContextOptions) {
    this.sampleRate = options.sampleRate ?? 44100
    FakeAudioContext.instances.push(this)
  }
  addEventListener(type: string, listener: () => void): void {
    const listeners = this.listeners.get(type) ?? new Set<() => void>()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener)
  }
}

function makeWav(sampleCount = 128): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + sampleCount * 2)
  const view = new DataView(buffer)
  const writeAscii = (offset: number, value: string): void => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + sampleCount * 2, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 44100, true)
  view.setUint32(28, 88200, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(36, 'data')
  view.setUint32(40, sampleCount * 2, true)
  for (let index = 0; index < sampleCount; index += 1) {
    view.setInt16(44 + index * 2, index % 2 === 0 ? 16384 : -16384, true)
  }
  return buffer
}

describe('createSignalsmithEngine', () => {
  let intervals: Array<{ handler: () => void; milliseconds: number }>
  let fetchMock: ReturnType<typeof vi.fn>
  let node: FakeStretchNode
  let setIntervalMock: ReturnType<typeof vi.fn>
  let clearIntervalMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useRealTimers()
    FakeAudioContext.instances = []
    FakeAudioContext.nextBaseLatency = 0.01
    FakeAudioContext.nextOutputLatency = 0.02
    FakeLimiterNode.instances = []
    intervals = []
    node = new FakeStretchNode()
    mocks.createSignalsmith.mockReset()
    mocks.createSignalsmith.mockResolvedValue(node)
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => makeWav(),
    }))
    setIntervalMock = vi.fn((handler: () => void, milliseconds: number) => {
      intervals.push({ handler, milliseconds })
      return intervals.length
    })
    clearIntervalMock = vi.fn()
    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      location: { origin: 'http://localhost' },
      setInterval: setIntervalMock,
      clearInterval: clearIntervalMock,
      setTimeout: globalThis.setTimeout,
    })
    vi.stubGlobal('AudioWorkletNode', FakeLimiterNode)
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses one Web Audio context, transfers lean PCM, and wires stretch through gain to the limiter', async () => {
    const engine = await createSignalsmithEngine({
      audioUrl: 'http://localhost/api/v2/projects/p1/audio',
      projectId: 'p1',
      limiterWorkletUrl: 'http://localhost/worklets/safety-limiter.js',
    })

    expect(fetchMock).toHaveBeenCalledWith('http://localhost/api/v2/projects/p1/audio')
    expect(FakeAudioContext.instances).toHaveLength(1)
    const context = FakeAudioContext.instances[0]!
    expect(context.options).toEqual({ sampleRate: 44100, latencyHint: 'interactive' })
    expect(context.audioWorklet.addModule).toHaveBeenCalledWith(
      'http://localhost/worklets/safety-limiter.js',
    )
    expect(mocks.createSignalsmith).toHaveBeenCalledWith(context, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    })
    const gain = context.gainNodes[0]!
    const [lowCut, midFocus, highCut] = context.biquadNodes
    const limiter = FakeLimiterNode.instances[0]!
    expect(gain.gain.value).toBe(SOURCE_GAIN)
    expect(limiter.name).toBe('rifftrace-safety-limiter')
    expect(lowCut?.type).toBe('highpass')
    expect(lowCut?.frequency.value).toBe(90)
    expect(lowCut?.Q.value).toBe(0.707)
    expect(midFocus?.type).toBe('peaking')
    expect(midFocus?.frequency.value).toBe(1000)
    expect(midFocus?.Q.value).toBe(1)
    expect(midFocus?.gain.value).toBe(2.5)
    expect(highCut?.type).toBe('lowpass')
    expect(highCut?.frequency.value).toBe(6500)
    expect(highCut?.Q.value).toBe(0.707)
    expect(node.connections[0]).toBe(lowCut)
    expect(lowCut?.connections[0]).toBe(midFocus)
    expect(midFocus?.connections[0]).toBe(highCut)
    expect(highCut?.connections[0]).toBe(gain)
    expect(gain.connections[0]).toBe(limiter)
    expect(limiter.connections[0]).toBe(context.destination)
    expect(SOURCE_GAIN).toBe(0.85)
    expect(LIMITER_CEILING).toBe(0.98)
    expect(LIMITER_LOOKAHEAD_MS).toBe(5)
    expect(LIMITER_RELEASE_MS).toBe(20)

    expect(node.addBuffers).toHaveBeenCalledOnce()
    const [buffers, transfer] = node.addBuffers.mock.calls[0] as unknown as [
      Float32Array[],
      ArrayBuffer[],
    ]
    expect(buffers).toHaveLength(1)
    expect(buffers[0]).toBeInstanceOf(Float32Array)
    expect(buffers[0]!.length).toBe(128)
    expect(transfer).toEqual([buffers[0]!.buffer])
    expect(engine.waveformPeaks?.length ?? 0).toBeGreaterThan(0)

    expect(node.latency).toHaveBeenCalledOnce()
    expect(node.setUpdateInterval).toHaveBeenCalledWith(
      STRETCH_UPDATE_INTERVAL_SECONDS,
      expect.any(Function),
    )
    expect(intervals).toHaveLength(1)
    expect(intervals[0]!.milliseconds).toBe(STRETCH_PUMP_INTERVAL_MS)

    engine.dispose()
    expect(clearIntervalMock).toHaveBeenCalledWith(1)
    expect(node.disconnect).toHaveBeenCalled()
    expect(lowCut?.disconnect).toHaveBeenCalled()
    expect(midFocus?.disconnect).toHaveBeenCalled()
    expect(highCut?.disconnect).toHaveBeenCalled()
    expect(gain.disconnect).toHaveBeenCalled()
    expect(limiter.disconnect).toHaveBeenCalled()
    expect(context.close).toHaveBeenCalledOnce()
  })

  it('reports latency-corrected audible Source Time and rejects stale worklet reports', async () => {
    const engine = await createSignalsmithEngine({
      audioUrl: 'http://localhost/audio',
      projectId: 'p1',
      limiterWorkletUrl: 'http://localhost/limiter.js',
    })
    const context = FakeAudioContext.instances[0]!

    await engine.start(2)
    context.currentTime = 0.08
    // Periodic report raw = audible target 2.04 + total engine latency 0.06 + context latency 0.02.
    node.timeCallback?.(2.12)
    expect(engine.getSourceTime()).toBeCloseTo(2.04, 6)

    context.currentTime = 0.11
    expect(engine.getSourceTime()).toBeCloseTo(2.07, 6)

    // A stale immediate schedule-convention report must not jump backwards.
    node.timeCallback?.(0)
    expect(engine.getSourceTime()).toBeCloseTo(2.07, 6)

    context.currentTime = 0.2
    expect(engine.getSourceTime()).toBeCloseTo(2.16, 6)
    expect(await engine.pause()).toBeCloseTo(2.2, 6)
    expect(engine.getSourceTime()).toBeCloseTo(2.2, 6)
    engine.dispose()
  })

  it('closes and disconnects everything when latency setup fails', async () => {
    node.latency.mockRejectedValueOnce(new Error('latency unavailable'))

    await expect(
      createSignalsmithEngine({
        audioUrl: 'http://localhost/audio',
        projectId: 'p1',
        limiterWorkletUrl: 'http://localhost/limiter.js',
      }),
    ).rejects.toThrow(/Audio processing could not start.*latency unavailable/)

    const context = FakeAudioContext.instances[0]!
    const gain = context.gainNodes[0]!
    const limiter = FakeLimiterNode.instances[0]!
    expect(node.disconnect).toHaveBeenCalled()
    expect(context.biquadNodes.every((eqNode) => eqNode.disconnect.mock.calls.length > 0)).toBe(true)
    expect(gain.disconnect).toHaveBeenCalled()
    expect(limiter.disconnect).toHaveBeenCalled()
    expect(context.close).toHaveBeenCalledOnce()
    expect(node.setUpdateInterval).not.toHaveBeenCalled()
    expect(setIntervalMock).not.toHaveBeenCalled()
  })

  it('propagates update-interval setup failure and releases the context', async () => {
    node.setUpdateInterval.mockRejectedValueOnce(new Error('worklet unavailable'))

    await expect(
      createSignalsmithEngine({
        audioUrl: 'http://localhost/audio',
        projectId: 'p1',
        limiterWorkletUrl: 'http://localhost/limiter.js',
      }),
    ).rejects.toThrow(/Audio processing could not start.*worklet unavailable/)

    expect(FakeAudioContext.instances[0]!.close).toHaveBeenCalledOnce()
    expect(setIntervalMock).not.toHaveBeenCalled()
  })

  it('queues pitch-preserving rate changes without resetting Source Time', async () => {
    const engine = await createSignalsmithEngine({
      audioUrl: 'http://localhost/audio',
      projectId: 'p1',
      limiterWorkletUrl: 'http://localhost/limiter.js',
    })
    const context = FakeAudioContext.instances[0]!

    await engine.start(2)
    context.currentTime = 0.5
    const beforeSpeedChange = engine.getSourceTime()
    await engine.setPlaybackSpeed(0.65)
    expect(node.scheduled.at(-1)).toMatchObject({ rate: 0.65, active: true })
    expect(engine.getSourceTime()).toBeCloseTo(beforeSpeedChange, 6)

    // The old rate continues through the scheduler lead and output latency
    // until the new segment starts at audible graph time 0.52 (context time
    // 0.54), then the rate changes smoothly.
    context.currentTime = 0.54
    const atRateChange = beforeSpeedChange + 0.04
    expect(engine.getSourceTime()).toBeCloseTo(atRateChange, 6)
    context.currentTime = 0.56
    expect(engine.getSourceTime()).toBeCloseTo(
      atRateChange + (0.56 - 0.54) * 0.65,
      6,
    )
    engine.dispose()
  })

  it('keeps the shipped safety limiter worklet aligned with the gain-staging contract', () => {
    const workletSource = readFileSync(
      new URL('../../public/worklets/safety-limiter.js', import.meta.url),
      'utf8',
    )
    expect(workletSource).toMatch(new RegExp(`const CEILING = ${LIMITER_CEILING}\\b`))
    expect(workletSource).toMatch(new RegExp(`const LOOKAHEAD_MS = ${LIMITER_LOOKAHEAD_MS}\\b`))
    expect(workletSource).toMatch(new RegExp(`const RELEASE_MS = ${LIMITER_RELEASE_MS}\\b`))
    expect(workletSource).toContain("registerProcessor('rifftrace-safety-limiter'")
  })

  it('applies Pocket EQ stage changes and bypass live without moving Source Time', async () => {
    const engine = await createSignalsmithEngine({
      audioUrl: 'http://localhost/audio',
      projectId: 'p1',
      limiterWorkletUrl: 'http://localhost/limiter.js',
    })
    const context = FakeAudioContext.instances[0]!
    const [lowCut, midFocus, highCut] = context.biquadNodes
    const gain = context.gainNodes[0]!
    await engine.start(2)
    context.currentTime = 0.5
    const before = engine.getSourceTime()

    await engine.setPocketEq({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: false,
    })
    expect(engine.getSourceTime()).toBeCloseTo(before, 6)
    expect(node.connections).toEqual([midFocus])
    expect(lowCut?.connections).toEqual([])
    expect(midFocus?.gain.value).toBe(-6)
    expect(highCut?.frequency.value).toBe(12000)

    await engine.setPocketEq({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    })
    expect(node.connections).toEqual([gain])
    expect(midFocus?.gain.value).toBe(-6)
    expect(highCut?.frequency.value).toBe(12000)
    expect(engine.getSourceTime()).toBeCloseTo(before, 6)
    engine.dispose()
  })

  it('notifies the runtime error handler when the audio context closes unexpectedly', async () => {
    const engine = await createSignalsmithEngine({
      audioUrl: 'http://localhost/audio',
      projectId: 'p1',
      limiterWorkletUrl: 'http://localhost/limiter.js',
    })
    const context = FakeAudioContext.instances[0]!
    const handler = vi.fn()
    engine.setErrorHandler?.(handler)
    context.state = 'closed'
    for (const listener of context.listeners.get('statechange') ?? []) listener()
    expect(handler).toHaveBeenCalledOnce()
    expect(handler.mock.calls[0]?.[0]).toBeInstanceOf(Error)
    engine.dispose()
  })

  describe('native Loop Region loopStart/loopEnd scheduling', () => {
    async function createEngine() {
      return createSignalsmithEngine({
        audioUrl: 'http://localhost/audio',
        projectId: 'p1',
        limiterWorkletUrl: 'http://localhost/limiter.js',
      })
    }

    it('passes loopStart/loopEnd to worklet, starts Pre-roll straight into loop and wraps Source Time without seek', async () => {
      const engine = await createEngine()
      const context = FakeAudioContext.instances[0]!
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 6 })

      // Outside loop at 0 → start Pre-roll at 2 with native loop [4, 6)
      await engine.start(2)
      expect(node.scheduled.at(-1)).toMatchObject({
        active: true,
        input: 2,
        loopStart: 4,
        loopEnd: 6,
      })

      // Segment output is context 0.02 (audible graph after context latency 0.02 → check exact projection via engine):
      // Advance context so unwrapped source passes B=6: start input 2 + (audibleGraphTime - output)*rate.
      context.currentTime = 3.02 // audible graph 3.0 → unwrapped 2 + (3.0 - 0.02) = 4.98
      expect(engine.getSourceTime()).toBeCloseTo(4.98, 6)

      context.currentTime = 4.52 // unwrapped 2 + (4.5 - 0.02) = 6.48 → wrapped 4.48
      expect(engine.getSourceTime()).toBeCloseTo(4.48, 6)

      // No seek/restart commands were scheduled by wrapping
      expect(node.scheduled.filter((change) => change.input === 4)).toHaveLength(0)
      engine.dispose()
    })

    it('keeps loop bounds on Playback Speed changes and resume, and freezes inside loop on pause', async () => {
      const engine = await createEngine()
      const context = FakeAudioContext.instances[0]!
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 6 })
      await engine.start(4.5)

      context.currentTime = 0.5
      await engine.setPlaybackSpeed(0.65)
      expect(node.scheduled.at(-1)).toMatchObject({ rate: 0.65, loopStart: 4, loopEnd: 6 })

      context.currentTime = 0.65
      // Unwrapped 4.5 + 0.5 + (0.63 - 0.52)*0.65 ≈ 5.0715 → still inside loop; advance past B for wrap check
      context.currentTime = 5.0
      const beforePause = engine.getSourceTime()
      expect(beforePause).toBeGreaterThanOrEqual(4)
      expect(beforePause).toBeLessThan(6)

      const paused = await engine.pause()
      expect(paused).toBeGreaterThanOrEqual(4)
      expect(paused).toBeLessThan(6)
      expect(engine.getSourceTime()).toBeCloseTo(paused, 6)

      // Resume from paused looped position passes explicit input and loop bounds so phase never jumps
      context.currentTime += 0.2
      await engine.resume()
      expect(node.scheduled.at(-1)).toMatchObject({
        active: true,
        input: paused,
        loopStart: 4,
        loopEnd: 6,
      })
      engine.dispose()
    })

    it('clears native loop fields on setLoopRegion(null) and inherits cleared fields on later changes', async () => {
      const engine = await createEngine()
      const context = FakeAudioContext.instances[0]!
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 6 })
      await engine.start(4.5)

      context.currentTime = 0.5
      await engine.setLoopRegion?.(null)
      expect(node.scheduled.at(-1)).toMatchObject({ loopStart: 0, loopEnd: 0 })

      context.currentTime = 1.0
      await engine.setPlaybackSpeed(0.8)
      expect(node.scheduled.at(-1)).toMatchObject({
        rate: 0.8,
        loopStart: 0,
        loopEnd: 0,
      })
      engine.dispose()
    })

    it('seeks to the exact requested input after native loop bounds are cleared while playing', async () => {
      const engine = await createEngine()
      const context = FakeAudioContext.instances[0]!
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 6 })
      await engine.start(4.5)

      context.currentTime = 0.5
      await engine.setLoopRegion?.(null)
      context.currentTime = 0.55
      await engine.seek(14)

      const last = node.scheduled.at(-1)!
      expect(last.input).toBe(14)
      expect(last).toMatchObject({ loopStart: 0, loopEnd: 0 })
      expect(engine.getSourceTime()).toBeCloseTo(14, 6)
      engine.dispose()
    })

    it('anchors live loop span edits at the current audible wrapped position after wraps', async () => {
      const engine = await createEngine()
      const context = FakeAudioContext.instances[0]!
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 6 })
      await engine.start(4.5)

      // Many loop spans after start: worklet wraps modulo 2s while main-thread input would read ~19s.
      context.currentTime = 14.5
      const audibleBefore = engine.getSourceTime()
      expect(audibleBefore).toBeGreaterThanOrEqual(4)
      expect(audibleBefore).toBeLessThan(6)

      context.currentTime = 14.55
      const expectedAnchor = engine.getSourceTime()
      await engine.setLoopRegion?.({ startSeconds: 4, endSeconds: 5.6 })

      const last = node.scheduled.at(-1)!
      expect(typeof last.input).toBe('number')
      expect(last.input as number).toBeCloseTo(expectedAnchor, 5)
      expect(last).toMatchObject({ loopStart: 4, loopEnd: 5.6 })
      expect(engine.getSourceTime()).toBeGreaterThanOrEqual(4)
      expect(engine.getSourceTime()).toBeLessThan(5.6)
      engine.dispose()
    })
  })
})
