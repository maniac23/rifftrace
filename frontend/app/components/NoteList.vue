<script setup lang="ts">
import { computed } from 'vue'
import type { Note } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    notes: Note[]
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const orderedNotes = computed(() =>
  [...props.notes].sort(
    (first, second) =>
      first.startBeat - second.startBeat ||
      second.pitch - first.pitch ||
      first.id.localeCompare(second.id),
  ),
)
</script>

<template>
  <ul class="flex min-w-0 flex-col gap-2" aria-label="Project notes" data-testid="note-list">
    <NoteRow
      v-for="note in orderedNotes"
      :key="note.id"
      :note="note"
      :is-selected="note.id === props.selectedNoteId"
      @select-note="emit('select-note', note.id)"
    />
  </ul>
</template>
