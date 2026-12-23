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
      <AlertDialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
      <AlertDialogContent
        class="rt-dialog-surface fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),440px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden outline-none"
        :data-testid="props.testId"
      >
        <div class="rt-dialog-header px-5 py-4">
          <AlertDialogTitle class="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-text-primary">
            {{ props.title }}
          </AlertDialogTitle>
          <AlertDialogDescription class="mt-1.5 text-helper text-text-muted">
            {{ props.description }}
          </AlertDialogDescription>
        </div>

        <div class="rt-dialog-footer flex flex-wrap justify-end gap-2 px-5 py-3.5">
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
