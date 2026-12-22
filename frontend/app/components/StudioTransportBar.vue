<script setup lang="ts">
import { AlertTriangle, Check, Gauge, Info, Pause, Play, Square } from 'lucide-vue-next'
import { computed, nextTick, ref } from 'vue'
import type {
  PracticeTransportEngineMode,
  PracticeTransportPlayback,
  PracticeTransportStatus,
} from '~/lib/practice-transport'
import {
  formatPlaybackSpeed,
  PLAYBACK_SPEED_OPTIONS,
  type PlaybackSpeed,
} from '~/lib/practice-speed'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'

type TransportPopover = 'speed' | null

const props = defineProps<{
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  selection: StudioSelection
  message: string | null
  playbackSpeed: PlaybackSpeed
  engineMode: PracticeTransportEngineMode | null
  compatibilityNotice: string | null
  canPlay: boolean
  canStop: boolean
}>()

const emit = defineEmits<{
  'toggle-play': []
  stop: []
  'change-speed': [speed: PlaybackSpeed]
}>()

const openPopover = ref<TransportPopover>(null)
const playLabel = computed(() => {
  if (props.playback === 'playing') return 'Pause'
  if (props.playback === 'paused') return 'Resume'
  return 'Play'
})
const playIcon = computed(() => (props.playback === 'playing' ? Pause : Play))
const isLoading = computed(() => props.status === 'idle' || props.status === 'loading')
const isUnavailable = computed(() => props.status === 'unavailable')
const unavailableMessage = computed(
  () => props.message || 'Audio playback is unavailable in this browser.',
)
const speedLabel = computed(() => formatPlaybackSpeed(props.playbackSpeed))
const isSpeedPopoverOpen = computed({
  get: () => openPopover.value === 'speed',
  set: (isOpen: boolean) => {
    openPopover.value = isOpen ? 'speed' : null
  },
})
const isCompatibilityMode = computed(
  () => props.engineMode === 'compatibility' && props.compatibilityNotice !== null,
)

function handleSpeedPopoverOpen(isOpen: boolean): void {
  isSpeedPopoverOpen.value = isOpen
}

function selectSpeed(speed: PlaybackSpeed): void {
  emit('change-speed', speed)
  openPopover.value = null
}

function handleSpeedOptionKeydown(event: KeyboardEvent, index: number): void {
  const optionCount = PLAYBACK_SPEED_OPTIONS.length
  let nextIndex: number | null = null
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    nextIndex = (index + 1) % optionCount
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + optionCount) % optionCount
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = optionCount - 1
  }
  if (nextIndex === null) return
  event.preventDefault()
  const nextOption = PLAYBACK_SPEED_OPTIONS[nextIndex]
  if (!nextOption) return
  emit('change-speed', nextOption.value)
  const group = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => {
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus()
  })
}
</script>

