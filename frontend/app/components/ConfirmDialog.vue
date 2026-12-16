<script setup lang="ts">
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
</script>

<template>
  <AlertDialogRoot :open="props.open" @update:open="emit('update:open', $event)">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-[70] bg-surface-sunken/75 backdrop-blur-[1px]" />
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
