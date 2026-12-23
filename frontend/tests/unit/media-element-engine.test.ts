import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MEDIA_COMPATIBILITY_NOTICE,
  createMediaElementEngine,
} from '~/lib/audio/media-element-engine'
import { SOURCE_GAIN } from '~/lib/audio/audio-output-constants'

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

class FakeAudioContext {
  static instances: FakeAudioContext[] = []

  state = 'running'
  currentTime = 0
  sampleRate: number
  baseLatency = 0
  outputLatency = 0
  destination = { name: 'destination' }
  gainNodes: FakeGainNode[] = []
  biquadNodes: FakeBiquadFilterNode[] = []
  mediaSource: FakeNode | null = null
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
  createMediaElementSource = vi.fn(() => {
    this.mediaSource = new FakeNode()
    return this.mediaSource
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

class FakeAudioElement {
  preservesPitch = true
  preload = ''
  crossOrigin: string | null = null
  src = ''
  readyState = 1
  playbackRate = 1
  paused = true
  private currentTimeValue = 0
  private listeners = new Map<string, Set<() => void>>()
  load = vi.fn()
  play = vi.fn(async () => {
    this.paused = false
  })
  pause = vi.fn(() => {
    this.paused = true
  })
  removeAttribute = vi.fn()

  get currentTime(): number {
    return this.currentTimeValue
  }

  set currentTime(value: number) {
    this.currentTimeValue = value
    for (const listener of this.listeners.get('seeked') ?? []) listener()
  }

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener()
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

describe('createMediaElementEngine', () => {
  let audio: FakeAudioElement
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useRealTimers()
    FakeAudioContext.instances = []
    audio = new FakeAudioElement()
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => makeWav(),
    }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('AudioWorkletNode', undefined)
    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
    vi.stubGlobal('document', {
      createElement: vi.fn((tag: string) => {
        if (tag === 'audio') return audio
        throw new Error(`Unexpected element ${tag}`)
      }),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads the source through an authenticated fetch into a local object URL', async () => {
    const engine = await createMediaElementEngine(baseOptions)
    expect(fetchMock).toHaveBeenCalledWith(baseOptions.audioUrl)
    expect(audio.src).toMatch(/^blob:/)
    engine.dispose()
  })

  it('creates a pitch-preserved media graph with a post-stretch insert and gain staging', async () => {
    const engine = await createMediaElementEngine(baseOptions)
    const context = FakeAudioContext.instances[0]!

    expect(engine.mode).toBe('compatibility')
    expect(engine.compatibilityNotice).toBe(MEDIA_COMPATIBILITY_NOTICE)
    expect(engine.waveformPeaks?.length).toBeGreaterThan(0)
    expect(context.options).toMatchObject({ sampleRate: 44100, latencyHint: 'interactive' })
    expect(audio.preservesPitch).toBe(true)
    expect(audio.crossOrigin).toBe('anonymous')
    expect(audio.src).toMatch(/^blob:/)
    expect(audio.preload).toBe('auto')
    expect(context.gainNodes.map((node) => node.gain.value)).toEqual([SOURCE_GAIN])
    const [lowCut, midFocus, highCut] = context.biquadNodes
    const [sourceGain] = context.gainNodes
    expect(context.mediaSource?.connections).toEqual([lowCut])
    expect(lowCut?.connections).toEqual([midFocus])
    expect(midFocus?.connections).toEqual([highCut])
    expect(highCut?.connections).toEqual([sourceGain])
    expect(sourceGain?.connections).toEqual([context.destination])
    engine.dispose()
    expect(lowCut?.connections).toEqual([])
    expect(midFocus?.connections).toEqual([])
    expect(highCut?.connections).toEqual([])
  })

  it('changes speed while playing without losing pitch or Source Time coherence', async () => {
    const engine = await createMediaElementEngine(baseOptions)
    const context = FakeAudioContext.instances[0]!
    await engine.start(0.02)
    expect(audio.playbackRate).toBe(1)
    expect(audio.preservesPitch).toBe(true)
    expect(engine.getSourceTime()).toBeCloseTo(0.02, 6)

    context.currentTime = 0.5
    audio.currentTime = 0.52
    expect(engine.getSourceTime()).toBeCloseTo(0.52, 6)

    await engine.setPlaybackSpeed(0.5)
    expect(audio.playbackRate).toBe(0.5)
    expect(audio.preservesPitch).toBe(true)
    context.currentTime = 0.9
    audio.currentTime = 0.72
    expect(engine.getSourceTime()).toBeCloseTo(0.72, 6)
    const pausedAt = await engine.pause()
    expect(pausedAt).toBeCloseTo(0.72, 6)
    expect(audio.pause).toHaveBeenCalled()

    await engine.seek(0.05)
    expect(audio.currentTime).toBeCloseTo(0.05, 6)
    await engine.resume()
    expect(audio.play).toHaveBeenCalled()
    engine.dispose()
    expect(context.close).toHaveBeenCalledOnce()
  })

  it('refuses to use media playback when the browser cannot preserve pitch', async () => {
    const unsupportedAudio = new FakeAudioElement()
    delete (unsupportedAudio as { preservesPitch?: boolean }).preservesPitch
    vi.stubGlobal('document', {
      createElement: vi.fn(() => unsupportedAudio),
    })

    await expect(createMediaElementEngine(baseOptions)).rejects.toThrow(/preserve pitch/)
    expect(FakeAudioContext.instances).toHaveLength(0)
  })

  it('reports runtime media errors to the transport error handler', async () => {
    const engine = await createMediaElementEngine(baseOptions)
    const handler = vi.fn()
    engine.setErrorHandler?.(handler)
    audio.emit('error')
    expect(handler).toHaveBeenCalledOnce()
    engine.dispose()
  })
})
