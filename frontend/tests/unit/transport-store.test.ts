import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  useTransportStore,
  type SynthTransportEngine,
  type WaveformMirror,
} from '~/stores/transport'

function makeSynth(durationMs = 4000): SynthTransportEngine & {
  timeMs: number
  tick: number
  muted: boolean
  looping: boolean
} {
  const state = { timeMs: 0, tick: 0, muted: false, looping: false }
  return {
    get timeMs() {
      return state.timeMs
    },
    set timeMs(value: number) {
      state.timeMs = value
    },
    get tick() {
      return state.tick
    },
    set tick(value: number) {
      state.tick = value
    },
    get muted() {
      return state.muted
    },
    set muted(value: boolean) {
      state.muted = value
    },
    get looping() {
      return state.looping
    },
    set looping(value: boolean) {
      state.looping = value
    },
    play: vi.fn(() => true),
    pause: vi.fn(),
    stop: vi.fn(),
    getTimeMs: () => state.timeMs,
    setTimeMs: vi.fn((timeMs: number) => {
      state.timeMs = timeMs
      state.tick = (timeMs / 1000) * 1920
    }),
    getDurationMs: () => durationMs,
    getTick: () => state.tick,
    setTickPosition: vi.fn((tick: number) => {
      state.tick = tick
    }),
    setLooping: vi.fn((looping: boolean) => {
      state.looping = looping
    }),
    setMuted: vi.fn((muted: boolean) => {
      state.muted = muted
    }),
  }
}

function makeWaveform(durationSec = 4): WaveformMirror & {
  timeSec: number
  playing: boolean
  muted: boolean
} {
  const state = { timeSec: 0, playing: false, muted: false }
  return {
    get timeSec() {
      return state.timeSec
    },
    set timeSec(value: number) {
      state.timeSec = value
    },
    get playing() {
      return state.playing
    },
    set playing(value: boolean) {
      state.playing = value
    },
    get muted() {
      return state.muted
    },
    set muted(value: boolean) {
      state.muted = value
    },
    play: vi.fn(() => {
      state.playing = true
    }),
    pause: vi.fn(() => {
      state.playing = false
    }),
    setTimeSec: vi.fn((seconds: number) => {
      state.timeSec = seconds
    }),
    getCurrentTimeSec: () => state.timeSec,
    getDurationSec: () => durationSec,
    isPlaying: () => state.playing,
    setMuted: vi.fn((muted: boolean) => {
      state.muted = muted
    }),
  }
}

describe('transport store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('mirrors synth playback at 1x and corrects drift only beyond 80ms', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    const waveform = makeWaveform()
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()
    transport.handleSynthStateChanged(true, false)
    vi.mocked(waveform.play).mockClear()
    vi.mocked(waveform.setTimeSec).mockClear()

    waveform.timeSec = 0.92
    transport.handleSynthPosition({
      currentTimeMs: 1000,
      durationMs: 4000,
      currentTick: 1920,
    })
    expect(waveform.setTimeSec).not.toHaveBeenCalled()

    waveform.timeSec = 0.9
    transport.handleSynthPosition({
      currentTimeMs: 1000,
      durationMs: 4000,
      currentTick: 1920,
    })
    expect(waveform.setTimeSec).toHaveBeenCalledWith(1)
    expect(waveform.play).not.toHaveBeenCalled()
  })

  it('shares transport controls and seeking across synth and waveform', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    const waveform = makeWaveform()
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()
    vi.mocked(waveform.setTimeSec).mockClear()

    expect(transport.play()).toBe(true)
    expect(synth.play).toHaveBeenCalledOnce()
    expect(waveform.play).toHaveBeenCalledOnce()

    transport.seekFromWaveform(2)
    expect(synth.setTimeMs).toHaveBeenCalledWith(2000)
    expect(waveform.setTimeSec).toHaveBeenLastCalledWith(2)

    transport.pause()
    expect(synth.pause).toHaveBeenCalledOnce()
    expect(waveform.pause).toHaveBeenCalled()

    transport.stop()
    expect(synth.stop).toHaveBeenCalledOnce()
    expect(transport.currentTimeMs).toBe(0)
    expect(waveform.timeSec).toBe(0)

    transport.skipToStart()
    expect(synth.setTimeMs).toHaveBeenLastCalledWith(0)
    expect(waveform.timeSec).toBe(0)
  })

  it('keeps Source Audio and synthesized mute controls independent', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    const waveform = makeWaveform()
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()

    expect(transport.isSynthMuted).toBe(false)
    expect(transport.isSourceMuted).toBe(false)

    transport.toggleSynthMute()
    expect(transport.isSynthMuted).toBe(true)
    expect(synth.muted).toBe(true)
    expect(transport.isSourceMuted).toBe(false)
    expect(waveform.muted).toBe(false)

    transport.toggleSourceMute()
    expect(transport.isSourceMuted).toBe(true)
    expect(waveform.muted).toBe(true)
    expect(transport.isSynthMuted).toBe(true)
    expect(synth.muted).toBe(true)

    transport.toggleSynthMute()
    expect(transport.isSynthMuted).toBe(false)
    expect(synth.muted).toBe(false)
    expect(transport.isSourceMuted).toBe(true)
    expect(waveform.muted).toBe(true)
  })

  it('resets playing state on synth teardown and avoids repeated waveform seeks past audio end', () => {
    const transport = useTransportStore()
    const synth = makeSynth(8000)
    const waveform = makeWaveform(4)
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()
    transport.play()
    waveform.playing = true
    vi.mocked(waveform.setTimeSec).mockClear()
    vi.mocked(waveform.play).mockClear()

    transport.handleSynthPosition({
      currentTimeMs: 5000,
      durationMs: 8000,
      currentTick: 9600,
    })
    expect(waveform.setTimeSec).not.toHaveBeenCalled()
    expect(waveform.play).not.toHaveBeenCalled()

    transport.unregisterSynth(synth)
    expect(transport.isPlaying).toBe(false)
    expect(transport.isSynthReady).toBe(false)
    expect(waveform.playing).toBe(false)
  })
})
