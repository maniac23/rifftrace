<script setup lang="ts">
import { computed, useAttrs } from 'vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    id: string
    label: string
    modelValue: string | number
    inputMode?: 'numeric' | 'decimal'
    min?: number | string
    max?: number | string
    step?: number | string
    disabled?: boolean
    error?: string | null
    errorTestId?: string
    isLabelHidden?: boolean
  }>(),
  {
    inputMode: 'numeric',
    min: undefined,
    max: undefined,
    step: undefined,
    disabled: false,
    error: null,
    errorTestId: undefined,
    isLabelHidden: false,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const attrs = useAttrs()

const hasAriaInvalid = computed(() => Boolean(props.error || attrs['aria-invalid']))
const ariaDescribedBy = computed(() => {
  if (props.error) return `${props.id}-error`
  const describedBy = attrs['aria-describedby']
  return typeof describedBy === 'string' ? describedBy : undefined
})

function handleInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="min-w-0">
    <label
      :for="props.id"
      :class="
        props.isLabelHidden
          ? 'sr-only'
          : 'mb-1 block text-[11px] font-medium text-text-secondary'
      "
    >
      <span class="flex items-baseline justify-between gap-1">
        <span>{{ props.label }}</span>
        <slot name="label-aside" />
      </span>
    </label>
    <input
      v-bind="$attrs"
      :id="props.id"
      :value="String(props.modelValue)"
      type="number"
      :inputmode="props.inputMode"
      :min="props.min"
      :max="props.max"
      :step="props.step"
      :disabled="props.disabled"
      :aria-invalid="hasAriaInvalid ? true : undefined"
      :aria-describedby="ariaDescribedBy"
      class="rt-numeric h-8 w-full min-w-0 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-[13px] text-text-primary outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
      @input="handleInput"
    >
    <p
      v-if="props.error"
      :id="`${props.id}-error`"
      role="alert"
      class="mt-1 text-[11px] text-flag-out-text"
      :data-testid="props.errorTestId"
    >
      {{ props.error }}
    </p>
  </div>
</template>
