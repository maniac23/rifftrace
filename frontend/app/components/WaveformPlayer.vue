<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import WaveSurfer from 'wavesurfer.js'
import { Pencil, Plus, Repeat, Volume2, VolumeX, X } from 'lucide-vue-next'
import type { Project } from '~/lib/schemas'
import { projectAudioUrl } from '~/lib/api'
import { midiToNoteName } from '~/lib/format'
import { FLAG_LABELS, formatBeat, hasActiveFlags } from '~/lib/notes'
import { observeThemeChange, readCssToken } from '~/lib/theme'
import {
  createDefaultLoopRegion,
  flagMarkerPercent,
  formatTransportClock,
  MIN_LOOP_REGION_MS,
  MS_PER_SECOND,
  PERCENT_SCALE,
  type LoopRegion,
} from '~/lib/transport'
import { useTransportStore, type WaveformMirror } from '~/stores/transport'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ (e: 'select-note', noteId: string): void }>()

const transport = useTransportStore()
const config = useRuntimeConfig()
const apiBase = String(config.public.apiBase).replace(/\/$/, '')

const container = ref<HTMLDivElement | null>(null)
const waveformArea = ref<HTMLDivElement | null>(null)
const isLoading = ref(true)
const isReady = ref(false)
const audioError = ref<string | null>(null)
const waveformDurationSec = ref(0)
const waveformTimeSec = ref(0)
const isWaveformPlaying = ref(false)
const isWaveformMuted = ref(false)
const isDrawingLoop = ref(false)
const draftStartMs = ref<number | null>(null)
const draftEndMs = ref<number | null>(null)

interface LoopDragState {
  kind: 'draw' | 'start' | 'end'
  pointerId: number
  anchorMs: number
  region: LoopRegion | null
}

const LOOP_KEY_STEP_MS = 100
const LOOP_KEY_STEP_LARGE_MS = 1000
const WAVEFORM_HEIGHT_PX = 72
const WAVEFORM_CURSOR_WIDTH_PX = 2
const WAVEFORM_BAR_WIDTH_PX = 2
const WAVEFORM_BAR_GAP_PX = 2
const WAVEFORM_BAR_RADIUS_PX = 2
const KEYBOARD_SEEK_FRACTION = 0.05
const KEYBOARD_SEEK_MIN_STEP_SECONDS = 0.1
const PAGE_SEEK_FRACTION = 0.1

let wavesurfer: WaveSurfer | null = null
let mirror: WaveformMirror | null = null
let isMounted = false
let stopThemeObserver: (() => void) | null = null
let activeDrag: LoopDragState | null = null

const durationSeconds = computed(() => {
  if (waveformDurationSec.value > 0) return waveformDurationSec.value
  return props.project.audio.durationSec
})

const audioUrl = computed(() => projectAudioUrl(apiBase, props.project.id))
const audioErrorText = computed(() =>
  audioError.value
    ? `${audioError.value} Check that the normalized Source Audio is available, then retry.`
    : '',
)
const muteLabel = computed(() =>
  transport.isSourceMuted ? 'Unmute Source Audio' : 'Mute Source Audio',
)

function msToPercent(timeMs: number): number {
  const totalMs = durationSeconds.value * MS_PER_SECOND
  if (totalMs <= 0) return 0
  return Math.max(0, Math.min(PERCENT_SCALE, (timeMs / totalMs) * PERCENT_SCALE))
}

const loopRegionStyle = computed(() => {
  const region = transport.loopRegion
  if (!region || durationSeconds.value <= 0) return null
  const left = msToPercent(region.startMs)
  const right = msToPercent(region.endMs)
  return {
    left: `${left}%`,
    width: `${right - left}%`,
  }
})
const loopStartPercent = computed(() =>
  msToPercent(transport.loopRegion?.startMs ?? 0),
)
const loopEndPercent = computed(() =>
  transport.loopRegion ? msToPercent(transport.loopRegion.endMs) : PERCENT_SCALE,
)
const draftRegionStyle = computed(() => {
  if (
    !isDrawingLoop.value ||
    draftStartMs.value === null ||
    draftEndMs.value === null ||
    durationSeconds.value <= 0
  ) {
    return null
  }
  const left = msToPercent(draftStartMs.value)
  const right = msToPercent(draftEndMs.value)
  return {
    left: `${left}%`,
    width: `${right - left}%`,
  }
})
const loopRegionSummary = computed(() => {
  const region = transport.loopRegion
  if (!region) return 'No loop region'
  return `Loop ${formatTransportClock(region.startMs)}–${formatTransportClock(region.endMs)}`
})