<template>
  <section
    class="pointer-events-auto absolute bottom-4 left-1/2 z-20 w-[min(640px,calc(100%-2rem))] -translate-x-1/2"
    aria-label="Practice Transport"
    data-testid="studio-transport"
  >
    <div
      class="flex flex-col gap-1.5 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-raised/95 p-2 shadow-[var(--rt-shadow-panel)] backdrop-blur"
      data-testid="studio-transport-bar"
    >
      <div class="flex flex-wrap items-center gap-2">
        <Button
          size="md"
          variant="primary"
          :disabled="!canPlay || isUnavailable"
          :aria-label="playLabel"
          aria-keyshortcuts="Space"
          data-testid="studio-transport-play"
          @click="emit('toggle-play')"
        >
          <Icon :icon="playIcon" :size="16" />
          {{ playLabel }}
        </Button>
        <IconButton
          label="Stop"
          size="md"
          variant="secondary"
          :disabled="!canStop || isUnavailable || isLoading"
          data-testid="studio-transport-stop"
          @click="emit('stop')"
        >
          <Icon :icon="Square" :size="16" />
        </IconButton>

        <span class="mx-0.5 h-7 w-px shrink-0 bg-border-subtle" aria-hidden="true" />

        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
          <div class="flex items-baseline gap-1.5">
            <span class="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
              Source Time
            </span>
            <output
              class="rt-numeric text-[13px] font-semibold text-text-primary"
              data-testid="studio-transport-source-time"
            >
              {{ formatStudioSourceClock(sourceSeconds) }}
            </output>
            <span class="rt-numeric text-[10px] text-text-muted">
              / {{ formatStudioTime(durationSeconds) }}
            </span>
          </div>
          <div class="flex items-baseline gap-1.5">
            <span class="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
              Score
            </span>
            <span
              class="rt-numeric truncate text-xs text-text-secondary"
              data-testid="studio-transport-score-position"
            >
              {{ formatStudioSelection(selection) }}
            </span>
          </div>
        </div>

        <Popover
          :is-open="isSpeedPopoverOpen"
          label="Playback Speed"
          content-class="w-44 p-1.5"
          @update:open="handleSpeedPopoverOpen"
        >
          <template #trigger>
            <button
              type="button"
              class="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-xs text-text-primary transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-overlay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45"
              :disabled="isUnavailable"
              :aria-label="`Playback Speed: ${speedLabel}`"
              data-testid="studio-speed-trigger"
            >
              <Icon :icon="Gauge" :size="16" />
              <span class="hidden sm:inline">Speed</span>
              <span class="rt-numeric" data-testid="studio-speed-value">{{ speedLabel }}</span>
            </button>
          </template>
          <p
            id="studio-speed-title"
            class="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted"
          >
            Playback Speed
          </p>
          <div
            role="radiogroup"
            aria-labelledby="studio-speed-title"
            class="flex flex-col gap-0.5"
            data-testid="studio-speed-popover"
          >
            <button
              v-for="(option, index) in PLAYBACK_SPEED_OPTIONS"
              :key="option.value"
              type="button"
              role="radio"
              :aria-checked="option.value === playbackSpeed ? 'true' : 'false'"
              :tabindex="option.value === playbackSpeed ? 0 : -1"
              :data-testid="`studio-speed-option-${option.value}`"
              class="flex w-full cursor-pointer items-center justify-between rounded-[var(--rt-radius-sm)] border border-transparent px-2 py-1.5 text-left transition-colors duration-[var(--rt-motion-fast)] hover:border-border-default hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :class="option.value === playbackSpeed ? 'bg-surface-raised text-text-primary' : 'text-text-secondary'"
              @click="selectSpeed(option.value)"
              @keydown="handleSpeedOptionKeydown($event, index)"
            >
              <span class="rt-numeric text-xs font-medium">{{ option.label }}</span>
              <Icon
                v-if="option.value === playbackSpeed"
                :icon="Check"
                :size="16"
                class="text-accent"
              />
            </button>
          </div>
        </Popover>

        <kbd
          class="hidden shrink-0 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 py-0.5 text-[10px] text-text-muted sm:inline-block"
          aria-hidden="true"
        >
          Space
        </kbd>
      </div>

      <p
        v-if="isCompatibilityMode"
        class="flex items-start gap-1.5 px-1 text-[11px] text-text-secondary"
        role="status"
        data-testid="studio-transport-compatibility"
      >
        <Icon :icon="Info" :size="16" class="mt-px text-accent" />
        <span>{{ compatibilityNotice }}</span>
      </p>

      <p
        v-if="isLoading"
        class="flex items-center gap-1.5 px-1 text-[11px] text-text-muted"
        role="status"
        data-testid="studio-transport-loading"
      >
        Preparing source audio…
      </p>
      <p
        v-else-if="isUnavailable"
        class="flex items-start gap-1.5 px-1 text-[11px] text-flag-out-text"
        role="alert"
        data-testid="studio-transport-unavailable"
      >
        <Icon :icon="AlertTriangle" :size="16" class="mt-px text-flag-out-text" />
        <span>{{ unavailableMessage }}</span>
      </p>
    </div>
  </section>
</template>
