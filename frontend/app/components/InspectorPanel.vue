<script setup lang="ts">
import { ChevronDown, ChevronUp, ListMusic, Plus } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useActionError } from '~/composables/useActionError'
import type { NotePositionInput, NoteUpdateInput } from '~/lib/api'
import { countOutOfRangeNotes, formatNoteCountLabel } from '~/lib/notes'
import type { Note } from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

const props = withDefaults(
  defineProps<{
    notes: Note[]
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const store = useStudioStore()
const { errorMessage, clearError, setError } = useActionError('Could not update the note.')
const isCollapsed = ref(false)
const isMutating = ref(false)

const hasNotes = computed(() => props.notes.length > 0)
const outOfRangeCount = computed(() => countOutOfRangeNotes(props.notes))
const noteCountLabel = computed(() => formatNoteCountLabel(props.notes.length))
const collapseLabel = computed(() => (isCollapsed.value ? 'Expand Inspector' : 'Collapse Inspector'))
const selectedNote = computed(
  () => props.notes.find((note) => note.id === props.selectedNoteId) ?? null,
)

watch(
  () => props.selectedNoteId,
  () => clearError(),
)

async function runMutation(action: () => Promise<void>): Promise<void> {
  if (isMutating.value) return
  isMutating.value = true
  clearError()
  try {
    await action()
  } catch (caught) {
    setError(caught)
  } finally {
    isMutating.value = false
  }
}

function addNote(): void {
  void runMutation(() => store.addNote({ pitch: 64, startBeat: 0, durationBeats: 1 }))
}

function saveNote(patch: NoteUpdateInput): void {
  const note = selectedNote.value
  if (!note) return
  void runMutation(() => store.updateNote(note.id, patch))
}

function updatePosition(position: NotePositionInput): void {
  const note = selectedNote.value
  if (!note) return
  void runMutation(() => store.updateNote(note.id, { position }))
}

function updateReview(reviewStatus: 'confirmed' | 'unreviewed'): void {
  const note = selectedNote.value
  if (!note) return
  void runMutation(() => store.updateNote(note.id, { reviewStatus }))
}

function deleteNote(): void {
  const note = selectedNote.value
  if (!note) return
  void runMutation(() => store.deleteNote(note.id))
}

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
    <div class="flex flex-wrap items-center justify-between gap-2" :class="isCollapsed ? '' : 'mb-3'">
      <h2 id="inspector-heading" class="text-sm font-semibold text-text-primary">Inspector</h2>
      <div class="flex min-w-0 flex-wrap items-center justify-end gap-1">
        <span class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
          {{ hasNotes ? noteCountLabel : 'Note list' }}
        </span>
        <Button
          variant="secondary"
          size="sm"
          :disabled="isMutating"
          aria-label="Add note"
          data-testid="add-note-button"
          @click="addNote"
        >
          <Icon :icon="Plus" :size="16" />
          Add note
        </Button>
        <IconButton
          :label="collapseLabel"
          variant="ghost"
          size="sm"
          :aria-expanded="!isCollapsed"
          data-testid="inspector-collapse-toggle"
          @click="isCollapsed = !isCollapsed"
        >
          <Icon :icon="isCollapsed ? ChevronDown : ChevronUp" :size="16" />
        </IconButton>
      </div>
    </div>

    <div v-show="!isCollapsed">
      <EmptyState
        v-if="!hasNotes"
        :icon="ListMusic"
        compact
        title="No notes to inspect"
        description="Detected notes and notes you add appear here with pitch, timing, review state, positions, and flags."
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
        <NoteList
          :notes="props.notes"
          :selected-note-id="props.selectedNoteId"
          @select-note="emit('select-note', $event)"
        />
      </template>

      <ErrorBanner
        v-if="errorMessage"
        class="mt-3"
        tone="error"
        title="Couldn't update the note"
        :message="errorMessage"
        dismissible
        data-testid="note-editor-error"
        @dismiss="clearError"
      />

      <template v-if="selectedNote">
        <NoteEditor
          :note="selectedNote"
          :is-busy="isMutating"
          :has-mutation-error="Boolean(errorMessage)"
          @save="saveNote"
          @review="updateReview"
          @delete="deleteNote"
        />
        <PositionControl
          :note="selectedNote"
          :is-busy="isMutating"
          :has-mutation-error="Boolean(errorMessage)"
          @position="updatePosition"
        />
      </template>

      <p
        v-else-if="hasNotes"
        class="mt-3 text-xs leading-relaxed text-text-muted"
        data-testid="note-editor-hint"
      >
        Select a note to edit its pitch, timing, position, lock, or review state.
      </p>
    </div>
  </section>
</template>
