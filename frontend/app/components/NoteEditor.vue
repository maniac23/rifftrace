<script setup lang="ts">
import { Check, CornerDownRight, RotateCcw, Save, Trash2 } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import type { NoteUpdateInput } from '~/lib/api'
import { midiToNoteName } from '~/lib/format'
import {
  confidencePercent as toConfidencePercent,
  findOverlapPartners,
  flagRationale,
  formatBeat,
  formatBendSemitones,
  formatConfidence,
  formatOverlapPartnerLabel,
  isDetectedBelowThreshold,
  noteOriginLabel,
  noteReviewLabel,
} from '~/lib/notes'
import type { Flag, Note } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    note: Note
    notes: Note[]
    lowConfidenceThreshold: number
    isBusy?: boolean
    hasMutationError?: boolean
  }>(),
  { isBusy: false, hasMutationError: false },
)

const emit = defineEmits<{
  save: [patch: NoteUpdateInput]
  delete: []
  review: [reviewStatus: Note['reviewStatus']]
  'select-note': [noteId: string]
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
const confidenceLabel = computed(() => formatConfidence(props.note.confidence))
const isBelowThreshold = computed(() =>
  isDetectedBelowThreshold(props.note, props.lowConfidenceThreshold),
)
const confidencePercent = computed(() => toConfidencePercent(props.note.confidence) ?? 0)
const hasLowConfidenceFlag = computed(() => props.note.flags.includes('low-confidence'))
const confidenceBarClass = computed(() =>
  hasLowConfidenceFlag.value ? 'bg-flag-low-base' : 'bg-accent',
)
const thresholdLabel = computed(() => formatConfidence(props.lowConfidenceThreshold))
const confidenceDetail = computed(() => {
  if (props.note.source === 'user') {
    return 'Added by you, so there is no detector confidence and no confidence threshold flag.'
  }
  if (props.note.confidence === null) return 'No confidence score is stored for this note.'
  if (!isBelowThreshold.value) {
    return `Detected confidence meets the ${thresholdLabel.value} low-confidence threshold.`
  }
  if (props.note.reviewStatus === 'confirmed') {
    return `Detected confidence is below the ${thresholdLabel.value} threshold; confirming this note suppresses the Low confidence flag.`
  }
  return `Detected confidence is below the ${thresholdLabel.value} low-confidence threshold.`
})
const overlapPartners = computed(() =>
  props.note.flags.includes('string-overlap')
    ? findOverlapPartners(props.note, props.notes)
    : [],
)
const canConfirm = computed(
  () => props.note.source === 'detected' && props.note.reviewStatus === 'unreviewed',
)
const canReopen = computed(() => props.note.reviewStatus === 'confirmed')
const reviewActionHint = computed(() => {
  if (canConfirm.value) {
    return 'Confirming clears only Low confidence; pitch, timing, position, and playability flags stay unchanged.'
  }
  if (canReopen.value) {
    return 'Reopening restores Low confidence when detected confidence is below threshold.'
  }
  return ''
})

function rationaleFor(flag: Flag): string {
  return flagRationale(flag, props.note, props.lowConfidenceThreshold)
}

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

    <div
      class="mt-3 min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
      data-testid="note-confidence-panel"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
          Confidence
        </span>
        <span
          class="rt-numeric text-xs font-semibold text-text-primary"
          data-testid="note-editor-confidence"
        >
          {{ confidenceLabel }}
        </span>
      </div>
      <div
        v-if="props.note.confidence !== null"
        class="mt-2 h-1.5 w-full overflow-hidden rounded-[var(--rt-radius-pill)] bg-surface-raised"
        aria-hidden="true"
      >
        <div
          class="h-full rounded-[var(--rt-radius-pill)]"
          :class="confidenceBarClass"
          :style="{ width: `${confidencePercent}%` }"
        />
      </div>
      <p
        class="mt-1.5 text-[11px] leading-relaxed text-text-muted"
        data-testid="note-editor-confidence-detail"
      >
        {{ confidenceDetail }}
      </p>
    </div>

    <section
      v-if="props.note.bend !== null"
      class="mt-3 min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
      aria-labelledby="note-bend-heading"
      data-testid="note-bend-info"
    >
      <div class="flex items-center justify-between gap-2">
        <h4 id="note-bend-heading" class="text-xs font-semibold text-text-primary">
          Detected pitch bend
        </h4>
        <span class="text-[11px] text-text-muted" data-testid="note-bend-point-count">
          {{ props.note.bend.points.length }} points
        </span>
      </div>
      <p class="mt-1 text-[11px] leading-relaxed text-text-muted">
        Read-only detected bend curve. It follows timing edits and cannot be edited manually.
      </p>
      <ol class="mt-2 flex min-w-0 flex-col gap-1" data-testid="note-bend-points">
        <li
          v-for="(point, index) in props.note.bend.points"
          :key="index"
          class="flex items-center justify-between gap-2 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised px-2 py-1 text-[11px]"
          data-testid="note-bend-point"
        >
          <span class="rt-numeric text-text-muted">Beat {{ formatBeat(point.offsetBeats) }}</span>
          <span class="rt-numeric font-medium text-text-primary">
            {{ formatBendSemitones(point.semitones) }}
          </span>
        </li>
      </ol>
    </section>

    <section
      v-if="props.note.flags.length > 0"
      class="mt-3 min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
      aria-labelledby="note-review-reasons-heading"
      data-testid="note-review-reasons"
    >
      <h4 id="note-review-reasons-heading" class="text-xs font-semibold text-text-primary">
        Why this note needs review
      </h4>
      <ul class="mt-2 flex min-w-0 flex-col gap-2.5">
        <li
          v-for="flag in props.note.flags"
          :key="flag"
          class="min-w-0"
          :data-flag="flag"
          data-testid="note-review-reason"
        >
          <FlagBadge :flag="flag" />
          <p class="mt-1 text-[11px] leading-relaxed text-text-secondary">
            {{ rationaleFor(flag) }}
          </p>
          <template v-if="flag === 'string-overlap'">
            <div
              v-if="overlapPartners.length > 0"
              class="mt-1.5 flex flex-wrap items-center gap-1.5"
              data-testid="overlap-partners"
            >
              <span class="text-[11px] text-text-muted">Overlapping partner:</span>
              <button
                v-for="partner in overlapPartners"
                :key="partner.id"
                type="button"
                class="inline-flex min-h-6 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 py-1 text-[11px] font-medium text-text-primary transition-colors duration-[var(--rt-motion-fast)] hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
                :disabled="props.isBusy"
                :data-testid="`overlap-partner-${partner.id}`"
                @click="emit('select-note', partner.id)"
              >
                <Icon :icon="CornerDownRight" :size="16" />
                {{ formatOverlapPartnerLabel(partner) }}
              </button>
            </div>
            <p
              v-else
              class="mt-1 text-[11px] leading-relaxed text-text-muted"
              data-testid="overlap-partner-missing"
            >
              No overlapping partner could be found in the current notes.
            </p>
          </template>
        </li>
      </ul>
    </section>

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

      <div
        v-if="canConfirm || canReopen"
        class="flex flex-wrap items-center gap-2 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-2.5"
        data-testid="note-review-actions"
      >
        <Button
          v-if="canConfirm"
          variant="accent-outline"
          size="sm"
          type="button"
          :disabled="props.isBusy"
          data-testid="confirm-note-button"
          @click="emit('review', 'confirmed')"
        >
          <Icon :icon="Check" :size="16" />
          Confirm note
        </Button>
        <Button
          v-else
          variant="secondary"
          size="sm"
          type="button"
          :disabled="props.isBusy"
          data-testid="reopen-note-button"
          @click="emit('review', 'unreviewed')"
        >
          <Icon :icon="RotateCcw" :size="16" />
          Reopen note
        </Button>
        <p class="min-w-0 flex-1 text-[11px] leading-relaxed text-text-muted">
          {{ reviewActionHint }}
        </p>
      </div>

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
          type="button"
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
