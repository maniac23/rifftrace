import { nextTick, onBeforeUnmount, watch } from 'vue'

export function useDialogFocusReturn(
  isOpen: () => boolean,
  getPreferredReturnFocus?: () => HTMLElement | null,
): void {
  let returnFocus: HTMLElement | null = null

  watch(
    isOpen,
    (isNextOpen, isPreviousOpen) => {
      if (typeof document === 'undefined') return
      if (isNextOpen && !isPreviousOpen) {
        const preferred = getPreferredReturnFocus?.() ?? null
        if (preferred?.isConnected) {
          returnFocus = preferred
          return
        }
        const active = document.activeElement
        returnFocus = active instanceof HTMLElement && active !== document.body ? active : null
        return
      }
      if (!isNextOpen && isPreviousOpen && returnFocus) {
        const target = returnFocus
        returnFocus = null
        void nextTick(() => {
          if (target.isConnected) target.focus()
        })
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    const target = returnFocus
    returnFocus = null
    if (!target) return
    void nextTick(() => {
      if (target.isConnected) target.focus()
    })
  })
}
