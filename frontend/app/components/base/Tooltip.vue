<script setup lang="ts">
import {
  TooltipContent,
  TooltipPortal,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui'

const DEFAULT_TOOLTIP_DELAY_MS = 250
const DEFAULT_COLLISION_PADDING = 12

const props = withDefaults(
  defineProps<{
    content: string
    shortcut?: string
    side?: 'top' | 'right' | 'bottom' | 'left'
    align?: 'start' | 'center' | 'end'
    delay?: number
    disabled?: boolean
    collisionPadding?: number
  }>(),
  {
    side: 'bottom',
    align: 'center',
    delay: DEFAULT_TOOLTIP_DELAY_MS,
    shortcut: '',
    disabled: false,
    collisionPadding: DEFAULT_COLLISION_PADDING,
  },
)
</script>

<template>
  <TooltipRoot :delay-duration="props.delay" :disabled="props.disabled">
    <TooltipTrigger as-child>
      <slot />
    </TooltipTrigger>
    <TooltipPortal>
      <TooltipContent
        :side="props.side"
        :align="props.align"
        :side-offset="6"
        :collision-padding="props.collisionPadding"
        class="z-[90] flex max-w-[260px] items-center gap-2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay px-2.5 py-1.5 text-xs leading-snug text-text-primary shadow-[var(--rt-shadow-panel)]"
      >
        <span>{{ props.content }}</span>
        <kbd v-if="props.shortcut" class="rt-kbd shrink-0">{{ props.shortcut }}</kbd>
      </TooltipContent>
    </TooltipPortal>
  </TooltipRoot>
</template>