const markerFlags = computed(() => {
  const bpm = props.project.tempo.bpm
  const total = durationSeconds.value
  return props.project.notes
    .filter(hasActiveFlags)
    .map((note) => {
      const flag = note.flags[0]!
      const labels = note.flags.map((item) => FLAG_LABELS[item]).join(', ')
      return {
        noteId: note.id,
        flag,
        left: flagMarkerPercent(note.startBeat, bpm, total),
        title: `${midiToNoteName(note.pitch)} · beat ${formatBeat(note.startBeat)} · ${labels}`,
        label: `Flagged note ${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)}: ${labels}`,
      }
    })
})

function currentWaveformColors(): {
  waveColor: string
  progressColor: string
  cursorColor: string
} {
  return {
    waveColor: readCssToken('--rt-score-line') || readCssToken('--rt-score-ink-muted'),
    progressColor: readCssToken('--rt-score-cursor'),
    cursorColor: readCssToken('--rt-score-cursor'),
  }
}

function refreshWaveformTheme(): void {
  if (!wavesurfer) return
  wavesurfer.setOptions(currentWaveformColors())
}

function seekWaveformTo(seconds: number): void {
  if (!isReady.value || durationSeconds.value <= 0) return
  const clamped = Math.max(0, Math.min(seconds, durationSeconds.value))
  waveformTimeSec.value = clamped
  transport.seekFromWaveform(clamped)
}

function toggleDrawLoop(): void {
  if (!isReady.value) return
  isDrawingLoop.value = !isDrawingLoop.value
  draftStartMs.value = null
  draftEndMs.value = null
  activeDrag = null
}

function createLoopAtPlayhead(): void {
  if (!isReady.value || durationSeconds.value <= 0) return
  const region = createDefaultLoopRegion(
    transport.currentTimeMs,
    durationSeconds.value * MS_PER_SECOND,
  )
  if (!region) return
  transport.setLoopRegion(region.startMs, region.endMs)
  isDrawingLoop.value = false
  draftStartMs.value = null
  draftEndMs.value = null
  activeDrag = null
}

function positionToMs(clientX: number): number {
  const rect = waveformArea.value?.getBoundingClientRect()
  if (!rect || rect.width <= 0) return 0
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  return ratio * durationSeconds.value * MS_PER_SECOND
}

function capturePointer(event: PointerEvent): void {
  const target = event.currentTarget
  if (target instanceof HTMLElement) target.setPointerCapture(event.pointerId)
}

function handleDrawPointerDown(event: PointerEvent): void {
  if (!isDrawingLoop.value || !isReady.value || durationSeconds.value <= 0) return
  event.preventDefault()
  event.stopPropagation()
  const startMs = positionToMs(event.clientX)
  activeDrag = {
    kind: 'draw',
    pointerId: event.pointerId,
    anchorMs: startMs,
    region: null,
  }
  draftStartMs.value = startMs
  draftEndMs.value = startMs
  capturePointer(event)
}

function updateDrawDraft(clientX: number): void {
  if (!activeDrag || activeDrag.kind !== 'draw') return
  const currentMs = positionToMs(clientX)
  draftStartMs.value = Math.min(activeDrag.anchorMs, currentMs)
  draftEndMs.value = Math.max(activeDrag.anchorMs, currentMs)
}

function handleDrawPointerMove(event: PointerEvent): void {
  if (!activeDrag || activeDrag.kind !== 'draw' || activeDrag.pointerId !== event.pointerId) {
    return
  }
  updateDrawDraft(event.clientX)
}

function handleDrawPointerUp(event: PointerEvent): void {
  if (!activeDrag || activeDrag.kind !== 'draw' || activeDrag.pointerId !== event.pointerId) {
    return
  }
  updateDrawDraft(event.clientX)
  const startMs = draftStartMs.value ?? activeDrag.anchorMs
  const endMs = draftEndMs.value ?? activeDrag.anchorMs
  activeDrag = null
  draftStartMs.value = null
  draftEndMs.value = null
  if (endMs - startMs < MIN_LOOP_REGION_MS) return
  isDrawingLoop.value = false
  transport.setLoopRegion(startMs, endMs)
}

