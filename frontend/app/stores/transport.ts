import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { TimeSignature } from '~/lib/schemas'
import {
  clampTimeMs,
  clampTimeToLoopRegion,
  computeBarBeat,
  DRIFT_CORRECTION_HALF_MS,
  DRIFT_CORRECTION_MS,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  normalizeLoopRegion,
  SEEK_CONSTRAINT_EPSILON_MS,
  SEEK_ECHO_TOLERANCE_MS,
  SEEK_ECHO_TOLERANCE_TICKS,
  shouldCorrectDrift,
  TICKS_PER_QUARTER,
  type LoopRegion,
} from '~/lib/transport'

const DEFAULT_TIME_SIGNATURE_NUMERATOR = 4
const DEFAULT_TIME_SIGNATURE_DENOMINATOR = 4
const WAVEFORM_END_EPSILON_SECONDS = 0.02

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
  setPlaybackRange?(range: LoopRegion | null): void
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
  const loopRegion = ref<LoopRegion | null>(null)
  const isSynthMuted = ref(false)
  const isSourceMuted = ref(false)
  const isSynthReady = ref(false)
  const isWaveformReady = ref(false)
  const currentTimeMs = ref(0)
  const durationMs = ref(0)
  const currentTick = ref(0)
  const timeSignature = ref<TimeSignature>({
    numerator: DEFAULT_TIME_SIGNATURE_NUMERATOR,
    denominator: DEFAULT_TIME_SIGNATURE_DENOMINATOR,
  })

  let synth: SynthTransportEngine | null = null
  let waveform: WaveformMirror | null = null
  let activeProjectId: string | null = null
  let isWaveformPlayPending = false
  let pendingPausedSeek: { timeMs: number | null; tick: number | null } | null = null

  const currentBeat = computed(() => currentTick.value / TICKS_PER_QUARTER)
  const barBeat = computed(() => computeBarBeat(currentBeat.value, timeSignature.value))

  function bindProject(projectId: string): void {
    if (activeProjectId === projectId) return
    activeProjectId = projectId
    isPlaying.value = false
    isLooping.value = false
    loopRegion.value = null
    isSynthMuted.value = false
    isSourceMuted.value = false
    currentTimeMs.value = 0
    durationMs.value = 0
    currentTick.value = 0
    pendingPausedSeek = null
    synth?.setPlaybackRange?.(null)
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

  function syncWaveformToSynth(isForced = false): void {
    if (!waveform) return
    const durationSeconds = waveform.getDurationSec()
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return
    const durationMs = durationSeconds * MS_PER_SECOND
    const masterMs = Math.max(currentTimeMs.value, 0)
    const mirrorMs = waveform.getCurrentTimeSec() * MS_PER_SECOND
    if (masterMs >= durationMs) {
      if (isForced && mirrorMs < durationMs - DRIFT_CORRECTION_HALF_MS) {
        waveform.setTimeSec(durationSeconds)
      }
      return
    }
    const targetSeconds = masterMs / MS_PER_SECOND
    if (isForced || shouldCorrectDrift(masterMs, mirrorMs)) {
      waveform.setTimeSec(targetSeconds)
    }
    if (isPlaying.value) ensureWaveformPlaying()
  }

  function ensureWaveformPlaying(): void {
    if (!isPlaying.value || !waveform || isWaveformPlayPending) return
    if (waveform.isPlaying()) return
    const durationSeconds = waveform.getDurationSec()
    const targetSeconds = currentTimeMs.value / MS_PER_SECOND
    if (
      durationSeconds > 0 &&
      targetSeconds >= durationSeconds - WAVEFORM_END_EPSILON_SECONDS
    ) {
      return
    }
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
    pendingPausedSeek = null
    isSynthReady.value = false
    const endTime = engine.getDurationMs()
    if (Number.isFinite(endTime) && endTime > 0) durationMs.value = endTime
    engine.setPlaybackRange?.(isLooping.value ? loopRegion.value : null)
    engine.setLooping(isLooping.value)
    engine.setMuted(isSynthMuted.value)
  }

  function unregisterSynth(engine: SynthTransportEngine): void {
    if (synth !== engine) return
    synth = null
    pendingPausedSeek = null
    isSynthReady.value = false
    isPlaying.value = false
    isWaveformPlayPending = false
    waveform?.pause()
  }

  function markSynthReady(): void {
    isSynthReady.value = true
  }

  function expectPausedSynthPosition(timeMs: number): void {
    if (isPlaying.value) return
    const safeTime = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0
    pendingPausedSeek = { timeMs: safeTime, tick: null }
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

  function matchesPendingPausedSeek(update: SynthPositionUpdate): boolean {
    if (!pendingPausedSeek) return true
    const isMatchingTime =
      pendingPausedSeek.timeMs !== null &&
      Math.abs(update.currentTimeMs - pendingPausedSeek.timeMs) <= SEEK_ECHO_TOLERANCE_MS
    const isMatchingTick =
      pendingPausedSeek.tick !== null &&
      Math.abs(update.currentTick - pendingPausedSeek.tick) <= SEEK_ECHO_TOLERANCE_TICKS
    return isMatchingTime || isMatchingTick
  }

  function handleSynthPosition(update: SynthPositionUpdate): void {
    // alphaTab emits asynchronous seek echoes and snaps to the beat start when pausing.
    // While paused with an explicit seek pending, only matching updates may win.
    if (
      !isPlaying.value &&
      synth &&
      isSynthReady.value &&
      pendingPausedSeek !== null &&
      !matchesPendingPausedSeek(update)
    ) {
      return
    }
    const previousTimeMs = currentTimeMs.value
    if (Number.isFinite(update.durationMs) && update.durationMs >= 0) {
      durationMs.value = update.durationMs
    }
    currentTimeMs.value = clampToDuration(update.currentTimeMs)
    if (Number.isFinite(update.currentTick)) currentTick.value = update.currentTick
    const isLoopWrap =
      isPlaying.value &&
      isLooping.value &&
      loopRegion.value !== null &&
      previousTimeMs > update.currentTimeMs + DRIFT_CORRECTION_MS
    syncWaveformToSynth(Boolean(update.isSeek) || isLoopWrap || !isPlaying.value)
  }

  function handleSynthStateChanged(
    isSynthPlaying: boolean,
    hasSynthStopped: boolean,
  ): void {
    isPlaying.value = isSynthPlaying
    if (isSynthPlaying) {
      pendingPausedSeek = null
      syncWaveformToSynth(true)
      return
    }
    waveform?.pause()
    if (hasSynthStopped && pendingPausedSeek === null) {
      currentTimeMs.value = 0
      currentTick.value = 0
      pendingPausedSeek = { timeMs: 0, tick: null }
      waveform?.setTimeSec(0)
    }
  }

  function play(): boolean {
    if (!synth || !isSynthReady.value) return false
    if (isPlaying.value) return true
    pendingPausedSeek = null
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
    pendingPausedSeek = { timeMs: 0, tick: null }
    waveform?.pause()
    waveform?.setTimeSec(0)
  }

  function skipToStart(): void {
    if (isLooping.value && loopRegion.value) {
      seekToMs(loopRegion.value.startMs)
      return
    }
    if (!isPlaying.value) pendingPausedSeek = { timeMs: 0, tick: null }
    if (synth && isSynthReady.value) synth.setTimeMs(0)
    currentTimeMs.value = 0
    currentTick.value = 0
    syncWaveformToSynth(true)
  }

  function loopConstrainedTime(timeMs: number): number {
    const durationClamped = clampToDuration(timeMs)
    if (!isLooping.value || !loopRegion.value) return durationClamped
    return clampToDuration(clampTimeToLoopRegion(durationClamped, loopRegion.value))
  }

  function seekToMs(timeMs: number): void {
    const nextTime = loopConstrainedTime(timeMs)
    if (!isPlaying.value) pendingPausedSeek = { timeMs: nextTime, tick: null }
    if (synth && isSynthReady.value) {
      synth.setTimeMs(nextTime)
      const nextTick = synth.getTick()
      if (Number.isFinite(nextTick)) currentTick.value = nextTick
    }
    const actualTime = synth && isSynthReady.value ? synth.getTimeMs() : nextTime
    currentTimeMs.value = loopConstrainedTime(actualTime)
    syncWaveformToSynth(true)
  }

  function seekToTick(tick: number): void {
    if (!synth || !isSynthReady.value) return
    const safeTick = Number.isFinite(tick) ? Math.max(0, tick) : 0
    if (!isPlaying.value) pendingPausedSeek = { timeMs: null, tick: safeTick }
    synth.setTickPosition(safeTick)
    const nextTime = synth.getTimeMs()
    const nextTick = synth.getTick()
    const constrainedTime = loopConstrainedTime(nextTime)
    if (isLooping.value && loopRegion.value && constrainedTime !== clampToDuration(nextTime)) {
      seekToMs(constrainedTime)
      return
    }
    currentTimeMs.value = constrainedTime
    if (Number.isFinite(nextTick)) currentTick.value = nextTick
    else currentTick.value = safeTick
    syncWaveformToSynth(true)
  }

  function stepBeat(direction: 1 | -1, bpm: number): void {
    if (synth && isSynthReady.value) {
      seekToTick(currentTick.value + direction * TICKS_PER_QUARTER)
      return
    }
    const stepMs =
      Number.isFinite(bpm) && bpm > 0 ? (MS_PER_MINUTE / bpm) * direction : 0
    seekToMs(currentTimeMs.value + stepMs)
  }

  function seekFromWaveform(seconds: number): void {
    if (!Number.isFinite(seconds)) return
    seekToMs(seconds * MS_PER_SECOND)
  }

  function applyLoopState(): void {
    synth?.setPlaybackRange?.(isLooping.value ? loopRegion.value : null)
    synth?.setLooping(isLooping.value)
  }

  function constrainPlaybackToLoop(): void {
    if (!isLooping.value || !loopRegion.value) return
    const target = loopConstrainedTime(currentTimeMs.value)
    if (Math.abs(target - currentTimeMs.value) > SEEK_CONSTRAINT_EPSILON_MS) {
      seekToMs(target)
    }
  }

  function setLooping(isNextLooping: boolean): void {
    isLooping.value = isNextLooping
    applyLoopState()
    constrainPlaybackToLoop()
  }

  function toggleLooping(): void {
    setLooping(!isLooping.value)
  }

  function setLoopRegion(startMs: number, endMs: number): void {
    const normalized = normalizeLoopRegion(startMs, endMs, durationMs.value)
    if (!normalized) return
    loopRegion.value = normalized
    applyLoopState()
    constrainPlaybackToLoop()
  }

  function clearLoopRegion(): void {
    loopRegion.value = null
    setLooping(false)
  }

  function setSynthMuted(isMuted: boolean): void {
    isSynthMuted.value = isMuted
    synth?.setMuted(isMuted)
  }

  function toggleSynthMute(): void {
    setSynthMuted(!isSynthMuted.value)
  }

  function setSourceMuted(isMuted: boolean): void {
    isSourceMuted.value = isMuted
    waveform?.setMuted(isMuted)
  }

  function toggleSourceMute(): void {
    setSourceMuted(!isSourceMuted.value)
  }

  return {
    isPlaying,
    isLooping,
    loopRegion,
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
    expectPausedSynthPosition,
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
    stepBeat,
    applyLoopState,
    setLooping,
    toggleLooping,
    setLoopRegion,
    clearLoopRegion,
    setSynthMuted,
    toggleSynthMute,
    setSourceMuted,
    toggleSourceMute,
  }
})
