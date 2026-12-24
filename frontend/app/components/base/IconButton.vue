<script setup lang="ts">
import { computed } from 'vue'

type Variant = 'ghost' | 'secondary' | 'primary' | 'danger'

const props = withDefaults(
  defineProps<{
    label: string
    variant?: Variant
    size?: 'sm' | 'md'
    active?: boolean
    pressed?: boolean
    disabled?: boolean
    type?: 'button' | 'submit'
  }>(),
  {
    variant: 'ghost',
    size: 'md',
    active: false,
    pressed: undefined,
    disabled: false,
    type: 'button',
  },
)

const VARIANT_CLASSES: Record<Variant, string> = {
  ghost: 'text-text-secondary hover:bg-surface-raised hover:text-text-primary',
  secondary:
    'bg-surface-raised text-text-secondary border border-border-default hover:border-border-strong hover:text-text-primary',
  primary:
    'border border-accent bg-accent-fill text-on-accent hover:border-accent hover:bg-accent-fill-hover',
  danger: 'text-danger-text hover:bg-danger-surface',
}

const isActive = computed(() => (props.pressed === undefined ? props.active : props.pressed))
</script>

<template>
  <button
    :type="props.type"
    :aria-label="props.label"
    :aria-pressed="props.pressed === undefined ? (props.active || undefined) : props.pressed ? 'true' : 'false'"
    :disabled="props.disabled"
    :title="props.label"
    class="inline-flex shrink-0 select-none items-center justify-center rounded-[var(--rt-radius-sm)] transition-colors duration-[var(--rt-motion-fast)] disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-sunken disabled:text-text-disabled disabled:opacity-100"
    :class="[
      VARIANT_CLASSES[props.variant],
      props.size === 'sm' ? 'h-7 w-7' : 'h-8 w-8',
      isActive ? 'bg-surface-overlay text-text-primary' : '',
    ]"
  >
    <slot />
  </button>
</template>