function handleDrawPointerCancel(event: PointerEvent): void {
  if (!activeDrag || activeDrag.kind !== 'draw' || activeDrag.pointerId !== event.pointerId) {
    return
  }
  activeDrag = null
  draftStartMs.value = null
  draftEndMs.value = null
}

function beginRegionResize(side: 'start' | 'end', event: PointerEvent): void {
  const region = transport.loopRegion
  if (!region || !isReady.value) return
  event.preventDefault()
  event.stopPropagation()
  activeDrag = {
    kind: side,
    pointerId: event.pointerId,
    anchorMs: positionToMs(event.clientX),
    region: { ...region },
  }
  capturePointer(event)
}

function updateRegionResize(event: PointerEvent): void {
  if (!activeDrag || activeDrag.kind === 'draw' || activeDrag.pointerId !== event.pointerId) {
    return
  }
  const region = activeDrag.region
  if (!region) return
  const totalMs = durationSeconds.value * MS_PER_SECOND
  const pointerMs = positionToMs(event.clientX)
  if (activeDrag.kind === 'start') {
    const nextStart = Math.max(
      0,
      Math.min(pointerMs, region.endMs - MIN_LOOP_REGION_MS),
    )
    transport.setLoopRegion(nextStart, region.endMs)
    return
  }
  const nextEnd = Math.min(
    totalMs,
    Math.max(pointerMs, region.startMs + MIN_LOOP_REGION_MS),
  )
  transport.setLoopRegion(region.startMs, nextEnd)
}

function endRegionResize(event: PointerEvent): void {
  if (!activeDrag || activeDrag.kind === 'draw' || activeDrag.pointerId !== event.pointerId) {
    return
  }
  updateRegionResize(event)
  activeDrag = null
}

function handleRegionKeydown(side: 'start' | 'end', event: KeyboardEvent): void {
  const region = transport.loopRegion
  if (!region) return
  const totalMs = durationSeconds.value * MS_PER_SECOND
  const stepMs = event.shiftKey ? LOOP_KEY_STEP_LARGE_MS : LOOP_KEY_STEP_MS
  let nextStart = region.startMs
  let nextEnd = region.endMs
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      if (side === 'start') nextStart -= stepMs
      else nextEnd -= stepMs
      break
    case 'ArrowRight':
    case 'ArrowUp':
      if (side === 'start') nextStart += stepMs
      else nextEnd += stepMs
      break
    case 'Home':
      if (side === 'start') nextStart = 0
      else nextEnd = region.startMs + MIN_LOOP_REGION_MS
      break
    case 'End':
      if (side === 'start') nextStart = region.endMs - MIN_LOOP_REGION_MS
      else nextEnd = totalMs
      break
    default:
      return
  }
  event.preventDefault()
  event.stopPropagation()
  if (side === 'start') {
    nextStart = Math.max(0, Math.min(nextStart, region.endMs - MIN_LOOP_REGION_MS))
  } else {
    nextEnd = Math.min(totalMs, Math.max(nextEnd, region.startMs + MIN_LOOP_REGION_MS))
  }
  transport.setLoopRegion(nextStart, nextEnd)
}

function handleWaveformKeydown(event: KeyboardEvent): void {
  if (!isReady.value || durationSeconds.value <= 0) return
  const step = Math.max(
    durationSeconds.value * KEYBOARD_SEEK_FRACTION,
    KEYBOARD_SEEK_MIN_STEP_SECONDS,
  )
  let target: number | null = null
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      target = waveformTimeSec.value - step
      break
    case 'ArrowRight':
    case 'ArrowUp':
      target = waveformTimeSec.value + step
      break
    case 'PageDown':
      target = waveformTimeSec.value - durationSeconds.value * PAGE_SEEK_FRACTION
      break
    case 'PageUp':
      target = waveformTimeSec.value + durationSeconds.value * PAGE_SEEK_FRACTION
      break
    case 'Home':
      target = 0
      break
    case 'End':
      target = durationSeconds.value
      break
    default:
      return
  }
  event.preventDefault()
  seekWaveformTo(target)
}

function teardownWaveform(): void {
  if (mirror) transport.unregisterWaveform(mirror)
  mirror = null
  if (wavesurfer) {
    wavesurfer.destroy()
    wavesurfer = null
  }
  isReady.value = false
  isWaveformPlaying.value = false
  isWaveformMuted.value = false
}

