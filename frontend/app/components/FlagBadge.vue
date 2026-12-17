<script setup lang="ts">
import { computed } from 'vue'
import { FLAG_CLASSES, FLAG_ICONS, FLAG_LABELS } from '~/lib/notes'
import type { Flag } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    flag: Flag
    count?: number | null
    testId?: string
    variant?: 'badge' | 'marker'
  }>(),
  { count: null, testId: 'flag-badge', variant: 'badge' },
)

const FLAG_MARKER_SHAPES: Record<Flag, string> = {
  'low-confidence': 'rounded-full',
  'out-of-range': 'rounded-[3px]',
  'string-overlap': 'rounded-[6px]',
}

const flagClass = computed(() => FLAG_CLASSES[props.flag])
const flagMarkerShape = computed(() => FLAG_MARKER_SHAPES[props.flag])
const flagLabel = computed(() => FLAG_LABELS[props.flag])
const flagIcon = computed(() => FLAG_ICONS[props.flag])
const hasCount = computed(() => props.count !== null)
const isMarker = computed(() => props.variant === 'marker')
const ariaLabel = computed(() =>
  hasCount.value ? `${flagLabel.value}: ${props.count}` : undefined,
)
</script>

<template>
  <span
    class="inline-flex items-center gap-1 border"
    :class="[
      flagClass,
      isMarker
        ? ['h-6 w-6 justify-center border-2 shadow-sm transition-transform group-hover:scale-110', flagMarkerShape]
        : 'rounded-[var(--rt-radius-pill)] px-1.5 py-0.5 text-[11px] font-medium leading-4',
    ]"
    :data-flag="props.flag"
    :data-testid="props.testId"
    :aria-label="ariaLabel"
  >
    <Icon :icon="flagIcon" :size="16" />
    <template v-if="!isMarker">
      <span>{{ flagLabel }}</span>
      <span
        v-if="hasCount"
        class="rt-numeric font-semibold"
        data-testid="flag-summary-count"
      >
        ×{{ props.count }}
      </span>
    </template>
  </span>
</template>
