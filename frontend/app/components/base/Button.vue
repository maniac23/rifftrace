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
  primary:
    'border border-accent bg-accent-fill text-on-accent hover:border-accent hover:bg-accent-fill-hover',
  secondary:
    'border border-border-default bg-surface-raised text-text-primary hover:border-border-strong hover:bg-surface-sunken',
  ghost: 'text-text-secondary hover:bg-surface-raised hover:text-text-primary',
  danger:
    'border border-danger bg-danger text-on-danger hover:border-danger-hover hover:bg-danger-hover',
  'accent-outline':
    'border border-accent bg-accent/10 text-accent hover:border-accent-fill hover:bg-accent-fill hover:text-on-accent',
  'menu-item':
    'border border-transparent bg-transparent text-text-primary hover:border-border-default hover:bg-surface-raised',
}

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'h-7 justify-center px-2.5 text-xs rounded-[var(--rt-radius-sm)]',
  md: 'h-8 justify-center px-3 text-ui rounded-[var(--rt-radius-md)]',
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
    class="inline-flex select-none items-center gap-1.5 whitespace-nowrap font-semibold transition-colors duration-[var(--rt-motion-fast)] active:translate-y-px disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-sunken disabled:text-text-disabled disabled:opacity-100"
    :class="[
      VARIANT_CLASSES[props.variant],
      SIZE_CLASSES[props.size],
      isActive ? 'bg-surface-overlay text-text-primary border-border-strong' : '',
    ]"
  >
    <slot />
  </button>
</template>