async function initWaveform(): Promise<void> {
  if (!isMounted) return
  teardownWaveform()
  audioError.value = null
  isLoading.value = true
  waveformTimeSec.value = 0
  waveformDurationSec.value = 0
  isDrawingLoop.value = false
  draftStartMs.value = null
  draftEndMs.value = null
  activeDrag = null
  await nextTick()
  if (!isMounted || !container.value) return

  const { waveColor, progressColor, cursorColor } = currentWaveformColors()

  let instance: WaveSurfer
  try {
    instance = WaveSurfer.create({
      container: container.value,
      url: audioUrl.value,
      height: WAVEFORM_HEIGHT_PX,
      waveColor,
      progressColor,
      cursorColor,
      cursorWidth: WAVEFORM_CURSOR_WIDTH_PX,
      barWidth: WAVEFORM_BAR_WIDTH_PX,
      barGap: WAVEFORM_BAR_GAP_PX,
      barRadius: WAVEFORM_BAR_RADIUS_PX,
      normalize: true,
      interact: true,
      dragToSeek: true,
    })
  } catch (error) {
    isLoading.value = false
    audioError.value =
      error instanceof Error ? error.message : 'The waveform player could not be initialized.'
    return
  }
  wavesurfer = instance

  instance.on('ready', (duration: number) => {
    if (wavesurfer !== instance) return
    isLoading.value = false
    isReady.value = true
    waveformDurationSec.value = Number.isFinite(duration) && duration > 0
      ? duration
      : props.project.audio.durationSec
    mirror = {
      play: () => instance.play(),
      pause: () => instance.pause(),
      setTimeSec: (seconds: number) => instance.setTime(seconds),
      getCurrentTimeSec: () => instance.getCurrentTime(),
      getDurationSec: () => {
        const value = instance.getDuration()
        return Number.isFinite(value) && value > 0 ? value : waveformDurationSec.value
      },
      isPlaying: () => instance.isPlaying(),
      setMuted: (isMuted: boolean) => {
        instance.setMuted(isMuted)
        isWaveformMuted.value = instance.getMuted()
      },
    }
    transport.registerWaveform(mirror)
  })

  instance.on('timeupdate', (currentTime: number) => {
    if (wavesurfer !== instance) return
    waveformTimeSec.value = Number.isFinite(currentTime) ? currentTime : 0
  })

  instance.on('play', () => {
    if (wavesurfer !== instance) return
    isWaveformPlaying.value = true
  })

  instance.on('pause', () => {
    if (wavesurfer !== instance) return
    isWaveformPlaying.value = false
  })

  instance.on('finish', () => {
    if (wavesurfer !== instance) return
    isWaveformPlaying.value = false
  })

  instance.on('interaction', (newTime: number) => {
    if (wavesurfer !== instance) return
    transport.seekFromWaveform(newTime)
  })

  instance.on('error', (error: Error) => {
    if (wavesurfer !== instance) return
    isLoading.value = false
    isReady.value = false
    isWaveformPlaying.value = false
    if (mirror) transport.unregisterWaveform(mirror)
    mirror = null
    const detail = error instanceof Error && error.message ? error.message : 'Source audio failed to load.'
    audioError.value = detail.endsWith('.') ? detail : `${detail}.`
  })
}

function retryLoad(): void {
  void initWaveform()
}

watch(
  () => props.project.id,
  () => {
    transport.bindProject(props.project.id)
    void initWaveform()
  },
)

watch(
  () => props.project.timeSignature,
  (signature) => transport.setTimeSignature(signature),
  { immediate: true, deep: true },
)

onMounted(() => {
  isMounted = true
  transport.bindProject(props.project.id)
  void initWaveform()
  stopThemeObserver = observeThemeChange(refreshWaveformTheme)
})

onBeforeUnmount(() => {
  isMounted = false
  stopThemeObserver?.()
  stopThemeObserver = null
  teardownWaveform()
})
</script>

