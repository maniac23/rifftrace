<script setup lang="ts">
import { Save, Trash2 } from 'lucide-vue-next'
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

    <form class="mt-3 flex min-w-0 flex-col gap-2.5" novalidate @submit.prevent="submit">
      <div class="grid min-w-0 grid-cols-2 gap-2.5">
        <NumberField
          id="note-editor-pitch"
          v-model="pitchInput"
          label="Pitch (MIDI)"
          :min="0"
          :max="127"
          :step="1"
          :disabled="props.isBusy"
          :error="showFieldError('pitch') ? validation.errors.pitch : null"
          data-testid="note-editor-pitch"
        >
          <template #label-aside>
            <span class="rt-numeric text-text-muted" data-testid="note-editor-pitch-name">
              {{ draftPitchName }}
            </span>
          </template>
        </NumberField>

        <NumberField
          id="note-editor-velocity"
          v-model="velocityInput"
          label="Velocity"
          :min="1"
          :max="127"
          :step="1"
          :disabled="props.isBusy"
          :error="showFieldError('velocity') ? validation.errors.velocity : null"
          data-testid="note-editor-velocity"
        />

        <NumberField
          id="note-editor-start-beat"
          v-model="startBeatInput"
          label="Start beat"
          input-mode="decimal"
          :min="0"
          step="any"
          :disabled="props.isBusy"
          :error="showFieldError('startBeat') ? validation.errors.startBeat : null"
          data-testid="note-editor-start-beat"
        />

        <NumberField
          id="note-editor-duration"
          v-model="durationInput"
          label="Duration (beats)"
          input-mode="decimal"
          :min="0.01"
          step="any"
          :disabled="props.isBusy"
          :error="showFieldError('durationBeats') ? validation.errors.durationBeats : null"
          data-testid="note-editor-duration"
        />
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
