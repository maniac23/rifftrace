<script setup lang="ts">
import { Check, RotateCcw, Save, Trash2 } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import type { NoteUpdateInput } from '~/lib/api'
import { midiToNoteName } from '~/lib/format'
import { noteOriginLabel, noteReviewLabel } from '~/lib/notes'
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
  save: [patch: NoteUpdateInput]
  review: [reviewStatus: 'confirmed' | 'unreviewed']
  delete: []
}>()

interface ParsedDraft {
  pitch: number
  startBeat: number
  durationBeats: number
  velocity: number
}

const PITCH_MIN = 0
const PITCH_MAX = 127
const VELOCITY_MIN = 1
const VELOCITY_MAX = 127

const pitchInput = ref('')
const startBeatInput = ref('')
const durationInput = ref('')
const velocityInput = ref('')
const hasSubmitted = ref(false)

function resetDraft(): void {
  pitchInput.value = String(props.note.pitch)
  startBeatInput.value = String(props.note.startBeat)
  durationInput.value = String(props.note.durationBeats)
  velocityInput.value = String(props.note.velocity)
  hasSubmitted.value = false
}

watch(
  () => [
    props.note.id,
    props.note.pitch,
    props.note.startBeat,
    props.note.durationBeats,
    props.note.velocity,
  ] as const,
  resetDraft,
  { immediate: true },
)

watch(
  () => props.hasMutationError,
  (hasError) => {
    if (hasError) resetDraft()
  },
)

const pitchName = computed(() => midiToNoteName(props.note.pitch))
const reviewLabel = computed(() => noteReviewLabel(props.note))
const reviewActionLabel = computed(() =>
  props.note.reviewStatus === 'confirmed' ? 'Mark unreviewed' : 'Confirm note',
)
const reviewActionIcon = computed(() => (props.note.reviewStatus === 'confirmed' ? RotateCcw : Check))
const originLabel = computed(() => noteOriginLabel(props.note))

const validation = computed(() => {
  const errors: Partial<Record<keyof ParsedDraft, string>> = {}
  const pitch = Number(pitchInput.value)
  const startBeat = Number(startBeatInput.value)
  const durationBeats = Number(durationInput.value)
  const velocity = Number(velocityInput.value)

  if (
    String(pitchInput.value).trim() === '' ||
    !Number.isInteger(pitch) ||
    pitch < PITCH_MIN ||
    pitch > PITCH_MAX
  ) {
    errors.pitch = 'Enter a whole-number MIDI pitch from 0 to 127.'
  }
  if (
    String(startBeatInput.value).trim() === '' ||
    !Number.isFinite(startBeat) ||
    startBeat < 0
  ) {
    errors.startBeat = 'Enter a start beat of 0 or greater.'
  }
  if (
    String(durationInput.value).trim() === '' ||
    !Number.isFinite(durationBeats) ||
    durationBeats <= 0
  ) {
    errors.durationBeats = 'Enter a duration greater than 0 beats.'
  }
  if (
    String(velocityInput.value).trim() === '' ||
    !Number.isInteger(velocity) ||
    velocity < VELOCITY_MIN ||
    velocity > VELOCITY_MAX
  ) {
    errors.velocity = 'Enter a whole-number velocity from 1 to 127.'
  }

  const parsed: ParsedDraft = { pitch, startBeat, durationBeats, velocity }
  return { errors, parsed, isValid: Object.keys(errors).length === 0 }
})

const draftPitchName = computed(() => {
  const pitch = validation.value.parsed.pitch
  if (!Number.isInteger(pitch) || pitch < PITCH_MIN || pitch > PITCH_MAX) return pitchName.value
  return midiToNoteName(pitch)
})

const shouldShowErrors = computed(() => hasSubmitted.value && !validation.value.isValid)

function showFieldError(field: keyof ParsedDraft): boolean {
  return shouldShowErrors.value && validation.value.errors[field] !== undefined
}

function submit(): void {
  hasSubmitted.value = true
  if (props.isBusy || !validation.value.isValid) return

  const values = validation.value.parsed
  const patch: NoteUpdateInput = {}
  if (values.pitch !== props.note.pitch) patch.pitch = values.pitch
  if (values.startBeat !== props.note.startBeat) patch.startBeat = values.startBeat
  if (values.durationBeats !== props.note.durationBeats) {
    patch.durationBeats = values.durationBeats
  }
  if (values.velocity !== props.note.velocity) patch.velocity = values.velocity
  if (Object.keys(patch).length === 0) return

  emit('save', patch)
}
</script>

