<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { formatNoteCountLabel } from '~/lib/notes'
import type { Note } from '~/lib/schemas'

type NoteFilter = 'all' | 'flagged'

const NOTE_FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'flagged', label: 'Flagged' },
] as const satisfies readonly { value: NoteFilter; label: string }[]

const props = withDefaults(
  defineProps<{
    notes: Note[]
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const listRef = ref<HTMLElement | null>(null)
const orderedNotes = computed(() =>
  [...props.notes].sort(
    (first, second) =>
      first.startBeat - second.startBeat ||
      second.pitch - first.pitch ||
      first.id.localeCompare(second.id),
  ),
)
const flaggedNotesCount = computed(
  () => props.notes.filter((note) => note.flags.length > 0).length,
)
const hasFlaggedNotes = computed(() => flaggedNotesCount.value > 0)
const activeFilter = ref<NoteFilter>(hasFlaggedNotes.value ? 'flagged' : 'all')
const visibleNotes = computed(() =>
  activeFilter.value === 'flagged'
    ? orderedNotes.value.filter((note) => note.flags.length > 0)
    : orderedNotes.value,
)
const selectedNote = computed(
  () => props.notes.find((note) => note.id === props.selectedNoteId) ?? null,
)
const filterCount = computed(() =>
  activeFilter.value === 'flagged' ? flaggedNotesCount.value : props.notes.length,
)

watch(
  () => props.notes.length,
  (length, previousLength) => {
    if (previousLength === 0 && length > 0) {
      activeFilter.value = hasFlaggedNotes.value ? 'flagged' : 'all'
    }
  },
)

watch(
  selectedNote,
  (note) => {
    if (note && note.flags.length === 0 && activeFilter.value === 'flagged') {
      activeFilter.value = 'all'
    }
  },
  { immediate: true },
)

function scrollSelectedIntoView(noteId: string): void {
  const rows = listRef.value?.querySelectorAll<HTMLElement>('[data-testid="note-row"]') ?? []
  const row = Array.from(rows).find((candidate) => candidate.dataset.noteId === noteId)
  if (!row || typeof row.scrollIntoView !== 'function') return
  const shouldReduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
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
          v-for="option in NOTE_FILTER_OPTIONS"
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
          <span class="rt-numeric text-text-muted">
            {{ option.value === 'flagged' ? flaggedNotesCount : props.notes.length }}
          </span>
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
      ref="listRef"
      class="rt-scrollbar flex max-h-[26rem] min-w-0 flex-col gap-2 overflow-y-auto pr-1"
      aria-label="Project notes"
      data-testid="note-list"
    >
      <NoteRow
        v-for="note in visibleNotes"
        :key="note.id"
        :note="note"
        :is-selected="note.id === props.selectedNoteId"
        @select-note="emit('select-note', note.id)"
      />
    </ul>
  </div>
</template>
