<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { RotateCcw, X } from 'lucide-vue-next'
import { midiToNoteName, tuningSequence } from '~/lib/music'
import { BUILTIN_TUNINGS } from '~/lib/fretboard'
import type { Tuning } from '~/types/project'

const props = defineProps<{
  open: boolean
  initial: Tuning
}>()

const emit = defineEmits<{
  'update:open': [open: boolean]
  apply: [tuning: Tuning]
}>()

// Ordered for the editor as string 1 (highest) → string 6 (lowest).
const draft = ref<number[]>([64, 59, 55, 50, 45, 40])

function loadDraft(): void {
  if (props.initial.openPitches.length === 6) {
    draft.value = [...props.initial.openPitches].reverse()
  } else {
    draft.value = [64, 59, 55, 50, 45, 40]
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) loadDraft()
  },
)

const previewLowToHigh = computed(() => tuningSequence([...draft.value].reverse()))

const duplicateOfBuiltin = computed(() => {
  const lowToHigh = [...draft.value].reverse()
  return BUILTIN_TUNINGS.find((tuning) => tuning.openPitches.every((pitch, index) => pitch === lowToHigh[index]))
})

function setStringPitch(index: number, value: number): void {
  draft.value = draft.value.map((pitch, at) => (at === index ? value : pitch))
}

function resetToCurrent(): void {
  loadDraft()
}

function close(): void {
  emit('update:open', false)
}

function applyCustom(): void {
  const openPitches = [...draft.value].reverse()
  const tuning: Tuning = {
    id: `custom-${openPitches.join('-')}`,
    name: duplicateOfBuiltin.value ? `${duplicateOfBuiltin.value.name} copy` : 'Custom tuning',
    openPitches,
    builtin: false,
  }
  emit('apply', tuning)
  close()
}
</script>

<template>
  <DialogRoot :open="open" @update:open="$emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px]" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-[60] w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-strong bg-surface-overlay shadow-[var(--rt-shadow-panel)] focus:outline-none"
      >
        <header class="flex items-start justify-between gap-3 border-b border-border-subtle px-4 py-3">
          <div>
            <DialogTitle class="text-[13px] font-semibold text-text-primary">
              Custom tuning
            </DialogTitle>
            <DialogDescription class="mt-0.5 text-[11.5px] leading-relaxed text-text-muted">
              Set each open-string pitch in MIDI note numbers. Recalculating preserves every note
              and re-solves unlocked positions.
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <button
              type="button"
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              aria-label="Close custom tuning dialog"
            >
              <X :size="15" />
            </button>
          </DialogClose>
        </header>

        <div class="space-y-3 px-4 py-3.5">
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <label
              v-for="(pitch, index) in draft"
              :key="index"
              class="flex flex-col gap-1 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-2"
            >
              <span class="flex items-center justify-between gap-1 text-[10.5px] text-text-muted">
                <span>String {{ index + 1 }}</span>
                <span v-if="index === 0" class="text-[9.5px] text-text-disabled">highest</span>
                <span v-else-if="index === 5" class="text-[9.5px] text-text-disabled">lowest</span>
              </span>
              <div class="flex items-center gap-2">
                <NumberInput
                  :model-value="pitch"
                  :min="24"
                  :max="96"
                  :step="1"
                  width-class="w-[72px]"
                  :aria-label="`String ${index + 1} open pitch`"
                  @update:model-value="setStringPitch(index, $event)"
                />
                <span class="rt-numeric text-[13px] font-semibold text-text-primary">
                  {{ midiToNoteName(pitch) }}
                </span>
              </div>
            </label>
          </div>

          <div
            class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-default px-3 py-2"
          >
            <div>
              <div class="text-[10px] uppercase tracking-[0.1em] text-text-muted">
                Low → high preview
              </div>
              <div class="rt-numeric mt-0.5 text-[13px] font-medium text-text-primary">
                {{ previewLowToHigh }}
              </div>
            </div>
            <button
              type="button"
              class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] px-2 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              @click="resetToCurrent"
            >
              <RotateCcw :size="12" />
              Reset to current
            </button>
          </div>
          <p v-if="duplicateOfBuiltin" class="text-[10.5px] text-text-muted">
            Matches a built-in tuning:
            <span class="font-medium text-text-secondary">{{ duplicateOfBuiltin.name }}</span>.
          </p>
        </div>

        <footer class="flex items-center justify-end gap-2 border-t border-border-subtle bg-surface-default px-4 py-3">
          <Button variant="secondary" size="sm" @click="close">Cancel</Button>
          <Button variant="primary" size="sm" @click="applyCustom">Apply tuning</Button>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
