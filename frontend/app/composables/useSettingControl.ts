import { computed, ref, watch } from 'vue'
import { useActionError } from '~/composables/useActionError'

interface SettingControlOptions {
  watchSource: () => readonly unknown[]
  requestErrorTitle: string
  requestFallback: string
  invalidErrorTitle: string
  resetDraft: () => void
}

export function useSettingControl(options: SettingControlOptions) {
  const validationError = ref<string | null>(null)
  const isSaving = ref(false)
  const { error, errorMessage, clearError, setError } = useActionError(
    options.requestFallback,
  )
  const hasError = computed(() => Boolean(validationError.value || error.value))
  const errorTitle = computed(() =>
    validationError.value ? options.invalidErrorTitle : options.requestErrorTitle,
  )
  const errorText = computed(() => validationError.value ?? errorMessage.value)

  watch(
    options.watchSource,
    () => {
      options.resetDraft()
      validationError.value = null
      clearError()
    },
    { immediate: true },
  )

  function clearValidationError(): void {
    if (validationError.value) validationError.value = null
  }

  function resetControl(): void {
    options.resetDraft()
    validationError.value = null
    clearError()
  }

  function dismiss(): void {
    if (validationError.value) options.resetDraft()
    validationError.value = null
    clearError()
  }

  async function save(saveRequest: () => Promise<unknown>): Promise<void> {
    if (isSaving.value) return
    isSaving.value = true
    clearError()
    try {
      await saveRequest()
    } catch (caught) {
      setError(caught)
      options.resetDraft()
    } finally {
      isSaving.value = false
    }
  }

  return {
    validationError,
    isSaving,
    hasError,
    errorTitle,
    errorText,
    clearValidationError,
    resetControl,
    dismiss,
    save,
  }
}
