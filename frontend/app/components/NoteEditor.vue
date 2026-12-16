<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BadgeCheck, Minus, Plus, Trash2, TriangleAlert, UserRound } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatBeat, midiToNoteName } from '~/lib/music'
import { FLAG_META, type Note } from '~/types/project'

const props = defineProps<{
  note: Note
}>()

const store = useStudioStore()
const confirmDeleteOpen = ref(false)

const project = computed(() => store.activeProject)
const confidencePercent = computed(() => Math.round(props.note.confidence * 100))
const thresholdPercent = computed(() =>
  Math.round((project.value?.analysis.confidenceThreshold ?? 0.6) * 100),
)
const isLowConfidence = computed(() => props.note.flags.includes('low-confidence'))
const canLower = computed(() => props.note.pitch > 24)
const canRaise = computed(() => props.note.pitch < 108)

watch(
  () => props.note.id,
  () => {
    confirmDeleteOpen.value = false
  },
)

function confirmDelete() {
  confirmDeleteOpen.value = false
  store.deleteNote(props.note.id)
}
</script>

<template>
  <section class="space-y-3" aria-label="Note editor">
    <header class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <h3 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
          Note Inspector
        </h3>
        <span
          class="rt-numeric rounded-[var(--rt-radius-xs)] border border-border-subtle bg-surface-sunken px-1.5 py-0.5 text-[9.5px] text-text-disabled"
        >
          {{ note.id }}
        </span>
      </div>
      <span
        class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised px-1.5 py-0.5 text-[10px] font-medium text-text-secondary"
      >
        <component :is="note.source === 'user' ? UserRound : BadgeCheck" :size="11" />
        {{ note.source === 'user' ? 'User edit' : 'Detected' }}
      </span>
    </header>

    <div
      v-if="note.flags.length"
      class="flex flex-wrap items-center gap-1.5 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken px-2.5 py-2"
      role="status"
    >
      <span class="text-[10.5px] text-text-muted">Flags</span>
      <FlagBadge v-for="flag in note.flags" :key="flag" :type="flag" size="sm" />
    </div>

    <div
      class="space-y-2.5 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-2.5"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <span class="text-[10.5px] text-text-muted">Concert pitch</span>
          <div class="mt-0.5 flex items-baseline gap-2">
            <span class="rt-numeric text-xl font-semibold leading-none text-text-primary">
              {{ midiToNoteName(note.pitch) }}
            </span>
            <span class="rt-numeric text-[11px] text-text-muted">MIDI {{ note.pitch }}</span>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Tooltip content="Lower pitch by one semitone">
            <IconButton
              label="Lower pitch by one semitone"
              variant="secondary"
              size="sm"
              :disabled="!canLower"
              @click="store.stepPitch(note.id, -1)"
            >
              <Minus :size="14" />
            </IconButton>
          </Tooltip>
          <Tooltip content="Raise pitch by one semitone">
            <IconButton
              label="Raise pitch by one semitone"
              variant="secondary"
              size="sm"
              :disabled="!canRaise"
              @click="store.stepPitch(note.id, 1)"
            >
              <Plus :size="14" />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      <div class="grid grid-cols-3 gap-2">
        <div class="rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default px-2 py-1.5">
          <div class="text-[10px] text-text-muted">Start beat</div>
          <div class="rt-numeric mt-0.5 text-[12px] font-medium text-text-primary">
            {{ formatBeat(note.startBeat) }}
          </div>
        </div>
        <div class="rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default px-2 py-1.5">
          <div class="text-[10px] text-text-muted">Duration</div>
          <div class="rt-numeric mt-0.5 text-[12px] font-medium text-text-primary">
            {{ formatBeat(note.durationBeats) }} beats
          </div>
        </div>
        <div class="rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default px-2 py-1.5">
          <div class="text-[10px] text-text-muted">Velocity</div>
          <div class="rt-numeric mt-0.5 text-[12px] font-medium text-text-primary">
            {{ note.velocity }}
          </div>
        </div>
      </div>

      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2 text-[10.5px]">
          <span class="text-text-muted">Detection confidence</span>
          <span
            class="rt-numeric font-medium"
            :class="isLowConfidence ? 'text-flag-low-text' : 'text-text-secondary'"
          >
            {{ confidencePercent }}%
            <span class="font-normal text-text-muted">/ {{ thresholdPercent }}% threshold</span>
          </span>
        </div>
        <div
          class="relative h-1.5 overflow-hidden rounded-full bg-surface-overlay"
          role="meter"
          aria-label="Detection confidence"
          :aria-valuenow="confidencePercent"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuetext="`${confidencePercent}% confidence, threshold ${thresholdPercent}%`"
        >
          <div
            class="h-full rounded-full transition-[width] duration-[var(--rt-motion-base)]"
            :class="isLowConfidence ? 'bg-flag-low-base' : 'bg-accent'"
            :style="{ width: `${Math.max(0, Math.min(100, confidencePercent))}%` }"
          />
          <span
            class="absolute inset-y-0 w-px bg-text-secondary/70"
            :style="{ left: `${thresholdPercent}%` }"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>

    <div
      v-if="isLowConfidence"
      class="flex items-start gap-2 rounded-[var(--rt-radius-md)] border border-flag-low-base/50 bg-flag-low-subtle px-2.5 py-2 text-[11px] leading-relaxed text-flag-low-text"
    >
      <TriangleAlert :size="14" class="mt-px shrink-0" :stroke-width="2" />
      <p>
        <span class="font-semibold">{{ FLAG_META['low-confidence'].label }}.</span>
        {{ FLAG_META['low-confidence'].description }}
      </p>
    </div>

    <PositionControl :key="note.id" :note="note" />

    <footer class="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
      <p class="text-[10.5px] leading-snug text-text-muted">
        Pitch edits re-derive the fret position on the next solver pass.
      </p>
      <Button variant="danger" size="sm" @click="confirmDeleteOpen = true">
        <Trash2 :size="13" />
        Delete
      </Button>
    </footer>

    <ConfirmDialog
      :open="confirmDeleteOpen"
      title="Remove this note?"
      :description="`${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)} will be removed from the Transcription. You cannot undo this in the prototype.`"
      confirm-label="Delete note"
      tone="danger"
      @update:open="confirmDeleteOpen = $event"
      @confirm="confirmDelete"
      @cancel="confirmDeleteOpen = false"
    />
  </section>
</template>
