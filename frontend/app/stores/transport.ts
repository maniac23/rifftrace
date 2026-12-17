import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { TimeSignature } from '~/lib/schemas'
import {
  clampTimeMs,
  computeBarBeat,
  DRIFT_CORRECTION_MS,
  shouldCorrectDrift,
  TICKS_PER_QUARTER,
} from '~/lib/transport'

export interface SynthTransportEngine {
  play(): boolean
  pause(): void
  stop(): void
  getTimeMs(): number
  setTimeMs(timeMs: number): void
  getDurationMs(): number
  getTick(): number
  setTickPosition(tick: number): void
  setLooping(looping: boolean): void
  setMuted(muted: boolean): void
}

export interface WaveformMirror {
  play(): Promise<void> | void
  pause(): void
  setTimeSec(seconds: number): void
  getCurrentTimeSec(): number
  getDurationSec(): number
  isPlaying(): boolean
  setMuted(muted: boolean): void
}

export interface SynthPositionUpdate {
  currentTimeMs: number
  durationMs: number
  currentTick: number
  isSeek?: boolean
}

export const useTransportStore = defineStore('transport', () => {
  const isPlaying = ref(false)
  const isLooping = ref(false)
  const isSynthMuted = ref(false)
  const isSourceMuted = ref(false)
  const isSynthReady = ref(false)
  const isWaveformReady = ref(false)
  const currentTimeMs = ref(0)
  const durationMs = ref(0)
  const currentTick = ref(0)
  const timeSignature = ref<TimeSignature>({ numerator: 4, denominator: 4 })

  let synth: SynthTransportEngine | null = null
  let waveform: WaveformMirror | null = null
  let activeProjectId: string | null = null
  let isWaveformPlayPending = false

  const currentBeat = computed(() => currentTick.value / TICKS_PER_QUARTER)
  const barBeat = computed(() => computeBarBeat(currentBeat.value, timeSignature.value))

  function bindProject(projectId: string): void {
    if (activeProjectId === projectId) return
    activeProjectId = projectId
    isPlaying.value = false
    isLooping.value = false
    isSynthMuted.value = false
    isSourceMuted.value = false
    currentTimeMs.value = 0
    durationMs.value = 0
    currentTick.value = 0
    synth?.setLooping(false)
    synth?.setMuted(false)
    waveform?.setMuted(false)
    waveform?.pause()
    waveform?.setTimeSec(0)
  }

  function setTimeSignature(next: TimeSignature): void {
    timeSignature.value = { ...next }
  }

  function clampToDuration(timeMs: number): number {
    if (durationMs.value > 0) return clampTimeMs(timeMs, durationMs.value)
    return Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
  }

  function syncWaveformToSynth(force = false): void {
    if (!waveform) return
    const durationSeconds = waveform.getDurationSec()
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return
    const durationMs = durationSeconds * 1000
    const masterMs = Math.max(currentTimeMs.value, 0)
    const mirrorMs = waveform.getCurrentTimeSec() * 1000
    if (masterMs >= durationMs) {
      if (force && mirrorMs < durationMs - DRIFT_CORRECTION_MS / 2) {
        waveform.setTimeSec(durationSeconds)
      }
      return
    }
    const targetSeconds = masterMs / 1000
    if (force || shouldCorrectDrift(masterMs, mirrorMs)) {
      waveform.setTimeSec(targetSeconds)
    }
    if (isPlaying.value) ensureWaveformPlaying()
  }

  function ensureWaveformPlaying(): void {
    if (!isPlaying.value || !waveform || isWaveformPlayPending) return
    if (waveform.isPlaying()) return
    const durationSeconds = waveform.getDurationSec()
    const targetSeconds = currentTimeMs.value / 1000
    if (durationSeconds > 0 && targetSeconds >= durationSeconds - 0.02) return
    isWaveformPlayPending = true
    try {
      const result = waveform.play()
      if (result && typeof result.then === 'function') {
        void result
          .catch(() => {})
          .finally(() => {
            isWaveformPlayPending = false
          })
      } else {
        isWaveformPlayPending = false
      }
    } catch {
      isWaveformPlayPending = false
    }
  }

  function registerSynth(engine: SynthTransportEngine): void {
    synth = engine
    isSynthReady.value = false
    const endTime = engine.getDurationMs()
    if (Number.isFinite(endTime) && endTime > 0) durationMs.value = endTime
    engine.setLooping(isLooping.value)
    engine.setMuted(isSynthMuted.value)
  }

  function unregisterSynth(engine: SynthTransportEngine): void {
    if (synth !== engine) return
    synth = null
    isSynthReady.value = false
    isPlaying.value = false
    isWaveformPlayPending = false
    waveform?.pause()
  }

  function markSynthReady(): void {
    isSynthReady.value = true
  }

  function registerWaveform(mirror: WaveformMirror): void {
    waveform = mirror
    isWaveformReady.value = true
    isWaveformPlayPending = false
    mirror.setMuted(isSourceMuted.value)
    syncWaveformToSynth(true)
  }

  function unregisterWaveform(mirror?: WaveformMirror): void {
    if (mirror && waveform !== mirror) return
    waveform = null
    isWaveformReady.value = false
    isWaveformPlayPending = false
  }

  function handleSynthPosition(update: SynthPositionUpdate): void {
    if (Number.isFinite(update.durationMs) && update.durationMs >= 0) {
      durationMs.value = update.durationMs
    }
    currentTimeMs.value = clampToDuration(update.currentTimeMs)
    if (Number.isFinite(update.currentTick)) currentTick.value = update.currentTick
    syncWaveformToSynth(Boolean(update.isSeek) || !isPlaying.value)
  }

  function handleSynthStateChanged(playing: boolean, stopped: boolean): void {
    isPlaying.value = playing
    if (playing) {
      syncWaveformToSynth(true)
      return
    }
    waveform?.pause()
    if (stopped) {
      currentTimeMs.value = 0
      currentTick.value = 0
      waveform?.setTimeSec(0)
    }
  }

  function play(): boolean {
    if (!synth || !isSynthReady.value) return false
    if (isPlaying.value) return true
    const isStarted = synth.play()
    if (isStarted) {
      isPlaying.value = true
      syncWaveformToSynth(true)
    }
    return isStarted
  }

  function pause(): void {
    if (synth && isSynthReady.value) synth.pause()
    isPlaying.value = false
    waveform?.pause()
  }

  function togglePlayPause(): boolean {
    if (isPlaying.value) {
      pause()
      return false
    }
    return play()
  }

  function stop(): void {
    if (synth && isSynthReady.value) synth.stop()
    isPlaying.value = false
    currentTimeMs.value = 0
    currentTick.value = 0
    waveform?.pause()
    waveform?.setTimeSec(0)
  }

  function skipToStart(): void {
    if (synth && isSynthReady.value) synth.setTimeMs(0)
    currentTimeMs.value = 0
    currentTick.value = 0
    syncWaveformToSynth(true)
  }

  function seekToMs(timeMs: number): void {
    const nextTime = clampToDuration(timeMs)
    if (synth && isSynthReady.value) {
      synth.setTimeMs(nextTime)
      const nextTick = synth.getTick()
      if (Number.isFinite(nextTick)) currentTick.value = nextTick
    }
    currentTimeMs.value = clampToDuration(synth && isSynthReady.value ? synth.getTimeMs() : nextTime)
    syncWaveformToSynth(true)
  }

  function seekToTick(tick: number): void {
    if (!synth || !isSynthReady.value) return
    const safeTick = Number.isFinite(tick) ? Math.max(0, tick) : 0
    synth.setTickPosition(safeTick)
    const nextTime = synth.getTimeMs()
    const nextTick = synth.getTick()
    currentTimeMs.value = clampToDuration(nextTime)
    if (Number.isFinite(nextTick)) currentTick.value = nextTick
    else currentTick.value = safeTick
    syncWaveformToSynth(true)
  }

  function seekFromWaveform(seconds: number): void {
    if (!Number.isFinite(seconds)) return
    seekToMs(seconds * 1000)
  }

  function setLooping(nextLooping: boolean): void {
    isLooping.value = nextLooping
    synth?.setLooping(nextLooping)
  }

  function toggleLooping(): void {
    setLooping(!isLooping.value)
  }

  function setSynthMuted(muted: boolean): void {
    isSynthMuted.value = muted
    synth?.setMuted(muted)
  }

  function toggleSynthMute(): void {
    setSynthMuted(!isSynthMuted.value)
  }

  function setSourceMuted(muted: boolean): void {
    isSourceMuted.value = muted
    waveform?.setMuted(muted)
  }

  function toggleSourceMute(): void {
    setSourceMuted(!isSourceMuted.value)
  }

  return {
    isPlaying,
    isLooping,
    isSynthMuted,
    isSourceMuted,
    isSynthReady,
    isWaveformReady,
    currentTimeMs,
    durationMs,
    currentTick,
    timeSignature,
    currentBeat,
    barBeat,
    bindProject,
    setTimeSignature,
    registerSynth,
    unregisterSynth,
    markSynthReady,
    registerWaveform,
    unregisterWaveform,
    handleSynthPosition,
    handleSynthStateChanged,
    play,
    pause,
    togglePlayPause,
    stop,
    skipToStart,
    seekToMs,
    seekToTick,
    seekFromWaveform,
    setLooping,
    toggleLooping,
    setSynthMuted,
    toggleSynthMute,
    setSourceMuted,
    toggleSourceMute,
  }
})
