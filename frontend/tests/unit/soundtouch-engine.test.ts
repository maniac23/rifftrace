import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SOUNDTOUCH_COMPATIBILITY_NOTICE,
  createSoundTouchEngine,
} from '~/lib/audio/soundtouch-engine'
import { SOURCE_GAIN } from '~/lib/audio/audio-output-constants'

interface MockSoundTouchNode {
  pitch: { value: number }
  playbackRate: { value: number; setValueAtTime: ReturnType<typeof vi.fn> }
  connections: unknown[]
  listeners: Map<string, Set<() => void>>
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  addEventListener: ReturnType<typeof vi.fn>
  emit: (type: string) => void
}

const mocks = vi.hoisted(() => ({
  register: vi.fn(async () => undefined),
  instances: [] as MockSoundTouchNode[],
}))

vi.mock('@soundtouchjs/audio-worklet', () => {
  class FakeSoundTouchNode {
    pitch = { value: 0 }
    playbackRate = { value: 0, setValueAtTime: vi.fn() }
    connections: unknown[] = []
    listeners = new Map<string, Set<() => void>>()
    connect = vi.fn((target: unknown) => {
      this.connections.push(target)
      return target
    })
    disconnect = vi.fn()
    addEventListener = vi.fn((type: string, listener: () => void) => {
      const listeners = this.listeners.get(type) ?? new Set<() => void>()
      listeners.add(listener)
      this.listeners.set(type, listeners)
    })
    emit(type: string): void {
      for (const listener of this.listeners.get(type) ?? []) listener()
    }

    constructor(_options: unknown) {
      mocks.instances.push(this as unknown as MockSoundTouchNode)
    }

    static register = mocks.register
  }
  return { SoundTouchNode: FakeSoundTouchNode }
})

