<script setup lang="ts">
import { ListMusic } from 'lucide-vue-next'
import { computed } from 'vue'
import { countOutOfRangeNotes } from '~/lib/notes'
import type { Note } from '~/lib/schemas'

const props = defineProps<{ notes: Note[] }>()

const hasNotes = computed(() => props.notes.length > 0)
const outOfRangeCount = computed(() => countOutOfRangeNotes(props.notes))
const noteCountLabel = computed(
  () => `${props.notes.length} ${props.notes.length === 1 ? 'note' : 'notes'}`,
)
const outOfRangeMessage = computed(() => {
  const count = outOfRangeCount.value
  const subject = count === 1 ? 'note has' : 'notes have'
  const verb = count === 1 ? 'It stays' : 'They stay'
  const flagVerb = count === 1 ? 'is' : 'are'
  return `${count} ${subject} no playable string and fret in the current tuning. ${verb} in the list and ${flagVerb} marked Out of range.`
})
</script>

<template>
  <section
    class="rt-panel min-w-0 rounded-[var(--rt-radius-lg)] p-4"
    aria-labelledby="inspector-heading"
    data-testid="inspector-panel"
  >
    <div class="mb-3 flex items-center justify-between gap-2">
      <h2 id="inspector-heading" class="text-sm font-semibold text-text-primary">Inspector</h2>
      <span class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
        {{ hasNotes ? noteCountLabel : 'Note list' }}
      </span>
    </div>

    <EmptyState
      v-if="!hasNotes"
      :icon="ListMusic"
      compact
      title="No notes to inspect"
      description="Detected notes appear here with pitch, confidence, review state, positions, and flags."
    />

    <template v-else>
      <ErrorBanner
        v-if="outOfRangeCount > 0"
        class="mb-3"
        tone="warning"
        title="Some notes are outside the current tuning"
        :message="outOfRangeMessage"
        data-testid="inspector-out-of-range-warning"
      />
      <NoteList :notes="props.notes" />
    </template>
  </section>
</template>
