<script setup lang="ts">
import { ChevronRight, FileAudio, Pencil, Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { formatDuration, formatTimestamp } from '~/lib/format'
import { formatMeasureCount, formatNoteCount } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{ project: PracticeProjectSummary }>()
const emit = defineEmits<{
  rename: [project: PracticeProjectSummary]
  delete: [project: PracticeProjectSummary]
}>()

const store = usePracticeStore()

const noteLabel = computed(() => formatNoteCount(props.project.noteCount))
const measureLabel = computed(() => formatMeasureCount(props.project.measureCount))
</script>

<template>
  <article
    class="rt-panel flex min-w-0 items-start gap-2 rounded-[var(--rt-radius-md)] p-3 transition-colors duration-[var(--rt-motion-fast)] focus-within:border-border-strong hover:border-border-strong"
  >
    <button
      type="button"
      class="flex min-w-0 flex-1 items-start gap-3 rounded-[var(--rt-radius-sm)] text-left"
      :data-project-id="props.project.id"
      :aria-label="`Open ${props.project.name}`"
      @click="store.openProject(props.project.id)"
    >
      <span
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-accent"
      >
        <Icon :icon="FileAudio" :size="20" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="flex items-start justify-between gap-2">
          <span
            class="line-clamp-2 min-w-0 break-words text-[13px] font-semibold leading-5 text-text-primary"
            :title="props.project.name"
          >
            {{ props.project.name }}
          </span>
          <Icon :icon="ChevronRight" :size="16" class="mt-0.5 shrink-0 text-text-muted" />
        </span>
        <span class="mt-0.5 block truncate text-xs text-text-muted">
          {{ props.project.tabTitle }} · {{ props.project.tabFormat.toUpperCase() }}
        </span>
        <span class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
          <span class="rt-numeric">{{ formatDuration(props.project.audioDurationSec) }}</span>
          <span class="rt-numeric">{{ measureLabel }}</span>
          <span>{{ props.project.tuningName }}</span>
          <span>{{ noteLabel }}</span>
        </span>
        <span class="mt-1 block text-[11px] text-text-muted">
          Updated {{ formatTimestamp(props.project.updatedAt) }}
        </span>
      </span>
    </button>

    <div class="flex shrink-0 items-center gap-1">
      <IconButton
        :label="`Rename ${props.project.name}`"
        variant="ghost"
        size="sm"
        :data-testid="`rename-project-${props.project.id}`"
        @click="emit('rename', props.project)"
      >
        <Icon :icon="Pencil" :size="16" />
      </IconButton>
      <IconButton
        :label="`Delete ${props.project.name}`"
        variant="ghost"
        size="sm"
        :data-testid="`delete-project-${props.project.id}`"
        @click="emit('delete', props.project)"
      >
        <Icon :icon="Trash2" :size="16" />
      </IconButton>
    </div>
  </article>
</template>
