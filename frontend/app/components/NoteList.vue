<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ListMusic } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import EmptyState from '~/components/EmptyState.vue'
import NoteRow from '~/components/NoteRow.vue'

const store = useStudioStore()
const filter = ref<'all' | 'flagged'>(store.flags.total > 0 ? 'flagged' : 'all')
const listEl = ref<HTMLDivElement | null>(null)

const sortedNotes = computed(() =>
  [...(store.activeProject?.notes ?? [])].sort(
    (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
  ),
)
const flaggedCount = computed(() => store.flaggedNotes.length)
const visibleNotes = computed(() =>
  filter.value === 'flagged'
    ? sortedNotes.value.filter((note) => note.flags.length > 0)
    : sortedNotes.value,
)

function setFilter(next: 'all' | 'flagged') {
  filter.value = next
}

function scrollSelectedIntoView(): void {
  const container = listEl.value
  const id = store.selectedNoteId
  if (!container || !id) return
  const row = container.querySelector<HTMLElement>(`[data-note-id="${id}"]`)
  if (!row) return
  const top = row.offsetTop
  const bottom = top + row.offsetHeight
  if (top < container.scrollTop) {
    container.scrollTop = Math.max(0, top - 4)
  } else if (bottom > container.scrollTop + container.clientHeight) {
    container.scrollTop = bottom - container.clientHeight + 4
  }
}

// Default to the review queue whenever a flagged project/scenario opens.
watch(
  () => [store.activeProjectId, store.scenario] as const,
  () => {
    filter.value = store.flags.total > 0 ? 'flagged' : 'all'
    void nextTick(scrollSelectedIntoView)
  },
)
watch(
  () => store.flags.total > 0,
  (hasFlags) => {
    if (!hasFlags && filter.value === 'flagged') filter.value = 'all'
  },
)
watch(
  () => store.selectedNoteId,
  () => {
    const selected = store.selectedNote
    if (
      filter.value === 'flagged' &&
      (store.flags.total === 0 || (selected && selected.flags.length === 0))
    ) {
      filter.value = 'all'
    }
    void nextTick(scrollSelectedIntoView)
  },
  { flush: 'post' },
)
watch(visibleNotes, () => void nextTick(scrollSelectedIntoView), { flush: 'post' })
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" aria-label="Transcription notes">
    <header class="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
      <h3 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
        Notes
        <span class="rt-numeric ml-1 font-normal normal-case tracking-normal text-text-secondary">
          {{ sortedNotes.length }}
        </span>
      </h3>
      <div
        class="inline-flex items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken p-0.5"
        role="group"
        aria-label="Filter notes"
      >
        <button
          type="button"
          class="inline-flex h-7 items-center rounded-[3px] px-2.5 text-[11px] font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          :class="
            filter === 'all'
              ? 'bg-surface-overlay text-text-primary shadow-sm'
              : 'text-text-muted hover:text-text-primary'
          "
          :aria-pressed="filter === 'all'"
          @click="setFilter('all')"
        >
          All
        </button>
        <button
          type="button"
          class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          :class="
            filter === 'flagged'
              ? 'bg-surface-overlay text-text-primary shadow-sm'
              : 'text-text-muted hover:text-text-primary'
          "
          :aria-pressed="filter === 'flagged'"
          @click="setFilter('flagged')"
        >
          Flagged
          <span
            class="rt-numeric rounded-[3px] px-1 text-[11px]"
            :class="
              flaggedCount > 0
                ? 'bg-surface-raised text-text-secondary'
                : 'bg-surface-raised text-text-muted'
            "
          >
            {{ flaggedCount }}
          </span>
        </button>
      </div>
    </header>

    <div
      ref="listEl"
      class="rt-scrollbar min-h-[112px] flex-1 overflow-y-auto border-t border-border-subtle"
    >
      <template v-if="visibleNotes.length > 0">
        <NoteRow
          v-for="(note, index) in visibleNotes"
          :key="note.id"
          :data-note-id="note.id"
          :note="note"
          :index="index"
          :selected="store.selectedNoteId === note.id"
        />
      </template>
      <EmptyState
        v-else-if="sortedNotes.length === 0"
        compact
        :icon="ListMusic"
        title="No notes yet"
        description="Add a note at the playhead, or load another project to inspect its transcription."
      />
      <EmptyState
        v-else
        compact
        :icon="ListMusic"
        title="No flagged notes"
        description="Every note in this Transcription is currently free of flags."
      >
        <button
          type="button"
          class="h-8 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary"
          @click="setFilter('all')"
        >
          Show all notes
        </button>
      </EmptyState>
    </div>
  </section>
</template>
