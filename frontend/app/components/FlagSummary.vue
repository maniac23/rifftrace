<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { computed } from 'vue'
import {
  FLAG_CLASSES,
  FLAG_ICONS,
  FLAG_LABELS,
  FLAG_ORDER,
  getFlagCounts,
} from '~/lib/notes'
import type { Flag, Note } from '~/lib/schemas'

const props = defineProps<{ notes: Note[] }>()

interface FlagSummaryItem {
  flag: Flag
  label: string
  count: number
  flagClass: string
}

const flagCounts = computed(() => getFlagCounts(props.notes))
const summaryItems = computed<FlagSummaryItem[]>(() =>
  FLAG_ORDER.filter((flag) => flagCounts.value[flag] > 0).map((flag) => ({
    flag,
    label: FLAG_LABELS[flag],
    count: flagCounts.value[flag],
    flagClass: FLAG_CLASSES[flag],
  })),
)
const hasFlags = computed(() => summaryItems.value.length > 0)
</script>

<template>
  <div class="min-w-0" data-testid="flag-summary">
    <span
      v-if="!hasFlags"
      class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] font-medium leading-4 text-accent"
      data-testid="flag-summary-transcribed"
    >
      <Icon :icon="Check" :size="16" />
      Transcribed
    </span>
    <ul
      v-else
      class="flex flex-wrap items-center gap-1.5"
      aria-label="Flag counts"
    >
      <li v-for="item in summaryItems" :key="item.flag">
        <span
          class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border px-2 py-0.5 text-[11px] font-medium leading-4"
          :class="item.flagClass"
          :data-flag="item.flag"
          :aria-label="`${item.label}: ${item.count}`"
          data-testid="flag-summary-item"
        >
          <Icon :icon="FLAG_ICONS[item.flag]" :size="16" />
          <span>{{ item.label }}</span>
          <span class="rt-numeric font-semibold" data-testid="flag-summary-count">
            ×{{ item.count }}
          </span>
        </span>
      </li>
    </ul>
  </div>
</template>
