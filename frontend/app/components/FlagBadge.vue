<script setup lang="ts">
import { FLAG_META, type FlagType } from '~/types/project'
import { FLAG_ICONS } from '~/lib/flags'

const props = withDefaults(
  defineProps<{
    type: FlagType
    size?: 'sm' | 'md'
  }>(),
  { size: 'md' },
)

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
      props.size === 'sm' ? 'h-6 px-2 text-[11px] leading-none' : 'h-6 px-2 text-xs leading-none',
    ]"
    :title="FLAG_META[props.type].description"
  >
    <component
      :is="FLAG_ICONS[props.type]"
      :size="12"
      :stroke-width="2"
      aria-hidden="true"
    />
    <span>{{ FLAG_META[props.type].shortLabel }}</span>
  </span>
</template>
