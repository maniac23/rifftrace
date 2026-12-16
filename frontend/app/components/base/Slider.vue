<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    label?: string
    disabled?: boolean
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

function onInput(event: Event): void {
  emit('update:modelValue', Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <input
    type="range"
    :value="props.modelValue"
    :min="props.min"
    :max="props.max"
    :step="props.step"
    :aria-label="props.label"
    :disabled="props.disabled"
    class="h-1.5 w-full cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-45"
    @input="onInput"
  />
</template>
