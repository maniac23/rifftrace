<script setup lang="ts">
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import Button from '~/components/base/Button.vue'
import { useDialogFocusReturn } from '~/composables/useDialogFocusReturn'

const props = withDefaults(
  defineProps<{
    isOpen: boolean
    title: string
    description: string
    confirmLabel: string
    cancelLabel?: string
    isDestructive?: boolean
    testId?: string
    confirmTestId?: string
    cancelTestId?: string
  }>(),
  {
    cancelLabel: 'Cancel',
    isDestructive: false,
    testId: 'confirm-dialog',
    confirmTestId: 'confirm-dialog-confirm',
    cancelTestId: 'confirm-dialog-cancel',
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  confirm: []
}>()

useDialogFocusReturn(() => props.isOpen)

function handleOpenChange(isOpen: boolean): void {
  emit('update:open', isOpen)
}

function confirm(): void {
  emit('confirm')
}

function cancel(): void {
  emit('update:open', false)
}
</script>

<template>
  <AlertDialogRoot :open="props.isOpen" @update:open="handleOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-sunken/80" />
      <AlertDialogContent
        class="fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        :data-testid="props.testId"
      >
        <AlertDialogTitle class="text-sm font-semibold text-text-primary">
          {{ props.title }}
        </AlertDialogTitle>
        <AlertDialogDescription class="mt-1 text-helper text-text-muted">
          {{ props.description }}
        </AlertDialogDescription>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="md"
            :data-testid="props.cancelTestId"
            @click="cancel"
          >
            {{ props.cancelLabel }}
          </Button>
          <Button
            :variant="props.isDestructive ? 'danger' : 'primary'"
            size="md"
            :data-testid="props.confirmTestId"
            @click="confirm"
          >
            {{ props.confirmLabel }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
