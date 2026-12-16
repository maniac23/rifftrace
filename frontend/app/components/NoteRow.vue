<script setup lang="ts">
import { computed } from 'vue'
import { LockKeyhole } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatBeat, midiToNoteName } from '~/lib/music'
import type { Note } from '~/types/project'

const props = defineProps<{
  note: Note
  index: number
  selected: boolean
}>()

const store = useStudioStore()

const positionLabel = computed(() => {
  const position = props.note.position
  if (!position) return 'Unplayable'
  return `S${position.string} · F${position.fret}${position.locked ? ' · locked' : ''}`
})

</script>

<template>
  <button
    type="button"
    class="group block w-full border-b border-border-subtle px-3 py-2 text-left transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus"
    :class="
      selected
        ? 'bg-surface-overlay shadow-[inset_2px_0_0_var(--rt-accent)]'
        : 'hover:bg-surface-raised'
    "
    :aria-pressed="selected"
    :aria-label="`Select note ${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)}, ${positionLabel}`"
    @click="store.selectNote(note.id, { seek: true })"
  >
    <div class="flex items-center gap-2">
      <span class="rt-numeric w-5 shrink-0 text-right text-[10px] text-text-disabled">
        {{ index + 1 }}
      </span>
      <span
        class="rt-numeric w-9 shrink-0 text-[13px] font-semibold"
        :class="selected ? 'text-accent' : 'text-text-primary'"
      >
        {{ midiToNoteName(note.pitch) }}
      </span>
      <span class="flex min-w-0 flex-1 items-baseline gap-1.5 truncate text-[10.5px] text-text-muted">
        <span class="rt-numeric">beat {{ formatBeat(note.startBeat) }}</span>
        <span class="text-text-disabled">·</span>
        <span class="rt-numeric truncate">{{ formatBeat(note.durationBeats) }}b</span>
      </span>
      <span
        class="rt-numeric shrink-0 text-[10.5px] font-medium"
        :class="note.position ? 'text-text-secondary' : 'text-flag-out-text'"
      >
        {{ note.position ? `S${note.position.string} F${note.position.fret}` : '—' }}
      </span>
      <span
        v-if="note.position?.locked"
        class="flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-border-subtle bg-surface-sunken text-text-muted"
        title="Position lock"
        aria-label="Position locked"
      >
        <LockKeyhole :size="9" :stroke-width="2.2" />
      </span>
    </div>

    <div v-if="note.flags.length" class="mt-1.5 flex flex-wrap items-center gap-1 pl-7">
      <FlagBadge v-for="flag in note.flags" :key="flag" :type="flag" size="sm" />
    </div>
  </button>
</template>
