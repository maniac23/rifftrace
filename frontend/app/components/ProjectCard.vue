<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight, CheckCircle2, Clock3, FileAudio, Flag, Guitar } from 'lucide-vue-next'
import { generateWaveform } from '~/data/mock'
import { formatClock } from '~/lib/music'
import type { Project } from '~/types/project'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ open: [projectId: string] }>()

const waveform = computed(() => generateWaveform(props.project.waveformSeed, 44))
const flaggedCount = computed(
  () => props.project.notes.filter((note) => note.flags.length > 0).length,
)
const timeSignatureLabel = computed(
  () => `${props.project.timeSignature.numerator}/${props.project.timeSignature.denominator}`,
)
</script>

<template>
  <button
    type="button"
    class="group flex w-full flex-col rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3 text-left transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-raised focus-visible:border-accent"
    :aria-label="`Open ${props.project.title} in the editor`"
    @click="emit('open', props.project.id)"
  >
    <div class="flex items-start gap-2.5">
      <span
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-accent transition-colors group-hover:border-border-default"
      >
        <FileAudio :size="17" :stroke-width="1.9" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="flex items-start justify-between gap-2">
          <span class="truncate text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-text-primary">
            {{ props.project.title }}
          </span>
          <span
            class="inline-flex h-[20px] shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border px-1.5 text-[10px] font-medium leading-none"
            :class="
              flaggedCount > 0
                ? 'border-flag-low-base bg-flag-low-subtle text-flag-low-text'
                : 'border-border-subtle bg-surface-sunken text-text-muted'
            "
          >
            <Flag v-if="flaggedCount > 0" :size="10" :stroke-width="2" aria-hidden="true" />
            <CheckCircle2 v-else :size="11" :stroke-width="2" class="text-accent" aria-hidden="true" />
            {{ flaggedCount > 0 ? `${flaggedCount} flagged` : 'Transcribed' }}
          </span>
        </span>
        <span class="mt-0.5 flex items-center gap-1.5 truncate text-xs text-text-muted">
          <span class="truncate">{{ props.project.artist }}</span>
          <span class="text-text-disabled" aria-hidden="true">·</span>
          <span class="truncate">{{ props.project.key }}</span>
        </span>
      </span>
    </div>

    <!-- Mini waveform strip -->
    <span
      class="mt-3 flex h-11 items-center gap-[2px] overflow-hidden rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2"
      aria-hidden="true"
    >
      <span
        v-for="(value, index) in waveform"
        :key="index"
        class="min-w-[2px] flex-1 rounded-full bg-accent/50 transition-colors group-hover:bg-accent/80"
        :style="{ height: `${Math.round(4 + value * 26)}px` }"
      />
    </span>

    <span class="mt-3 flex flex-wrap items-center gap-1.5">
      <span
        class="inline-flex h-6 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] text-text-secondary"
      >
        <Guitar :size="12" :stroke-width="1.9" class="text-text-muted" aria-hidden="true" />
        {{ props.project.tuning.name }}
      </span>
      <span
        class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] text-text-secondary"
      >
        {{ props.project.tempo }} BPM
      </span>
      <span
        class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] text-text-secondary"
      >
        {{ timeSignatureLabel }}
      </span>
      <span
        class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] text-text-secondary"
      >
        {{ props.project.notes.length }} notes
      </span>
    </span>

    <span class="mt-3 flex items-center justify-between gap-3 border-t border-border-subtle pt-2.5">
      <span class="flex min-w-0 items-center gap-1.5 text-[11px] text-text-muted">
        <Clock3 :size="12" :stroke-width="1.9" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ props.project.updatedLabel }} · {{ props.project.audioFormat }}</span>
      </span>
      <span class="flex shrink-0 items-center gap-2">
        <span class="rt-numeric text-[11.5px] font-medium text-text-secondary">
          {{ formatClock(props.project.durationSeconds) }}
        </span>
        <ArrowUpRight
          :size="14"
          :stroke-width="2"
          class="text-text-muted transition-colors group-hover:text-accent"
          aria-hidden="true"
        />
      </span>
    </span>
  </button>
</template>
