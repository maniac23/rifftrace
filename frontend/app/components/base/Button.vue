<script setup lang="ts">
import { computed } from 'vue'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent-outline' | 'menu-item'
type Size = 'sm' | 'md' | 'lg' | 'auto'

const props = withDefaults(
  defineProps<{
    variant?: Variant
    size?: Size
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    loading?: boolean
    active?: boolean
    pressed?: boolean
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    type: 'button',
    disabled: false,
    loading: false,
    active: false,
    pressed: undefined,
  },
)

const VARIANT_CLASSES: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-active',
  secondary:
    'bg-surface-raised text-text-primary border border-border-default hover:border-border-strong hover:bg-surface-overlay',
  ghost: 'text-text-secondary hover:bg-surface-raised hover:text-text-primary',
  danger: 'bg-flag-out-subtle text-flag-out-text border border-flag-out-base hover:bg-flag-out-base hover:text-surface-canvas',
  'accent-outline':
    'border border-accent bg-accent/10 text-accent hover:bg-accent hover:text-on-accent',
  'menu-item':
    'border border-transparent bg-transparent text-text-primary hover:border-border-default hover:bg-surface-raised',
}

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'h-7 justify-center px-2.5 text-xs rounded-[var(--rt-radius-sm)]',
  md: 'h-8 justify-center px-3 text-[13px] rounded-[var(--rt-radius-md)]',
  lg: 'h-9 justify-center px-4 text-sm rounded-[var(--rt-radius-md)]',
  auto: 'h-auto w-full justify-between px-2 py-2 text-left text-xs rounded-[var(--rt-radius-sm)]',
}

const isActive = computed(() => (props.pressed === undefined ? props.active : props.pressed))
</script>

<template>
  <button
    :type="props.type"
    :disabled="props.disabled || props.loading"
    :aria-busy="props.loading || undefined"
    :aria-pressed="
      props.pressed === undefined ? (props.active ? 'true' : undefined) : props.pressed ? 'true' : 'false'
    "
    class="inline-flex select-none items-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-[var(--rt-motion-fast)] disabled:cursor-not-allowed disabled:opacity-45"
    :class="[
      VARIANT_CLASSES[props.variant],
      SIZE_CLASSES[props.size],
      isActive ? 'bg-surface-overlay text-text-primary border-border-strong' : '',
    ]"
  >
    <slot />
  </button>
</template>
