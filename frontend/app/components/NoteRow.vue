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

const props = withDefaults(
  defineProps<{
    note: Note
    isSelected?: boolean
  }>(),
  { isSelected: false },
)

const emit = defineEmits<{ 'select-note': [] }>()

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
  <li class="min-w-0">
    <button
      type="button"
      class="block w-full min-w-0 rounded-[var(--rt-radius-md)] border p-3 text-left transition-colors duration-[var(--rt-motion-fast)]"
      :class="
        props.isSelected
          ? 'border-accent bg-score-selection-bg shadow-[inset_3px_0_0_var(--rt-accent)]'
          : 'border-border-subtle bg-surface-sunken/60 hover:border-border-default hover:bg-surface-raised'
      "
      :aria-pressed="props.isSelected"
      data-testid="note-row"
      :data-note-id="props.note.id"
      :data-selected="props.isSelected ? 'true' : undefined"
      @click="emit('select-note')"
    >
      <span class="flex min-w-0 items-start justify-between gap-3">
        <span class="min-w-0">
          <span class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span class="text-sm font-semibold text-text-primary" data-testid="note-pitch">
              {{ pitchName }}
            </span>
            <span class="rt-numeric text-[11px] text-text-muted">MIDI {{ props.note.pitch }}</span>
          </span>
          <span class="mt-1 block break-words text-xs text-text-secondary" data-testid="note-position">
            {{ positionLabel }}
          </span>
        </span>
        <span class="shrink-0 text-right">
          <span class="block text-[11px] uppercase tracking-[0.08em] text-text-muted">
            Confidence
          </span>
          <span
            class="rt-numeric block text-xs font-medium text-text-primary"
            data-testid="note-confidence"
          >
            {{ confidenceLabel }}
          </span>
        </span>
      </span>

      <span class="mt-2 block text-[11px] text-text-muted" data-testid="note-timing">
        {{ timingLabel }}
      </span>

      <span class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-secondary">
        <span data-testid="note-origin">{{ originLabel }}</span>
        <span aria-hidden="true">·</span>
        <span data-testid="note-review">{{ reviewLabel }}</span>
      </span>

      <span
        v-if="props.note.flags.length > 0"
        class="mt-2 flex flex-wrap gap-1.5"
        data-testid="note-flags"
      >
        <FlagBadge v-for="flag in props.note.flags" :key="flag" :flag="flag" />
      </span>
    </button>
  </li>
</template>
