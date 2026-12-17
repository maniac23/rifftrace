<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import {
  countFlaggedNotes,
  formatNoteCountLabel,
  hasActiveFlags,
} from '~/lib/notes'
import type { Note } from '~/lib/schemas'

const NOTE_FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'flagged', label: 'Flagged' },
] as const

type NoteFilter = (typeof NOTE_FILTER_OPTIONS)[number]['value']
const ALL_FILTER: NoteFilter = 'all'
const FLAGGED_FILTER: NoteFilter = 'flagged'

const props = withDefaults(
  defineProps<{
    notes: Note[]
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const rowElements = new Map<string, HTMLElement>()
const orderedNotes = computed(() =>
  [...props.notes].sort(
    (first, second) =>
      first.startBeat - second.startBeat ||
      second.pitch - first.pitch ||
      first.id.localeCompare(second.id),
  ),
)
const flaggedNotesCount = computed(() => countFlaggedNotes(props.notes))
const hasFlaggedNotes = computed(() => flaggedNotesCount.value > 0)
const activeFilter = ref<NoteFilter>(hasFlaggedNotes.value ? FLAGGED_FILTER : ALL_FILTER)
const visibleNotes = computed(() =>
  activeFilter.value === FLAGGED_FILTER
    ? orderedNotes.value.filter((note) => hasActiveFlags(note))
    : orderedNotes.value,
)
const selectedNote = computed(
  () => props.notes.find((note) => note.id === props.selectedNoteId) ?? null,
)
const filterOptions = computed(() =>
  NOTE_FILTER_OPTIONS.map((option) => ({
    ...option,
    count: option.value === FLAGGED_FILTER ? flaggedNotesCount.value : props.notes.length,
  })),
)
const filterCount = computed(() =>
  activeFilter.value === FLAGGED_FILTER ? flaggedNotesCount.value : props.notes.length,
)

watch(
  () => props.notes.length,
  (length, previousLength) => {
    if (previousLength === 0 && length > 0) {
      activeFilter.value = hasFlaggedNotes.value ? FLAGGED_FILTER : ALL_FILTER
    }
  },
)

watch(
  selectedNote,
  (note) => {
    if (note && !hasActiveFlags(note) && activeFilter.value === FLAGGED_FILTER) {
      activeFilter.value = ALL_FILTER
    }
  },
  { immediate: true },
)

function setRowElement(
  noteId: string,
  element: Element | ComponentPublicInstance | null,
): void {
  if (element instanceof HTMLElement) rowElements.set(noteId, element)
  else rowElements.delete(noteId)
}

function scrollSelectedIntoView(noteId: string): void {
  const row = rowElements.get(noteId)
  if (!row) return
  const shouldReduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  row.scrollIntoView({
    block: 'nearest',
    behavior: shouldReduceMotion ? 'auto' : 'smooth',
  })
}

watch(
  () => [props.selectedNoteId, activeFilter.value, visibleNotes.value.length] as const,
  async ([noteId]) => {
    if (!noteId) return
    await nextTick()
    scrollSelectedIntoView(noteId)
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="min-w-0">
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div
        class="inline-flex rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-0.5"
        role="group"
        aria-label="Filter notes"
      >
        <button
          v-for="option in filterOptions"
          :key="option.value"
          type="button"
          class="inline-flex h-7 items-center gap-1 rounded-[var(--rt-radius-sm)] px-2 text-[11px] font-medium transition-colors duration-[var(--rt-motion-fast)]"
          :class="
            activeFilter === option.value
              ? 'bg-surface-raised text-text-primary shadow-[var(--rt-shadow-panel)]'
              : 'text-text-muted hover:text-text-primary'
          "
          :aria-pressed="activeFilter === option.value"
          :data-testid="`note-filter-${option.value}`"
          @click="activeFilter = option.value"
        >
          {{ option.label }}
          <span class="rt-numeric text-text-muted">{{ option.count }}</span>
        </button>
      </div>
      <span class="text-[11px] text-text-muted" data-testid="note-filter-count">
        {{ formatNoteCountLabel(filterCount) }}
      </span>
    </div>

    <p
      v-if="visibleNotes.length === 0"
      class="rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3 text-xs leading-relaxed text-text-muted"
      data-testid="note-list-empty-filter"
    >
      No flagged notes. Switch to All to review every note.
    </p>

    <ul
      v-else
      class="rt-scrollbar flex max-h-96 min-w-0 flex-col gap-2 overflow-y-auto pr-1"
      aria-label="Project notes"
      data-testid="note-list"
    >
      <li
        v-for="note in visibleNotes"
        :key="note.id"
        :ref="(element) => setRowElement(note.id, element)"
        class="min-w-0"
      >
        <NoteRow
          :note="note"
          :is-selected="note.id === props.selectedNoteId"
          @select-note="emit('select-note', note.id)"
        />
      </li>
    </ul>
  </div>
</template>
