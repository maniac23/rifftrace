<script setup lang="ts">
import { computed } from 'vue'
import { FLAG_CLASSES, FLAG_ICONS, FLAG_LABELS } from '~/lib/notes'
import type { Flag } from '~/lib/schemas'

const props = withDefaults(
  defineProps<{
    flag: Flag
    count?: number | null
    testId?: string
  }>(),
  { count: null, testId: 'flag-badge' },
)

const flagClass = computed(() => FLAG_CLASSES[props.flag])
const flagLabel = computed(() => FLAG_LABELS[props.flag])
const flagIcon = computed(() => FLAG_ICONS[props.flag])
const hasCount = computed(() => props.count !== null)
const ariaLabel = computed(() =>
  hasCount.value ? `${flagLabel.value}: ${props.count}` : undefined,
)
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border px-1.5 py-0.5 text-[11px] font-medium leading-4"
    :class="flagClass"
    :data-flag="props.flag"
    :data-testid="props.testId"
    :aria-label="ariaLabel"
  >
    <Icon :icon="flagIcon" :size="16" />
    <span>{{ flagLabel }}</span>
    <span
      v-if="hasCount"
      class="rt-numeric font-semibold"
      data-testid="flag-summary-count"
    >
      ×{{ props.count }}
    </span>
  </span>
</template>