<template>
  <section
    class="mt-3 min-w-0 border-t border-border-subtle pt-3"
    aria-labelledby="note-editor-heading"
    data-testid="note-editor"
    :data-note-id="props.note.id"
  >
    <div class="flex min-w-0 items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 id="note-editor-heading" class="text-xs font-semibold text-text-primary">
          Edit note
          <span data-testid="note-editor-heading-value">
            {{ pitchName }} · MIDI {{ props.note.pitch }}
          </span>
        </h3>
        <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-text-muted">
          <span data-testid="note-editor-origin">{{ originLabel }}</span>
          <span aria-hidden="true">·</span>
          <span data-testid="note-editor-review-status">{{ reviewLabel }}</span>
        </p>
      </div>
      <button
        type="button"
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-[11px] font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
        :disabled="props.isBusy"
        data-testid="note-review-toggle"
        @click="emit('review', props.note.reviewStatus === 'confirmed' ? 'unreviewed' : 'confirmed')"
      >
        <Icon :icon="reviewActionIcon" :size="16" />
        {{ reviewActionLabel }}
      </button>
    </div>

    <form class="mt-3 flex min-w-0 flex-col gap-2.5" novalidate @submit.prevent="submit">
      <div class="grid min-w-0 grid-cols-2 gap-2.5">
        <div class="min-w-0">
          <label
            for="note-editor-pitch"
            class="mb-1 flex items-baseline justify-between gap-1 text-[11px] font-medium text-text-secondary"
          >
            <span>Pitch (MIDI)</span>
            <span class="rt-numeric text-text-muted" data-testid="note-editor-pitch-name">
              {{ draftPitchName }}
            </span>
          </label>
          <input
            id="note-editor-pitch"
            v-model="pitchInput"
            type="number"
            inputmode="numeric"
            min="0"
            max="127"
            step="1"
            :disabled="props.isBusy"
            :aria-invalid="showFieldError('pitch') || undefined"
            :aria-describedby="showFieldError('pitch') ? 'note-editor-pitch-error' : undefined"
            class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="note-editor-pitch"
          >
          <p
            v-if="showFieldError('pitch')"
            id="note-editor-pitch-error"
            role="alert"
            class="mt-1 text-[11px] text-flag-out-text"
          >
            {{ validation.errors.pitch }}
          </p>
        </div>

        <div class="min-w-0">
          <label
            for="note-editor-velocity"
            class="mb-1 block text-[11px] font-medium text-text-secondary"
          >
            Velocity
          </label>
          <input
            id="note-editor-velocity"
            v-model="velocityInput"
            type="number"
            inputmode="numeric"
            min="1"
            max="127"
            step="1"
            :disabled="props.isBusy"
            :aria-invalid="showFieldError('velocity') || undefined"
            :aria-describedby="
              showFieldError('velocity') ? 'note-editor-velocity-error' : undefined
            "
            class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="note-editor-velocity"
          >
          <p
            v-if="showFieldError('velocity')"
            id="note-editor-velocity-error"
            role="alert"
            class="mt-1 text-[11px] text-flag-out-text"
          >
            {{ validation.errors.velocity }}
          </p>
        </div>

        <div class="min-w-0">
          <label
            for="note-editor-start-beat"
            class="mb-1 block text-[11px] font-medium text-text-secondary"
          >
            Start beat
          </label>
          <input
            id="note-editor-start-beat"
            v-model="startBeatInput"
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            :disabled="props.isBusy"
            :aria-invalid="showFieldError('startBeat') || undefined"
            :aria-describedby="
              showFieldError('startBeat') ? 'note-editor-start-beat-error' : undefined
            "
            class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="note-editor-start-beat"
          >
          <p
            v-if="showFieldError('startBeat')"
            id="note-editor-start-beat-error"
            role="alert"
            class="mt-1 text-[11px] text-flag-out-text"
          >
            {{ validation.errors.startBeat }}
          </p>
        </div>

        <div class="min-w-0">
          <label
            for="note-editor-duration"
            class="mb-1 block text-[11px] font-medium text-text-secondary"
          >
            Duration (beats)
          </label>
          <input
            id="note-editor-duration"
            v-model="durationInput"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="any"
            :disabled="props.isBusy"
            :aria-invalid="showFieldError('durationBeats') || undefined"
            :aria-describedby="
              showFieldError('durationBeats') ? 'note-editor-duration-error' : undefined
            "
            class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="note-editor-duration"
          >
          <p
            v-if="showFieldError('durationBeats')"
            id="note-editor-duration-error"
            role="alert"
            class="mt-1 text-[11px] text-flag-out-text"
          >
            {{ validation.errors.durationBeats }}
          </p>
        </div>
      </div>

      <p class="text-[11px] leading-relaxed text-text-muted">
        Timing snaps to the active grid, or 1/16 when quantization is off. Pitch edits clear a
        locked position and derive a new one.
      </p>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="primary"
          size="sm"
          type="submit"
          :disabled="props.isBusy"
          data-testid="note-save-button"
        >
          <Icon :icon="Save" :size="16" />
          Save changes
        </Button>
        <Button
          variant="danger"
          size="sm"
          :disabled="props.isBusy"
          data-testid="delete-note-button"
          @click="emit('delete')"
        >
          <Icon :icon="Trash2" :size="16" />
          Delete note
        </Button>
      </div>
    </form>
  </section>
</template>