vi.mock('@soundtouchjs/audio-worklet/processor?url', () => ({
  default: '/soundtouch-processor.js',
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

class FakeBufferSource extends FakeNode {
  buffer: unknown = null
  playbackRate = {
    value: 0,
    setValueAtTime: vi.fn(),
  }
  start = vi.fn()
  stop = vi.fn()

  constructor() {
    super()
    this.playbackRate.setValueAtTime.mockImplementation((value: number) => {
      this.playbackRate.value = value
    })
  }
}

class FakeAudioBuffer {
  channels: Float32Array[]

  constructor(length: number) {
    this.channels = [new Float32Array(length)]
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel]!
  }
}

let limiterInstances: FakeNode[] = []

class FakeLimiterNode extends FakeNode {
  constructor() {
    super()
    limiterInstances.push(this)
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []

  state = 'running'
  currentTime = 0
  sampleRate: number
  baseLatency = 0.01
  outputLatency = 0.02
  destination = { name: 'destination' }
  audioWorklet = { addModule: vi.fn(async () => undefined) }
  gainNodes: FakeGainNode[] = []
  biquadNodes: FakeBiquadFilterNode[] = []
  sources: FakeBufferSource[] = []
  listeners = new Map<string, Set<() => void>>()
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })
  createGain = vi.fn(() => {
    const node = new FakeGainNode()
    this.gainNodes.push(node)
    return node
  })
  createBiquadFilter = vi.fn(() => {
    const node = new FakeBiquadFilterNode()
    this.biquadNodes.push(node)
    return node
  })
  createBufferSource = vi.fn(() => {
    const source = new FakeBufferSource()
    this.sources.push(source)
    return source
  })
  createBuffer = vi.fn((_channels: number, length: number) => new FakeAudioBuffer(length))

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

function makeWav(sampleCount = 4096): ArrayBuffer {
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

const baseOptions = {
  audioUrl: 'http://example.test/audio',
  projectId: 'project-1',
  limiterWorkletUrl: 'http://example.test/limiter.js',
}

describe('createSoundTouchEngine', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useRealTimers()
    FakeAudioContext.instances = []
    limiterInstances = []
    mocks.instances = []
    mocks.register.mockClear()
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => makeWav(),
    }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', { AudioContext: FakeAudioContext })
    vi.stubGlobal('AudioWorkletNode', FakeLimiterNode)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('registers the SoundTouch worklet and builds the post-stretch gain and limiter graph', async () => {
    const engine = await createSoundTouchEngine(baseOptions)
    const context = FakeAudioContext.instances[0]!

    expect(engine.mode).toBe('compatibility')
    expect(engine.compatibilityNotice).toBe(SOUNDTOUCH_COMPATIBILITY_NOTICE)
    expect(engine.waveformPeaks?.length).toBeGreaterThan(0)
    expect(mocks.register).toHaveBeenCalledWith(context, '/soundtouch-processor.js')
    expect(context.audioWorklet.addModule).toHaveBeenCalledWith(baseOptions.limiterWorkletUrl)
    expect(context.options).toMatchObject({ sampleRate: 44100, latencyHint: 'interactive' })
    expect(context.gainNodes.map((node) => node.gain.value)).toEqual([SOURCE_GAIN])
    const [lowCut, midFocus, highCut] = context.biquadNodes
    const [sourceGain] = context.gainNodes
    const limiter = limiterInstances[0]
    expect(lowCut?.connections).toEqual([midFocus])
    expect(midFocus?.connections).toEqual([highCut])
    expect(highCut?.connections).toEqual([sourceGain])
    expect(sourceGain?.connections).toEqual([limiter])
    expect(limiter?.connections).toEqual([context.destination])

    await engine.start(1)
    const source = context.sources[0]!
    const node = mocks.instances[0]!
    expect(source.buffer).toBeInstanceOf(FakeAudioBuffer)
    expect(source.playbackRate.value).toBe(1)
    expect(node.pitch.value).toBe(1)
    expect(node.playbackRate.value).toBe(1)
    expect(source.connections).toEqual([node])
    expect(node.connections).toEqual([lowCut])
    expect(source.start).toHaveBeenCalledWith(0, 1)
    engine.dispose()
    expect(context.close).toHaveBeenCalledOnce()
  })

  it('changes speed during playback while preserving Source Time and mirroring rate to source and worklet', async () => {
    const engine = await createSoundTouchEngine(baseOptions)
    const context = FakeAudioContext.instances[0]!
    await engine.start(1)
    const source = context.sources[0]!
    const node = mocks.instances[0]!

    context.currentTime = 0.2
    const beforeSpeedChange = engine.getSourceTime()
    expect(beforeSpeedChange).toBeCloseTo(1.05, 6)

    await engine.setPlaybackSpeed(0.5)
    expect(source.playbackRate.setValueAtTime).toHaveBeenCalledWith(0.5, 0.2)
    expect(node.playbackRate.setValueAtTime).toHaveBeenCalledWith(0.5, 0.2)
    expect(engine.getSourceTime()).toBeCloseTo(beforeSpeedChange, 6)

    context.currentTime = 0.25
    expect(engine.getSourceTime()).toBeCloseTo(beforeSpeedChange + 0.05, 6)
    context.currentTime = 0.35
    expect(engine.getSourceTime()).toBeCloseTo(1.19, 6)

    await engine.seek(0.5)
    const nextSource = context.sources[1]!
    const nextNode = mocks.instances[1]!
    expect(modelUsesRate(nextNode, 0.5)).toBe(true)
    expect(nextSource.playbackRate.value).toBe(0.5)
    expect(nextSource.start).toHaveBeenCalledWith(0.35, 0.5)
    engine.dispose()
  })

  it('reports worklet and media callback processor failures', async () => {
    const engine = await createSoundTouchEngine(baseOptions)
    const handler = vi.fn()
    engine.setErrorHandler?.(handler)
    await engine.start(0.5)
    mocks.instances[0]!.emit('processorerror')
    expect(handler).toHaveBeenCalledOnce()
    expect(handler.mock.calls[0]?.[0]).toBeInstanceOf(Error)
    expect(String(handler.mock.calls[0]?.[0])).toContain('SoundTouch audio worklet failed')
    engine.dispose()
  })
})

function modelUsesRate(node: MockSoundTouchNode, rate: number): boolean {
  return node.playbackRate.value === rate
}
