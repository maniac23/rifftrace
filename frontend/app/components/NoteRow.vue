<script setup lang="ts">
import { computed } from 'vue'
import { LockKeyhole } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatBeat, formatBeats, midiToNoteName } from '~/lib/music'
import { FLAG_META, type Note } from '~/types/project'

const props = defineProps<{
  note: Note
  index: number
  selected: boolean
}>()

const store = useStudioStore()

const positionLabel = computed(() => {
  const position = props.note.position
  if (!position) return 'unplayable, no playable position'
  return `string ${position.string}, fret ${position.fret}${position.locked ? ', locked' : ''}`
})

const flagLabel = computed(() =>
  props.note.flags.length
    ? ` Flags: ${props.note.flags.map((flag) => FLAG_META[flag].label).join(', ')}.`
    : '',
)

const ariaLabel = computed(
  () =>
    `Note ${props.index + 1}: ${midiToNoteName(props.note.pitch)}, starts at beat ${formatBeat(props.note.startBeat)}, lasts ${formatBeats(props.note.durationBeats)}, ${positionLabel.value}.${flagLabel.value} Select to edit.`,
)
</script>

<template>
  <button
    type="button"
    class="group block w-full border-b border-border-subtle px-3 py-2 text-left transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
    :class="
      selected
        ? 'bg-surface-overlay ring-1 ring-inset ring-accent/70'
        : 'hover:bg-surface-raised'
    "
    :data-note-id="note.id"
    :aria-pressed="selected"
    :aria-label="ariaLabel"
    @click="store.selectNote(note.id, { seek: true })"
  >
    <div class="flex items-center gap-2">
      <span class="rt-numeric w-5 shrink-0 text-right text-[11px] text-text-muted">
        {{ index + 1 }}
      </span>
      <span
        class="rt-numeric w-9 shrink-0 text-[13px] font-semibold"
        :class="selected ? 'text-accent' : 'text-text-primary'"
      >
        {{ midiToNoteName(note.pitch) }}
      </span>
      <span class="flex min-w-0 flex-1 items-baseline gap-1.5 truncate text-[11px] text-text-muted">
        <span class="rt-numeric">beat {{ formatBeat(note.startBeat) }}</span>
        <span aria-hidden="true">·</span>
        <span class="rt-numeric truncate">{{ formatBeats(note.durationBeats) }}</span>
      </span>
      <span
        class="rt-numeric shrink-0 text-[11px] font-medium"
        :class="note.position ? 'text-text-secondary' : 'text-flag-out-text'"
      >
        {{ note.position ? `str ${note.position.string} · fret ${note.position.fret}` : 'No position' }}
      </span>
      <span
        v-if="note.position?.locked"
        class="flex h-6 w-6 shrink-0 items-center justify-center text-text-muted"
        title="Position locked"
        aria-label="Position locked"
      >
        <LockKeyhole :size="12" :stroke-width="2.2" aria-hidden="true" />
      </span>
    </div>

    <div v-if="note.flags.length" class="mt-1.5 flex flex-wrap items-center gap-1 pl-7">
      <FlagBadge v-for="flag in note.flags" :key="flag" :type="flag" size="sm" />
    </div>
  </button>
</template>
