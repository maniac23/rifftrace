import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import type { ApiRequestError } from '~/lib/api'

export function useApiErrorMeta(error: MaybeRefOrGetter<ApiRequestError | null | undefined>) {
  return computed(() => {
    const value = toValue(error)
    if (!value) return undefined
    return value.status > 0 ? `${value.code} · HTTP ${value.status}` : value.code
  })
}
