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
        class="rt-dialog-frame rt-dialog-surface w-[min(calc(100vw-2rem),440px)]"
        :data-testid="props.testId"
      >
        <div class="rt-dialog-header">
          <AlertDialogTitle class="rt-dialog-title">
            {{ props.title }}
          </AlertDialogTitle>
          <AlertDialogDescription class="rt-dialog-description">
            {{ props.description }}
          </AlertDialogDescription>
        </div>

        <div class="rt-dialog-footer">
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
