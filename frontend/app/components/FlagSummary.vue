<script setup lang="ts">
import { CheckCircle2 } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { FLAG_TYPES } from '~/lib/fretboard'

const store = useStudioStore()
</script>

<template>
  <div
    v-if="store.flags.total > 0"
    class="flex flex-wrap items-center gap-1"
    role="status"
    :aria-label="`${store.flags.total} flags to review across ${store.flags.flaggedNotes} notes`"
  >
    <template v-for="flag in FLAG_TYPES" :key="flag">
      <span
        v-if="store.flags[flag] > 0"
        class="inline-flex items-center gap-1"
        :title="`${store.flags[flag]} ${flag} ${store.flags[flag] === 1 ? 'flag' : 'flags'}`"
      >
        <FlagBadge :type="flag" size="sm" />
        <span class="rt-numeric text-[11px] font-medium text-text-secondary">×{{ store.flags[flag] }}</span>
      </span>
    </template>
  </div>
  <span
    v-else
    class="inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2 text-[11px] font-medium text-text-secondary"
    role="status"
  >
    <CheckCircle2 :size="12" :stroke-width="2" class="text-accent" aria-hidden="true" />
    Transcribed
  </span>
</template>
