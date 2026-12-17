<script setup lang="ts">
import { computed } from 'vue'
import { quantizationStatus } from '~/lib/quantization'
import type { QuantizationSettings } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    quantization: QuantizationSettings
    compact?: boolean
  }>(),
  { compact: false },
)

const status = computed(() => quantizationStatus(props.quantization))
</script>

<template>
  <span
    class="rt-numeric rounded-[var(--rt-radius-sm)] border font-medium"
    :class="[
      props.compact ? 'px-1 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[11px]',
      props.quantization.enabled
        ? 'border-accent/50 bg-surface-sunken text-accent'
        : 'border-border-subtle bg-surface-sunken text-text-muted',
    ]"
  >
    {{ status }}
  </span>
</template>
