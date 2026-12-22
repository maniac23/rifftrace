<script setup lang="ts">
import { AlertTriangle, Pause, Play, Square } from 'lucide-vue-next'
import { computed } from 'vue'
import type {
  PracticeTransportPlayback,
  PracticeTransportStatus,
} from '~/lib/practice-transport'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'

const props = defineProps<{
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  selection: StudioSelection
  message: string | null
  canPlay: boolean
  canStop: boolean
}>()

const emit = defineEmits<{
  'toggle-play': []
  stop: []
}>()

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

        <kbd
          class="hidden shrink-0 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 py-0.5 text-[10px] text-text-muted sm:inline-block"
          aria-hidden="true"
        >
          Space
        </kbd>
      </div>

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
