<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSettingControl } from '~/composables/useSettingControl'
import {
  TIME_SIGNATURE_DENOMINATORS,
  type TimeSignature,
} from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

type AllowedDenominator = TimeSignature['denominator']

const INVALID_NUMERATOR_MESSAGE = 'Enter a whole-number numerator from 1 to 16.'
const INVALID_DENOMINATOR_MESSAGE = 'Choose a denominator of 2, 4, 8, or 16.'
const REQUEST_ERROR_TITLE = "Couldn't change the time signature"
const REQUEST_FALLBACK = 'Could not change the time signature.'
const DEFAULT_NUMERATOR = 4
const DEFAULT_DENOMINATOR: AllowedDenominator = 4
const MIN_NUMERATOR = 1
const MAX_NUMERATOR = 16

const store = useStudioStore()
const numeratorInput = ref(String(DEFAULT_NUMERATOR))
const denominatorInput = ref<AllowedDenominator>(DEFAULT_DENOMINATOR)
const project = computed(() => store.activeProject)

function resetDraft(): void {
  const timeSignature = project.value?.timeSignature
  numeratorInput.value = String(timeSignature?.numerator ?? DEFAULT_NUMERATOR)
  denominatorInput.value = timeSignature?.denominator ?? DEFAULT_DENOMINATOR
}

const {
  validationError,
  isSaving,
  hasError,
  errorTitle,
  errorText,
  clearValidationError,
  resetControl,
  dismiss,
  save,
} = useSettingControl({
  watchSource: () => [
    project.value?.id,
    project.value?.timeSignature.numerator,
    project.value?.timeSignature.denominator,
  ] as const,
  requestErrorTitle: REQUEST_ERROR_TITLE,
  requestFallback: REQUEST_FALLBACK,
  invalidErrorTitle: 'Invalid time signature',
  resetDraft,
})

function parseNumerator(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < MIN_NUMERATOR || value > MAX_NUMERATOR) {
    return null
  }
  return value
}

function isAllowedDenominator(value: number): value is AllowedDenominator {
  return TIME_SIGNATURE_DENOMINATORS.some((option) => option === value)
}

function handleNumeratorInput(value: string): void {
  numeratorInput.value = value
  clearValidationError()
}

function handleDenominatorChange(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  const parsed = Number(target.value)
  if (!isAllowedDenominator(parsed)) {
    target.value = String(denominatorInput.value)
    return
  }
  if (parseNumerator(numeratorInput.value) === null) {
    target.value = String(denominatorInput.value)
    validationError.value = INVALID_NUMERATOR_MESSAGE
    return
  }
  denominatorInput.value = parsed
  void commitTimeSignature()
}

async function commitTimeSignature(): Promise<void> {
  if (isSaving.value) return
  const numerator = parseNumerator(numeratorInput.value)
  if (numerator === null) {
    validationError.value = INVALID_NUMERATOR_MESSAGE
    return
  }
  const denominator = denominatorInput.value
  if (!isAllowedDenominator(denominator)) {
    validationError.value = INVALID_DENOMINATOR_MESSAGE
    return
  }
  validationError.value = null

  const current = project.value?.timeSignature
  if (current && current.numerator === numerator && current.denominator === denominator) {
    numeratorInput.value = String(numerator)
    return
  }

  await save(() => store.changeTimeSignature({ numerator, denominator }))
}
</script>

<template>
  <div
    class="relative flex items-center gap-1"
    data-testid="time-signature-control"
    @keydown.stop
    @keyup.stop
  >
    <div class="w-[3.25rem]">
      <NumberField
        id="time-signature-numerator"
        label="Time signature numerator"
        :model-value="numeratorInput"
        input-mode="numeric"
        :min="1"
        :max="16"
        :step="1"
        :disabled="isSaving"
        :is-label-hidden="true"
        :aria-invalid="hasError ? true : undefined"
        :aria-describedby="hasError ? 'time-signature-error' : undefined"
        data-testid="time-signature-numerator"
        @update:model-value="handleNumeratorInput"
        @blur="commitTimeSignature"
        @keydown.enter.prevent="commitTimeSignature"
        @keydown.esc.prevent="resetControl"
      />
    </div>
    <span class="text-xs text-text-muted" aria-hidden="true">/</span>
    <label for="time-signature-denominator" class="sr-only">Time signature denominator</label>
    <select
      id="time-signature-denominator"
      :value="String(denominatorInput)"
      :disabled="isSaving"
      class="rt-numeric h-8 cursor-pointer rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-1.5 text-[13px] text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
      :aria-invalid="hasError ? true : undefined"
      :aria-describedby="hasError ? 'time-signature-error' : undefined"
      data-testid="time-signature-denominator"
      @change="handleDenominatorChange"
    >
      <option
        v-for="option in TIME_SIGNATURE_DENOMINATORS"
        :key="option"
        :value="String(option)"
      >
        {{ option }}
      </option>
    </select>

    <div
      v-if="hasError"
      class="absolute left-0 top-[calc(100%+0.375rem)] z-40 w-72 max-w-[calc(100vw-1rem)]"
    >
      <ErrorBanner
        id="time-signature-error"
        :title="errorTitle"
        :message="errorText"
        dismissible
        data-testid="time-signature-error"
        @dismiss="dismiss"
      />
    </div>
  </div>
</template>
