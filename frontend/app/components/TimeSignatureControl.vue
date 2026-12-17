<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useActionError } from '~/composables/useActionError'
import { useStudioStore } from '~/stores/studio'

const ALLOWED_DENOMINATORS = [2, 4, 8, 16] as const
type AllowedDenominator = (typeof ALLOWED_DENOMINATORS)[number]

const INVALID_NUMERATOR_MESSAGE = 'Enter a whole-number numerator from 1 to 16.'
const INVALID_DENOMINATOR_MESSAGE = 'Choose a denominator of 2, 4, 8, or 16.'
const REQUEST_ERROR_TITLE = "Couldn't change the time signature"
const REQUEST_FALLBACK = 'Could not change the time signature.'

const store = useStudioStore()
const { error, errorMessage, clearError, setError } = useActionError(REQUEST_FALLBACK)

const numeratorInput = ref('4')
const denominatorInput = ref<AllowedDenominator>(4)
const validationError = ref<string | null>(null)
const isSaving = ref(false)

const project = computed(() => store.activeProject)
const hasError = computed(() => Boolean(validationError.value || error.value))
const errorTitle = computed(() =>
  validationError.value ? 'Invalid time signature' : REQUEST_ERROR_TITLE,
)
const errorText = computed(() => validationError.value ?? errorMessage.value)

watch(
  () =>
    [
      project.value?.id,
      project.value?.timeSignature.numerator,
      project.value?.timeSignature.denominator,
    ] as const,
  () => {
    resetDraft()
    clearError()
  },
  { immediate: true },
)

function resetDraft(): void {
  const timeSignature = project.value?.timeSignature
  numeratorInput.value = String(timeSignature?.numerator ?? 4)
  denominatorInput.value = timeSignature?.denominator ?? 4
  validationError.value = null
}

function parseNumerator(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > 16) return null
  return value
}

function isAllowedDenominator(value: number): value is AllowedDenominator {
  return ALLOWED_DENOMINATORS.some((option) => option === value)
}

function handleNumeratorInput(value: string): void {
  numeratorInput.value = value
  if (validationError.value) validationError.value = null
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

  isSaving.value = true
  clearError()
  try {
    await store.changeTimeSignature({ numerator, denominator })
  } catch (caught) {
    setError(caught)
    resetDraft()
  } finally {
    isSaving.value = false
  }
}

function handleEscape(): void {
  resetDraft()
  clearError()
}

function handleDismiss(): void {
  if (validationError.value) resetDraft()
  validationError.value = null
  clearError()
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
        @keydown.esc.prevent="handleEscape"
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
      <option v-for="option in ALLOWED_DENOMINATORS" :key="option" :value="String(option)">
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
        @dismiss="handleDismiss"
      />
    </div>
  </div>
</template>
