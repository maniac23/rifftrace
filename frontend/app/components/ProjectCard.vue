<script setup lang="ts">
import { ChevronRight, Pencil, Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { formatDuration, formatTimestamp } from '~/lib/format'
import { formatMeasureCount, formatNoteCount } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore } from '~/stores/practice'

const INDEX_DIGITS = 2

const props = defineProps<{ project: PracticeProjectSummary; index: number }>()
const emit = defineEmits<{
  rename: [project: PracticeProjectSummary]
  delete: [project: PracticeProjectSummary]
}>()

const store = usePracticeStore()

const noteLabel = computed(() => formatNoteCount(props.project.noteCount))
const measureLabel = computed(() => formatMeasureCount(props.project.measureCount))
const channelLabel = computed(() => String(props.index + 1).padStart(INDEX_DIGITS, '0'))
</script>

<template>
  <article
    class="rt-project-row"
    data-testid="project-row"
    :style="{ '--rt-row-index': props.index }"
  >
    <button
      type="button"
      class="rt-project-row__open"
      :data-project-id="props.project.id"
      :aria-label="`Open ${props.project.name}`"
      @click="store.openProject(props.project.id)"
    >
      <span class="rt-project-row__idx rt-numeric" aria-hidden="true">{{ channelLabel }}</span>
      <span class="rt-project-row__main">
        <span class="rt-project-row__title" :title="props.project.name">
          {{ props.project.name }}
        </span>
        <span class="rt-project-row__sub">
          {{ props.project.tabTitle }} · {{ props.project.tabFormat.toUpperCase() }}
        </span>
        <span class="rt-project-row__updated">
          Updated {{ formatTimestamp(props.project.updatedAt) }}
        </span>
      </span>
      <span class="rt-project-row__meta">
        <span>
          <b class="rt-numeric">{{ formatDuration(props.project.audioDurationSec) }}</b>
          <small>Duration</small>
        </span>
        <span>
          <b class="rt-numeric">{{ measureLabel }}</b>
          <small>Measures</small>
        </span>
        <span>
          <b>{{ props.project.tuningName }}</b>
          <small>Tuning</small>
        </span>
        <span>
          <b>{{ noteLabel }}</b>
          <small>Notes</small>
        </span>
      </span>
      <span class="rt-project-row__go" aria-hidden="true">
        <Icon :icon="ChevronRight" :size="16" />
      </span>
    </button>

    <div class="rt-project-row__tools">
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
