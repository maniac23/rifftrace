<script setup lang="ts">
import { Layers, OctagonAlert, TriangleAlert } from 'lucide-vue-next'
import { FLAG_META, type FlagType } from '~/types/project'

const props = withDefaults(
  defineProps<{
    type: FlagType
    size?: 'sm' | 'md'
  }>(),
  { size: 'md' },
)

const ICONS = {
  'low-confidence': TriangleAlert,
  'out-of-range': OctagonAlert,
  'string-overlap': Layers,
} as const

const STYLES: Record<FlagType, string> = {
  'low-confidence': 'bg-flag-low-subtle text-flag-low-text border-flag-low-base',
  'out-of-range': 'bg-flag-out-subtle text-flag-out-text border-flag-out-base',
  'string-overlap': 'bg-flag-overlap-subtle text-flag-overlap-text border-flag-overlap-base',
}
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--rt-radius-sm)] border font-medium"
    :class="[
      STYLES[props.type],
      props.size === 'sm' ? 'h-[18px] px-1.5 text-[10.5px] leading-none' : 'h-6 px-2 text-[11px] leading-none',
    ]"
    :title="FLAG_META[props.type].description"
  >
    <component
      :is="ICONS[props.type]"
      :size="props.size === 'sm' ? 11 : 13"
      :stroke-width="2"
      aria-hidden="true"
    />
    <span>{{ FLAG_META[props.type].shortLabel }}</span>
  </span>
</template>
