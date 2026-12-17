import { computed, ref } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { ApiRequestError, formatApiError } from '~/lib/api'
import { ERROR_CODES, NETWORK_ERROR_STATUS } from '~/lib/constants'

export function useActionError(fallbackMessage: string) {
  const error = ref<ApiRequestError | null>(null)
  const errorMeta = useApiErrorMeta(error)
  const isNotFound = computed(() => error.value?.code === ERROR_CODES.PROJECT_NOT_FOUND)
  const errorMessage = computed(() =>
    error.value ? formatApiError(error.value, errorMeta.value) : '',
  )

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
