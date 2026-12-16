<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    label: string
    disabled?: boolean
    size?: 'sm' | 'md'
  }>(),
  {
    disabled: false,
    size: 'md',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="props.modelValue"
    :aria-label="props.label"
    :disabled="props.disabled"
    class="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center disabled:cursor-not-allowed disabled:opacity-45"
    :class="props.size === 'sm' ? 'w-7' : 'w-8'"
    @click="emit('update:modelValue', !props.modelValue)"
  >
    <span
      class="relative inline-flex shrink-0 items-center rounded-[var(--rt-radius-pill)] border transition-colors duration-[var(--rt-motion-fast)]"
      :class="[
        props.size === 'sm' ? 'h-[16px] w-[28px]' : 'h-[18px] w-[32px]',
        props.modelValue
          ? 'border-accent bg-accent'
          : 'border-border-default bg-surface-sunken',
      ]"
      aria-hidden="true"
    >
      <span
        class="inline-block rounded-full transition-transform duration-[var(--rt-motion-fast)]"
        :class="[
          props.size === 'sm' ? 'h-[10px] w-[10px]' : 'h-[12px] w-[12px]',
          props.modelValue
            ? props.size === 'sm'
              ? 'translate-x-[14px] bg-on-accent'
              : 'translate-x-[16px] bg-on-accent'
            : 'translate-x-[2px] bg-text-muted',
        ]"
      />
    </span>
  </button>
</template>
