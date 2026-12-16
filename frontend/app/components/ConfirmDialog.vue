<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    description: string
    confirmLabel?: string
    cancelLabel?: string
    tone?: 'default' | 'danger'
  }>(),
  {
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    tone: 'default',
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  confirm: []
  cancel: []
}>()

const returnFocusEl = ref<HTMLElement | null>(null)
let restoreFrame: number | null = null

function cancelRestore(): void {
  if (restoreFrame !== null) cancelAnimationFrame(restoreFrame)
  restoreFrame = null
}

watch(
  () => props.open,
  async (isOpen, wasOpen) => {
    if (isOpen) {
      cancelRestore()
      const active = document.activeElement
      returnFocusEl.value =
        active instanceof HTMLElement && active !== document.body ? active : null
      return
    }
    if (!wasOpen) return
    await nextTick()
    const target = returnFocusEl.value
    returnFocusEl.value = null
    restoreFrame = requestAnimationFrame(() => {
      restoreFrame = null
      if (target?.isConnected) target.focus({ preventScroll: true })
    })
  },
)

onBeforeUnmount(cancelRestore)
</script>

<template>
  <AlertDialogRoot :open="props.open" @update:open="emit('update:open', $event)">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-[70] bg-surface-sunken/75" />
      <AlertDialogContent
        class="fixed left-1/2 top-1/2 z-[80] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
      >
        <AlertDialogTitle class="text-[15px] font-semibold leading-6 text-text-primary">
          {{ props.title }}
        </AlertDialogTitle>
        <AlertDialogDescription class="mt-1.5 text-[13px] leading-relaxed text-text-secondary">
          {{ props.description }}
        </AlertDialogDescription>
        <div class="mt-4 flex items-center justify-end gap-2">
          <AlertDialogCancel as-child>
            <Button size="sm" variant="secondary" @click="emit('cancel')">
              {{ props.cancelLabel }}
            </Button>
          </AlertDialogCancel>
          <AlertDialogAction as-child>
            <Button
              size="sm"
              :variant="props.tone === 'danger' ? 'danger' : 'primary'"
              @click="emit('confirm')"
            >
              {{ props.confirmLabel }}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
