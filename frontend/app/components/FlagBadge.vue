<script setup lang="ts">
import { computed } from 'vue'
import { FLAG_CLASSES, FLAG_ICONS, FLAG_LABELS } from '~/lib/notes'
import type { Flag } from '~/lib/schemas'

const props = defineProps<{ flag: Flag }>()

const flagClass = computed(() => FLAG_CLASSES[props.flag])
const flagLabel = computed(() => FLAG_LABELS[props.flag])
const flagIcon = computed(() => FLAG_ICONS[props.flag])
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border px-1.5 py-0.5 text-[11px] font-medium leading-4"
    :class="flagClass"
    :data-flag="props.flag"
    data-testid="flag-badge"
  >
    <Icon :icon="flagIcon" :size="16" />
    <span>{{ flagLabel }}</span>
  </span>
</template>
