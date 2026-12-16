<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight, CheckCircle2, Clock3, FileAudio, Guitar, Pencil, Trash2 } from 'lucide-vue-next'
import { generateWaveform } from '~/data/mock'
import { formatClock } from '~/lib/music'
import { countFlags, FLAG_TYPES } from '~/lib/fretboard'
import type { Project } from '~/types/project'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{
  open: [projectId: string]
  rename: [projectId: string]
  delete: [projectId: string]
}>()

const waveform = computed(() => generateWaveform(props.project.waveformSeed, 44))
const flagCounts = computed(() => countFlags(props.project.notes))
const timeSignatureLabel = computed(
  () => `${props.project.timeSignature.numerator}/${props.project.timeSignature.denominator}`,
)
</script>

<template>
  <article
    class="group relative flex min-w-0 flex-col rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-raised"
    data-project-card
  >
    <button
      type="button"
      class="absolute inset-0 z-0 rounded-[var(--rt-radius-lg)] outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas"
      :aria-label="`Open ${props.project.title} in the editor`"
      @click="emit('open', props.project.id)"
    />

    <div class="pointer-events-none relative z-[1] flex min-w-0 flex-1 flex-col p-3">
      <div class="flex items-start gap-2.5">
        <span
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-accent transition-colors duration-[var(--rt-motion-fast)] group-hover:border-border-default"
        >
          <FileAudio :size="17" :stroke-width="1.9" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="flex min-w-0 items-start justify-between gap-2">
            <span
              class="line-clamp-2 min-w-0 break-words text-[13.5px] font-semibold leading-5 tracking-[-0.01em] text-text-primary"
              :title="props.project.title"
            >
              {{ props.project.title }}
            </span>
            <span
              v-if="flagCounts.total === 0"
              class="inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] font-medium leading-none text-text-secondary"
            >
              <CheckCircle2 :size="12" :stroke-width="2" class="text-accent" aria-hidden="true" />
              Transcribed
            </span>
          </span>
          <span class="mt-0.5 flex items-center gap-1.5 truncate text-xs text-text-muted">
            <span class="truncate">{{ props.project.artist }}</span>
            <span aria-hidden="true">·</span>
            <span class="truncate">{{ props.project.key }}</span>
          </span>
        </span>
        <span class="pointer-events-auto relative z-10 -mr-1.5 -mt-1.5 flex shrink-0 items-center gap-0.5">
          <IconButton
            label="Rename project"
            size="sm"
            @click="emit('rename', props.project.id)"
          >
            <Pencil :size="13" :stroke-width="2" aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Delete project"
            size="sm"
            @click="emit('delete', props.project.id)"
          >
            <Trash2 :size="13" :stroke-width="2" aria-hidden="true" />
          </IconButton>
        </span>
      </div>

      <span v-if="flagCounts.total > 0" class="mt-2 flex flex-wrap items-center gap-1">
        <template v-for="flag in FLAG_TYPES" :key="flag">
          <span v-if="flagCounts[flag] > 0" class="inline-flex items-center gap-1">
            <FlagBadge :type="flag" size="sm" />
            <span class="rt-numeric text-[11px] text-text-secondary">×{{ flagCounts[flag] }}</span>
          </span>
        </template>
      </span>

      <!-- Mini waveform strip -->
      <span
        class="mt-3 flex h-11 items-center gap-[2px] overflow-hidden rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2"
        aria-hidden="true"
      >
        <span
          v-for="(value, index) in waveform"
          :key="index"
          class="min-w-[2px] flex-1 rounded-full bg-accent/50 transition-colors duration-[var(--rt-motion-fast)] group-hover:bg-accent/80"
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

      <span class="mt-auto flex items-center justify-between gap-3 border-t border-border-subtle pt-2.5">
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
            class="text-text-muted transition-colors duration-[var(--rt-motion-fast)] group-hover:text-accent"
            aria-hidden="true"
          />
        </span>
      </span>
    </div>
  </article>
</template>
