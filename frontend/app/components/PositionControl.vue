<script setup lang="ts">
import { Lock, LockOpen } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import type { NotePositionInput } from '~/lib/api'
import { formatPosition } from '~/lib/notes'
import type { Note } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    note: Note
    isBusy?: boolean
    hasMutationError?: boolean
  }>(),
  { isBusy: false, hasMutationError: false },
)

const emit = defineEmits<{
  position: [position: NotePositionInput]
}>()

const STRINGS = [1, 2, 3, 4, 5, 6] as const
const FRET_MIN = 0
const FRET_MAX = 24

const stringInput = ref(1)
const fretInput = ref('0')
const hasSubmitted = ref(false)

function resetDraft(): void {
  stringInput.value = props.note.position?.string ?? 1
  fretInput.value = String(props.note.position?.fret ?? 0)
  hasSubmitted.value = false
}

watch(
  () => [props.note.id, props.note.position?.string, props.note.position?.fret] as const,
  resetDraft,
  { immediate: true },
)

watch(
  () => props.hasMutationError,
  (hasError) => {
    if (hasError) resetDraft()
  },
)

const currentPositionLabel = computed(() => formatPosition(props.note.position))
const isLocked = computed(() => props.note.position?.locked === true)

const fretValidation = computed(() => {
  const fret = Number(fretInput.value)
  if (
    String(fretInput.value).trim() === '' ||
    !Number.isInteger(fret) ||
    fret < FRET_MIN ||
    fret > FRET_MAX
  ) {
    return 'Enter a whole-number fret from 0 to 24.'
  }
  return null
})

const shouldShowFretError = computed(() => hasSubmitted.value && fretValidation.value !== null)

function applyPosition(): void {
  hasSubmitted.value = true
  if (props.isBusy || fretValidation.value !== null) return
  emit('position', { string: stringInput.value, fret: Number(fretInput.value) })
}

function toggleLock(): void {
  const position = props.note.position
  if (!position || props.isBusy) return
  emit('position', {
    string: position.string,
    fret: position.fret,
    locked: !position.locked,
  })
}
</script>

<template>
  <section
    class="mt-3 min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken/60 p-3"
    aria-labelledby="position-control-heading"
    data-testid="position-control"
  >
    <div class="flex min-w-0 items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 id="position-control-heading" class="text-xs font-semibold text-text-primary">
          Position
        </h3>
        <p class="mt-0.5 break-words text-[11px] text-text-muted" data-testid="position-current">
          {{ currentPositionLabel }}
        </p>
      </div>
      <button
        v-if="props.note.position"
        type="button"
        class="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-[var(--rt-radius-sm)] border px-2.5 text-xs font-medium transition-colors duration-[var(--rt-motion-fast)] disabled:cursor-not-allowed disabled:opacity-45"
        :class="
          isLocked
            ? 'border-accent bg-accent/10 text-accent hover:bg-accent hover:text-on-accent'
            : 'border-border-default bg-surface-raised text-text-primary hover:border-border-strong hover:bg-surface-overlay'
        "
        :aria-pressed="isLocked"
        :aria-label="isLocked ? 'Unlock position' : 'Lock position'"
        :disabled="props.isBusy"
        data-testid="position-lock-toggle"
        @click="toggleLock"
      >
        <Icon :icon="isLocked ? Lock : LockOpen" :size="16" />
        {{ isLocked ? 'Locked' : 'Unlocked' }}
      </button>
    </div>

    <div class="mt-2.5 flex min-w-0 flex-wrap items-end gap-2">
      <div class="min-w-0 flex-1 basis-[88px]">
        <label
          for="position-string"
          class="mb-1 block text-[11px] font-medium text-text-secondary"
        >
          String
        </label>
        <select
          id="position-string"
          v-model.number="stringInput"
          :disabled="props.isBusy"
          class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="position-string"
        >
          <option v-for="stringNumber in STRINGS" :key="stringNumber" :value="stringNumber">
            String {{ stringNumber }}
          </option>
        </select>
      </div>

      <div class="min-w-0 flex-1 basis-[88px]">
        <label for="position-fret" class="mb-1 block text-[11px] font-medium text-text-secondary">
          Fret
        </label>
        <input
          id="position-fret"
          v-model="fretInput"
          type="number"
          inputmode="numeric"
          min="0"
          max="24"
          step="1"
          :disabled="props.isBusy"
          :aria-invalid="shouldShowFretError || undefined"
          :aria-describedby="shouldShowFretError ? 'position-fret-error' : undefined"
          class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="position-fret"
        >
      </div>

      <Button
        variant="secondary"
        size="sm"
        :disabled="props.isBusy"
        data-testid="position-apply-button"
        @click="applyPosition"
      >
        Apply
      </Button>
    </div>

    <p
      v-if="shouldShowFretError"
      id="position-fret-error"
      role="alert"
      class="mt-1.5 text-[11px] text-flag-out-text"
      data-testid="position-fret-error"
    >
      {{ fretValidation }}
    </p>
  </section>
</template>