<template>
  <section
    class="rounded-lg border border-[var(--rt-border-subtle)] bg-[var(--rt-surface-raised)] p-4"
    aria-label="Waveform player"
    data-testid="waveform-player"
    :data-ready="isReady"
    :data-playing="isWaveformPlaying"
    :data-current-time-sec="waveformTimeSec.toFixed(3)"
    :data-duration-sec="durationSeconds.toFixed(3)"
    :data-source-muted="transport.isSourceMuted"
    :data-waveform-muted="isWaveformMuted"
    :data-marker-count="markerFlags.length"
    :data-has-loop-region="transport.loopRegion ? 'true' : 'false'"
    :data-loop-start-ms="transport.loopRegion ? Math.round(transport.loopRegion.startMs) : ''"
    :data-loop-end-ms="transport.loopRegion ? Math.round(transport.loopRegion.endMs) : ''"
    :data-looping="transport.isLooping"
  >
    <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <h2 class="text-sm font-semibold text-[var(--rt-text-primary)]">Source Audio</h2>
        <span
          class="rt-numeric text-xs text-[var(--rt-text-muted)]"
          data-testid="waveform-duration"
        >{{ formatTransportClock(durationSeconds * 1000) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          :pressed="transport.isSourceMuted"
          :aria-label="muteLabel"
          :title="muteLabel"
          data-testid="source-mute-toggle"
          @click="transport.toggleSourceMute"
        >
          <Icon :icon="transport.isSourceMuted ? VolumeX : Volume2" :size="16" />
          <span data-testid="source-mute-label">{{ transport.isSourceMuted ? 'Source muted' : 'Source audio' }}</span>
        </Button>
      </div>
    </header>

    <ErrorBanner
      v-if="audioError"
      title="Couldn't load Source Audio"
      :message="audioErrorText"
      tone="error"
      data-testid="waveform-error"
    >
      <Button variant="secondary" size="sm" data-testid="waveform-retry" @click="retryLoad">
        Retry
      </Button>
    </ErrorBanner>

    <div v-else ref="waveformArea" class="relative">
      <div
        ref="container"
        class="rt-waveform relative h-[72px] w-full cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rt-focus)]"
        data-testid="waveform-surface"
        role="slider"
        tabindex="0"
        aria-label="Source Audio waveform seek bar"
        :aria-valuemin="0"
        :aria-valuemax="durationSeconds"
        :aria-valuenow="waveformTimeSec"
        :aria-valuetext="formatTransportClock(waveformTimeSec * 1000)"
        @keydown="handleWaveformKeydown"
      />

      <div
        v-if="loopRegionStyle && transport.loopRegion"
        class="pointer-events-none absolute inset-y-0 z-10"
        :style="loopRegionStyle"
        data-testid="loop-region"
        :data-enabled="transport.isLooping"
        :data-start-ms="Math.round(transport.loopRegion.startMs)"
        :data-end-ms="Math.round(transport.loopRegion.endMs)"
        aria-hidden="true"
      >
        <div
          class="absolute inset-0 border-x-2 transition-colors duration-[var(--rt-motion-fast)]"
          :class="
            transport.isLooping
              ? 'border-accent bg-accent/20'
              : 'border-dashed border-border-strong bg-border-strong/15'
          "
        />
        <span
          class="absolute left-1 top-1 rounded-[var(--rt-radius-xs)] bg-surface-overlay/90 px-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary"
        >
          Loop
        </span>
      </div>

      <div
        v-if="draftRegionStyle"
        class="pointer-events-none absolute inset-y-0 z-20 border-x-2 border-dashed border-accent bg-accent/10"
        :style="draftRegionStyle"
        data-testid="loop-region-draft"
        aria-hidden="true"
      />

      <div
        v-if="transport.loopRegion"
        class="absolute inset-y-0 z-30 w-6 -translate-x-1/2 cursor-ew-resize touch-none rounded-[var(--rt-radius-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rt-focus)]"
        :style="{ left: `${loopStartPercent}%` }"
        role="slider"
        tabindex="0"
        aria-label="Loop Region start"
        :aria-valuemin="0"
        :aria-valuemax="durationSeconds"
        :aria-valuenow="transport.loopRegion.startMs / 1000"
        :aria-valuetext="formatTransportClock(transport.loopRegion.startMs)"
        data-testid="loop-region-start"
        @pointerdown="beginRegionResize('start', $event)"
        @pointermove="updateRegionResize"
        @pointerup="endRegionResize"
        @pointercancel="endRegionResize"
        @keydown="handleRegionKeydown('start', $event)"
      >
        <span
          class="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-[var(--rt-radius-pill)] bg-accent shadow-[0_0_0_1px_var(--rt-surface-raised)]"
        />
      </div>

      <div
        v-if="transport.loopRegion"
        class="absolute inset-y-0 z-30 w-6 -translate-x-1/2 cursor-ew-resize touch-none rounded-[var(--rt-radius-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rt-focus)]"
        :style="{ left: `${loopEndPercent}%` }"
        role="slider"
        tabindex="0"
        aria-label="Loop Region end"
        :aria-valuemin="0"
        :aria-valuemax="durationSeconds"
        :aria-valuenow="transport.loopRegion.endMs / 1000"
        :aria-valuetext="formatTransportClock(transport.loopRegion.endMs)"
        data-testid="loop-region-end"
        @pointerdown="beginRegionResize('end', $event)"
        @pointermove="updateRegionResize"
        @pointerup="endRegionResize"
        @pointercancel="endRegionResize"
        @keydown="handleRegionKeydown('end', $event)"
      >
        <span
          class="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-[var(--rt-radius-pill)] bg-accent shadow-[0_0_0_1px_var(--rt-surface-raised)]"
        />
      </div>

      <div
        v-if="isDrawingLoop"
        class="absolute inset-0 z-40 cursor-crosshair touch-none"
        data-testid="loop-region-draw-overlay"
        aria-label="Drag across the waveform to set a Loop Region"
        @pointerdown="handleDrawPointerDown"
        @pointermove="handleDrawPointerMove"
        @pointerup="handleDrawPointerUp"
        @pointercancel="handleDrawPointerCancel"
      />

      <div
        v-if="markerFlags.length"
        class="pointer-events-none absolute inset-0 z-30"
        data-testid="waveform-flag-markers"
      >
        <button
          v-for="marker in markerFlags"
          :key="marker.noteId"
          type="button"
          class="group pointer-events-auto absolute top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rt-focus)]"
          :style="{ left: `${marker.left}%` }"
          :title="marker.title"
          :aria-label="marker.label"
          data-testid="waveform-flag-marker"
          :data-flag="marker.flag"
          :data-note-id="marker.noteId"
          @click="emit('select-note', marker.noteId)"
        >
          <FlagBadge :flag="marker.flag" variant="marker" test-id="waveform-flag-badge" />
        </button>
      </div>
      <div
        v-if="isLoading"
        class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-md bg-[var(--rt-surface-sunken)]/60 text-xs text-[var(--rt-text-muted)]"
        data-testid="waveform-loading"
      >
        Loading waveform…
      </div>
    </div>

    <div
      v-if="!audioError"
      class="mt-3 flex flex-wrap items-center gap-2"
      data-testid="loop-region-controls"
    >
      <Button
        variant="secondary"
        size="sm"
        :disabled="!isReady || durationSeconds * 1000 < MIN_LOOP_REGION_MS"
        data-testid="loop-region-create"
        @click="createLoopAtPlayhead"
      >
        <Icon :icon="Plus" :size="16" />
        Loop at playhead
      </Button>
      <Button
        variant="secondary"
        size="sm"
        :pressed="isDrawingLoop"
        :disabled="!isReady || durationSeconds <= 0"
        data-testid="loop-region-draw-toggle"
        @click="toggleDrawLoop"
      >
        <Icon :icon="isDrawingLoop ? X : Pencil" :size="16" />
        {{ isDrawingLoop ? 'Cancel loop draw' : 'Draw loop region' }}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        :pressed="transport.isLooping"
        :disabled="!transport.isSynthReady"
        data-testid="waveform-loop-toggle"
        @click="transport.toggleLooping"
      >
        <Icon :icon="Repeat" :size="16" />
        {{ transport.isLooping ? 'Loop enabled' : 'Loop disabled' }}
      </Button>
      <Button
        v-if="transport.loopRegion"
        variant="ghost"
        size="sm"
        data-testid="loop-region-clear"
        @click="transport.clearLoopRegion"
      >
        <Icon :icon="X" :size="16" />
        Clear loop region
      </Button>
      <span
        class="rt-numeric text-xs text-[var(--rt-text-muted)]"
        role="status"
        aria-live="polite"
        data-testid="loop-region-summary"
        :data-has-loop-region="transport.loopRegion ? 'true' : 'false'"
      >{{ loopRegionSummary }}</span>
    </div>
    <p v-if="!audioError" class="mt-2 text-xs text-[var(--rt-text-muted)]">
      Click or drag the waveform to seek. Flag markers follow the project Tempo. Drag with Draw
      loop region to set a session-only range, or use Loop at playhead and adjust the handles with
      the arrow keys.
    </p>
  </section>
</template>

<style scoped>
.rt-waveform :deep(::part(scroll)) {
  scrollbar-width: none;
}
</style>
