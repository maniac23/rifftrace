import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { LoopRegion } from '~/lib/transport'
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
  playbackRange: LoopRegion | null
} {
  const state = {
    timeMs: 0,
    tick: 0,
    muted: false,
    looping: false,
    playbackRange: null as LoopRegion | null,
  }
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
    get playbackRange() {
      return state.playbackRange
    },
    set playbackRange(value: LoopRegion | null) {
      state.playbackRange = value
    },
    setPlaybackRange: vi.fn((range: LoopRegion | null) => {
      state.playbackRange = range
    }),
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

  it('applies loop regions to the synth, clamps outside seeking, and clears on project switch', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    const waveform = makeWaveform()
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()

    expect(transport.isLooping).toBe(false)
    expect(transport.loopRegion).toBeNull()
    transport.setLoopRegion(1000, 2000)
    expect(transport.loopRegion).toEqual({ startMs: 1000, endMs: 2000 })
    expect(synth.playbackRange).toBeNull()
    expect(synth.looping).toBe(false)

    transport.toggleLooping()
    expect(transport.isLooping).toBe(true)
    expect(synth.looping).toBe(true)
    expect(synth.playbackRange).toEqual({ startMs: 1000, endMs: 2000 })
    expect(transport.currentTimeMs).toBe(1000)
    expect(waveform.timeSec).toBe(1)

    transport.seekFromWaveform(1.5)
    expect(transport.currentTimeMs).toBe(1500)
    expect(synth.timeMs).toBe(1500)
    expect(waveform.timeSec).toBe(1.5)

    transport.seekFromWaveform(2.75)
    expect(transport.currentTimeMs).toBe(1000)
    expect(synth.timeMs).toBe(1000)
    expect(waveform.timeSec).toBe(1)

    transport.skipToStart()
    expect(transport.currentTimeMs).toBe(1000)
    expect(synth.timeMs).toBe(1000)

    transport.setLoopRegion(2500, 3500)
    expect(synth.playbackRange).toEqual({ startMs: 2500, endMs: 3500 })
    expect(transport.currentTimeMs).toBe(2500)

    transport.bindProject('another-project')
    expect(transport.loopRegion).toBeNull()
    expect(transport.isLooping).toBe(false)
    expect(synth.playbackRange).toBeNull()
    expect(synth.looping).toBe(false)

    transport.setLoopRegion(500, 1500)
    transport.toggleLooping()
    transport.clearLoopRegion()
    expect(transport.loopRegion).toBeNull()
    expect(transport.isLooping).toBe(false)
    expect(synth.playbackRange).toBeNull()
    expect(synth.looping).toBe(false)
  })

  it('steps one beat per beat from the current tick and resolves loop wraps into waveform sync', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    const waveform = makeWaveform()
    transport.registerSynth(synth)
    transport.registerWaveform(waveform)
    transport.markSynthReady()

    transport.stepBeat(1, 120)
    expect(synth.tick).toBe(960)
    transport.stepBeat(-1, 120)
    expect(synth.tick).toBe(0)

    transport.setLoopRegion(500, 1500)
    transport.setLooping(true)
    transport.setLooping(false)
    transport.play()
    waveform.timeSec = 1.4
    vi.mocked(waveform.setTimeSec).mockClear()
    transport.handleSynthPosition({
      currentTimeMs: 500,
      durationMs: 4000,
      currentTick: 960,
    })
    expect(waveform.setTimeSec).toHaveBeenCalledWith(0.5)
  })

  it('ignores stale paused seek echoes after an explicit transport seek', () => {
    const transport = useTransportStore()
    const synth = makeSynth()
    transport.registerSynth(synth)
    transport.markSynthReady()

    transport.skipToStart()
    transport.handleSynthPosition({
      currentTimeMs: 500,
      durationMs: 4000,
      currentTick: 960,
      isSeek: true,
    })
    expect(transport.currentTimeMs).toBe(0)
    expect(transport.currentTick).toBe(0)

    transport.seekToMs(1000)
    transport.handleSynthPosition({
      currentTimeMs: 0,
      durationMs: 4000,
      currentTick: 0,
      isSeek: true,
    })
    expect(transport.currentTimeMs).toBe(1000)

    transport.handleSynthPosition({
      currentTimeMs: 1000,
      durationMs: 4000,
      currentTick: 1920,
      isSeek: true,
    })
    expect(transport.currentTimeMs).toBe(1000)
    expect(transport.currentTick).toBe(1920)

    transport.handleSynthPosition({
      currentTimeMs: 200,
      durationMs: 4000,
      currentTick: 384,
      isSeek: true,
    })
    expect(transport.currentTimeMs).toBe(1000)

    transport.play()
    transport.handleSynthPosition({
      currentTimeMs: 1200,
      durationMs: 4000,
      currentTick: 2304,
    })
    expect(transport.currentTimeMs).toBe(1200)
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
