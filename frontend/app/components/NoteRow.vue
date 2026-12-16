<script setup lang="ts">
import { computed } from 'vue'
import { midiToNoteName } from '~/lib/format'
import {
  formatBeat,
  formatConfidence,
  formatPosition,
  noteOriginLabel,
  noteReviewLabel,
} from '~/lib/notes'
import type { Note } from '~/lib/schemas'

const props = defineProps<{ note: Note }>()

const pitchName = computed(() => midiToNoteName(props.note.pitch))
const confidenceLabel = computed(() => formatConfidence(props.note.confidence))
const positionLabel = computed(() => formatPosition(props.note.position))
const timingLabel = computed(
  () =>
    `${formatBeat(props.note.startBeat)} beat start · ${formatBeat(props.note.durationBeats)} beats`,
)
const originLabel = computed(() => noteOriginLabel(props.note))
const reviewLabel = computed(() => noteReviewLabel(props.note))
</script>

<template>
  <li
    class="min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken/60 p-3"
    data-testid="note-row"
    :data-note-id="props.note.id"
  >
    <div class="flex min-w-0 items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="text-sm font-semibold text-text-primary" data-testid="note-pitch">
            {{ pitchName }}
          </span>
          <span class="rt-numeric text-[11px] text-text-muted">MIDI {{ props.note.pitch }}</span>
        </div>
        <p class="mt-1 break-words text-xs text-text-secondary" data-testid="note-position">
          {{ positionLabel }}
        </p>
      </div>
      <div class="shrink-0 text-right">
        <p class="text-[11px] uppercase tracking-[0.08em] text-text-muted">Confidence</p>
        <p
          class="rt-numeric text-xs font-medium text-text-primary"
          data-testid="note-confidence"
        >
          {{ confidenceLabel }}
        </p>
      </div>
    </div>

    <p class="mt-2 text-[11px] text-text-muted" data-testid="note-timing">
      {{ timingLabel }}
    </p>

    <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-secondary">
      <span data-testid="note-origin">{{ originLabel }}</span>
      <span aria-hidden="true">·</span>
      <span data-testid="note-review">{{ reviewLabel }}</span>
    </div>

    <div v-if="props.note.flags.length > 0" class="mt-2 flex flex-wrap gap-1.5" data-testid="note-flags">
      <FlagBadge v-for="flag in props.note.flags" :key="flag" :flag="flag" />
    </div>
  </li>
</template>
