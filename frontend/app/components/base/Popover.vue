<script setup lang="ts">
import { watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

const DEFAULT_SIDE_OFFSET = 6

const props = withDefaults(
  defineProps<{
    isOpen: boolean
    label: string
    side?: 'top' | 'right' | 'bottom' | 'left'
    align?: 'start' | 'center' | 'end'
    sideOffset?: number
    contentClass?: string
  }>(),
  {
    side: 'bottom',
    align: 'end',
    sideOffset: DEFAULT_SIDE_OFFSET,
    contentClass: '',
  },
)

const emit = defineEmits<{
  'update:open': [isOpen: boolean]
}>()

let triggerElement: HTMLElement | null = null

watch(
  () => props.isOpen,
  (isOpen) => {
    if (!isOpen || typeof document === 'undefined') return
    triggerElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  },
)

function handleOpenChange(isOpen: boolean): void {
  emit('update:open', isOpen)
}

function handleCloseAutoFocus(event: Event): void {
  if (!triggerElement) return
  event.preventDefault()
  triggerElement.focus()
}
</script>

<template>
  <PopoverRoot :open="props.isOpen" @update:open="handleOpenChange">
    <PopoverTrigger as-child>
      <slot name="trigger" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :side="props.side"
        :align="props.align"
        :side-offset="props.sideOffset"
        :aria-label="props.label"
        :class="[
          'z-50 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay shadow-[var(--rt-shadow-panel)] outline-none',
          props.contentClass,
        ]"
        @close-auto-focus="handleCloseAutoFocus"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
