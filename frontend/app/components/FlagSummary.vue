<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { computed } from 'vue'
import { FLAG_ORDER, getFlagCounts } from '~/lib/notes'
import type { Flag, Note } from '~/lib/schemas'

const props = defineProps<{ notes: Note[] }>()

interface FlagSummaryItem {
  flag: Flag
  count: number
}

const flagCounts = computed(() => getFlagCounts(props.notes))
const summaryItems = computed<FlagSummaryItem[]>(() =>
  FLAG_ORDER.filter((flag) => flagCounts.value[flag] > 0).map((flag) => ({
    flag,
    count: flagCounts.value[flag],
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
        <FlagBadge :flag="item.flag" :count="item.count" test-id="flag-summary-item" />
      </li>
    </ul>
  </div>
</template>
