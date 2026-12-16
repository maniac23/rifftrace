import { computed, ref } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES, NETWORK_ERROR_STATUS } from '~/lib/constants'

export function useActionError(fallbackMessage: string) {
  const error = ref<ApiRequestError | null>(null)
  const errorMeta = useApiErrorMeta(error)
  const isNotFound = computed(() => error.value?.code === ERROR_CODES.PROJECT_NOT_FOUND)
  const errorMessage = computed(() => {
    const value = error.value
    if (!value) return ''
    const details = value.details?.length ? ` ${value.details.join(' ')}` : ''
    return `${value.message}${details}${errorMeta.value ? ` (${errorMeta.value})` : ''}`
  })

  function clearError(): void {
    error.value = null
  }

  function setError(caught: unknown): void {
    error.value =
      caught instanceof ApiRequestError
        ? caught
        : new ApiRequestError(
            NETWORK_ERROR_STATUS,
            ERROR_CODES.INTERNAL_ERROR,
            caught instanceof Error ? caught.message : fallbackMessage,
          )
  }

  return { error, errorMessage, isNotFound, clearError, setError }
}
