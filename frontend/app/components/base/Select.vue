<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'

export interface SelectOption {
  label: string
  value: string | number
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number
    options: SelectOption[]
    ariaLabel?: string
    disabled?: boolean
    size?: 'sm' | 'md'
  }>(),
  {
    disabled: false,
    size: 'md',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
}>()

function onChange(event: Event): void {
  const raw = (event.target as HTMLSelectElement).value
  const match = props.options.find((option) => String(option.value) === raw)
  if (match) emit('update:modelValue', match.value)
}
</script>

<template>
  <div class="relative inline-flex min-w-0">
    <select
      :value="String(props.modelValue)"
      :aria-label="props.ariaLabel"
      :disabled="props.disabled"
      class="w-full cursor-pointer appearance-none rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken pl-2 pr-7 text-text-primary transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong focus:border-accent disabled:cursor-not-allowed disabled:opacity-45"
      :class="props.size === 'sm' ? 'h-7 text-xs' : 'h-8 text-[13px]'"
      @change="onChange"
    >
      <option
        v-for="option in props.options"
        :key="String(option.value)"
        :value="String(option.value)"
        :disabled="option.disabled"
      >
        {{ option.label }}
      </option>
    </select>
    <ChevronDown
      :size="14"
      :stroke-width="2"
      class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-text-muted"
      aria-hidden="true"
    />
  </div>
</template>
