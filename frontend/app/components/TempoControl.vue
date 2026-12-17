<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSettingControl } from '~/composables/useSettingControl'
import { useStudioStore } from '~/stores/studio'

const INVALID_TEMPO_MESSAGE = 'Enter a tempo greater than 0 BPM.'
const REQUEST_ERROR_TITLE = "Couldn't change the tempo"
const REQUEST_FALLBACK = 'Could not change the tempo.'

const store = useStudioStore()
const tempoInput = ref('')
const hasEditedTempo = ref(false)
const project = computed(() => store.activeProject)

function resetDraft(): void {
  const tempo = project.value?.tempo
  tempoInput.value = tempo ? String(tempo.bpm) : ''
  hasEditedTempo.value = false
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
    project.value?.tempo.bpm,
    project.value?.tempo.source,
  ] as const,
  requestErrorTitle: REQUEST_ERROR_TITLE,
  requestFallback: REQUEST_FALLBACK,
  invalidErrorTitle: 'Invalid tempo',
  resetDraft,
})

function parseTempo(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value <= 0) return null
  return value
}

function handleInput(value: string): void {
  tempoInput.value = value
  hasEditedTempo.value = true
  clearValidationError()
}

async function commitTempo(): Promise<void> {
  if (isSaving.value) return
  const bpm = parseTempo(tempoInput.value)
  if (bpm === null) {
    validationError.value = INVALID_TEMPO_MESSAGE
    return
  }
  validationError.value = null

  const current = project.value?.tempo
  if (
    current &&
    current.bpm === bpm &&
    (current.source === 'manual' || !hasEditedTempo.value)
  ) {
    tempoInput.value = String(current.bpm)
    return
  }

  await save(() => store.changeTempo(bpm))
}
</script>

<template>
  <div
    class="relative flex items-center gap-1.5"
    data-testid="tempo-control"
    @keydown.stop
    @keyup.stop
  >
    <div class="w-[4.75rem]">
      <NumberField
        id="tempo-bpm"
        label="Tempo (BPM)"
        :model-value="tempoInput"
        input-mode="decimal"
        :step="1"
        :disabled="isSaving"
        :is-label-hidden="true"
        :aria-invalid="hasError ? true : undefined"
        :aria-describedby="hasError ? 'tempo-error' : undefined"
        data-testid="tempo-input"
        @update:model-value="handleInput"
        @blur="commitTempo"
        @keydown.enter.prevent="commitTempo"
        @keydown.esc.prevent="resetControl"
      />
    </div>
    <span class="text-[11px] font-medium text-text-muted" aria-hidden="true">BPM</span>

    <div
      v-if="hasError"
      class="absolute left-0 top-[calc(100%+0.375rem)] z-40 w-72 max-w-[calc(100vw-1rem)]"
    >
      <ErrorBanner
        id="tempo-error"
        :title="errorTitle"
        :message="errorText"
        dismissible
        data-testid="tempo-error"
        @dismiss="dismiss"
      />
    </div>
  </div>
</template>
