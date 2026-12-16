<script setup lang="ts">
import { ref, watch } from 'vue'
import { Minus, Plus } from 'lucide-vue-next'
import { clamp } from '~/lib/music'

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    suffix?: string
    ariaLabel?: string
    controls?: boolean
    disabled?: boolean
    widthClass?: string
    size?: 'sm' | 'md'
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    controls: false,
    disabled: false,
    widthClass: 'w-14',
    size: 'md',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

const inputRef = ref<HTMLInputElement | null>(null)

function normalize(raw: number): number {
  const stepped = Math.round(raw / props.step) * props.step
  const clamped = clamp(stepped, props.min, props.max)
  const decimals = props.step < 1 ? String(props.step).split('.')[1]?.length ?? 0 : 0
  return Number(clamped.toFixed(decimals))
}

function commit(rawValue?: string): void {
  const raw = rawValue ?? inputRef.value?.value ?? String(props.modelValue)
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || raw.trim() === '') {
    if (inputRef.value) inputRef.value.value = String(props.modelValue)
    return
  }
  const next = normalize(parsed)
  if (inputRef.value) inputRef.value.value = String(next)
  if (next !== props.modelValue) emit('update:modelValue', next)
}

function bump(delta: number): void {
  if (props.disabled) return
  const next = normalize(props.modelValue + delta)
  if (next !== props.modelValue) emit('update:modelValue', next)
}

function onFocus(event: FocusEvent): void {
  ;(event.target as HTMLInputElement).select()
}

function onEnter(event: KeyboardEvent): void {
  commit((event.target as HTMLInputElement).value)
}

function onBlur(event: FocusEvent): void {
  commit((event.target as HTMLInputElement).value)
}

watch(
  () => props.modelValue,
  (value) => {
    if (inputRef.value && document.activeElement !== inputRef.value) {
      inputRef.value.value = String(value)
    }
  },
)
</script>

<template>
  <div
    class="inline-flex items-stretch overflow-hidden rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken transition-colors focus-within:border-accent"
    :class="[props.size === 'sm' ? 'h-7' : 'h-8', props.disabled ? 'opacity-45' : '']"
  >
    <button
      v-if="props.controls"
      type="button"
      class="flex w-6 items-center justify-center text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary disabled:cursor-not-allowed"
      :disabled="props.disabled || props.modelValue <= props.min"
      :aria-label="`Decrease ${props.ariaLabel ?? 'value'}`"
      @click="bump(-props.step)"
    >
      <Minus :size="12" :stroke-width="2" aria-hidden="true" />
    </button>
    <input
      ref="inputRef"
      type="text"
      inputmode="decimal"
      :value="props.modelValue"
      :aria-label="props.ariaLabel"
      :disabled="props.disabled"
      class="rt-numeric min-w-0 bg-transparent px-1.5 text-center text-text-primary outline-none disabled:cursor-not-allowed"
      :class="[props.widthClass, props.size === 'sm' ? 'text-xs' : 'text-[13px]']"
      @focus="onFocus"
      @keydown.enter.prevent="onEnter"
      @blur="onBlur"
    />
    <span
      v-if="props.suffix"
      class="flex items-center pr-1.5 text-[11px] text-text-muted"
      aria-hidden="true"
    >
      {{ props.suffix }}
    </span>
    <button
      v-if="props.controls"
      type="button"
      class="flex w-6 items-center justify-center text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary disabled:cursor-not-allowed"
      :disabled="props.disabled || props.modelValue >= props.max"
      :aria-label="`Increase ${props.ariaLabel ?? 'value'}`"
      @click="bump(props.step)"
    >
      <Plus :size="12" :stroke-width="2" aria-hidden="true" />
    </button>
  </div>
</template>
