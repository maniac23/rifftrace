<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import WaveSurfer from 'wavesurfer.js'
import { Volume2, VolumeX } from 'lucide-vue-next'
import type { Project } from '~/lib/schemas'
import { projectAudioUrl } from '~/lib/api'
import { midiToNoteName } from '~/lib/format'
import { FLAG_LABELS, formatBeat, hasActiveFlags } from '~/lib/notes'
import { observeThemeChange, readCssToken } from '~/lib/theme'
import { flagMarkerPercent, formatTransportClock } from '~/lib/transport'
import { useTransportStore, type WaveformMirror } from '~/stores/transport'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ (e: 'select-note', noteId: string): void }>()

const transport = useTransportStore()
const config = useRuntimeConfig()
const apiBase = String(config.public.apiBase).replace(/\/$/, '')

const container = ref<HTMLDivElement | null>(null)
const isLoading = ref(true)
const isReady = ref(false)
const audioError = ref<string | null>(null)
const waveformDurationSec = ref(0)
const waveformTimeSec = ref(0)
const isWaveformPlaying = ref(false)
const isWaveformMuted = ref(false)

let wavesurfer: WaveSurfer | null = null
let mirror: WaveformMirror | null = null
let isMounted = false
let stopThemeObserver: (() => void) | null = null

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

function handleWaveformKeydown(event: KeyboardEvent): void {
  if (!isReady.value || durationSeconds.value <= 0) return
  const step = Math.max(durationSeconds.value * 0.05, 0.1)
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
      target = waveformTimeSec.value - durationSeconds.value * 0.1
      break
    case 'PageUp':
      target = waveformTimeSec.value + durationSeconds.value * 0.1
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
  await nextTick()
  if (!isMounted || !container.value) return

  const { waveColor, progressColor, cursorColor } = currentWaveformColors()

  let instance: WaveSurfer
  try {
    instance = WaveSurfer.create({
      container: container.value,
      url: audioUrl.value,
      height: 72,
      waveColor,
      progressColor,
      cursorColor,
      cursorWidth: 2,
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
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
      setMuted: (muted: boolean) => {
        instance.setMuted(muted)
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

    <div v-else class="relative">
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
        v-if="markerFlags.length"
        class="pointer-events-none absolute inset-0"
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
        class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-[var(--rt-surface-sunken)]/60 text-xs text-[var(--rt-text-muted)]"
        data-testid="waveform-loading"
      >
        Loading waveform…
      </div>
    </div>
    <p v-if="!audioError" class="mt-2 text-xs text-[var(--rt-text-muted)]">
      Click or drag the waveform to seek. Flag markers follow the project Tempo.
    </p>
  </section>
</template>

<style scoped>
.rt-waveform :deep(::part(scroll)) {
  scrollbar-width: none;
}
</style>
