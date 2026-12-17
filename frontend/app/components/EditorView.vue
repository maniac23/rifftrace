<script setup lang="ts">
import { ArrowLeft, FileAudio, Flag, RefreshCw } from 'lucide-vue-next'
import { computed } from 'vue'
import {
  formatDuration,
  formatTempo,
  formatTempoConfidence,
  formatTimestamp,
  tuningSequence,
} from '~/lib/format'
import { formatMeasureCountLabel, formatNoteCountLabel } from '~/lib/notes'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()

const project = computed(() => store.activeProject)

const sourceFormat = computed(() => {
  const filename = project.value?.audio.originalFilename ?? ''
  const index = filename.lastIndexOf('.')
  return index >= 0 ? filename.slice(index + 1).toUpperCase() : 'AUDIO'
})

const metadata = computed(() => {
  const value = project.value
  if (!value) return []
  return [
    {
      label: 'Source audio',
      value: `${value.audio.originalFilename} · ${sourceFormat.value}`,
      testId: 'editor-source-audio',
    },
    {
      label: 'Normalized audio',
      value: `${(value.audio.sampleRate / 1000).toFixed(1)} kHz · Mono · ${value.audio.storedFile}`,
      testId: 'editor-normalized-audio',
    },
    {
      label: 'Duration',
      value: formatDuration(value.audio.durationSec),
      testId: 'editor-duration',
    },
    {
      label: 'Tempo',
      value: `${formatTempo(value.tempo.bpm)} · ${formatTempoConfidence(value.tempo.confidence)}`,
      testId: 'editor-tempo',
    },
    {
      label: 'Time signature',
      value: `${value.timeSignature.numerator}/${value.timeSignature.denominator}`,
      testId: 'editor-time-signature',
    },
    {
      label: 'Tuning',
      value: `${value.tuning.name} · ${tuningSequence(value.tuning)}`,
      testId: 'editor-tuning',
    },
    {
      label: 'Quantization',
      value: `${value.quantization.enabled ? 'On' : 'Off'} · ${value.quantization.grid} grid`,
      testId: 'editor-quantization',
    },
    {
      label: 'Analysis',
      value: `Onset ${value.analysis.onsetThreshold} · Frame ${value.analysis.frameThreshold} · Min note ${value.analysis.minimumNoteLengthMs} ms · Low confidence ${value.analysis.lowConfidenceThreshold} · ${value.analysis.modelVersion}`,
      testId: 'editor-analysis',
    },
    {
      label: 'Measures',
      value: `${value.measures.length}`,
      testId: 'editor-measures',
    },
    {
      label: 'Notes',
      value: `${value.notes.length}`,
      testId: 'editor-notes',
    },
    {
      label: 'Created',
      value: formatTimestamp(value.createdAt),
      testId: 'editor-created',
    },
  ]
})
</script>

<template>
  <section class="rt-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
    <div class="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4">
      <div v-if="store.activeStatus === 'loading' || store.activeStatus === 'idle'">
        <div
          class="flex flex-col gap-3"
          role="status"
          aria-busy="true"
          aria-live="polite"
        >
          <span class="sr-only">Loading project…</span>
          <div class="h-8 w-56 max-w-full animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-sunken" aria-hidden="true" />
          <div class="rt-panel h-[220px] animate-pulse rounded-[var(--rt-radius-lg)] bg-surface-sunken" aria-hidden="true" />
        </div>
      </div>

      <template v-else-if="store.activeStatus === 'error'">
        <Button variant="ghost" size="sm" class="self-start" @click="store.goToLibrary()">
          <Icon :icon="ArrowLeft" :size="16" />
          Back to Library
        </Button>
        <ErrorBanner
          title="Couldn't open project"
          :message="store.activeError?.message"
          tone="error"
        >
          <Button variant="primary" size="sm" @click="store.retryActiveProject()">
            <Icon :icon="RefreshCw" :size="16" />
            Retry
          </Button>
        </ErrorBanner>
      </template>

      <template v-else-if="project">
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <Button variant="ghost" size="sm" class="mb-2 -ml-2" @click="store.goToLibrary()">
              <Icon :icon="ArrowLeft" :size="16" />
              Back to Library
            </Button>
            <h1
              class="break-words text-xl font-semibold tracking-[-0.015em] text-text-primary"
              data-testid="editor-title"
            >
              {{ project.title }}
            </h1>
            <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
              <span class="inline-flex items-center gap-1.5">
                <Icon :icon="FileAudio" :size="16" />
                {{ project.audio.originalFilename }}
              </span>
              <span aria-hidden="true">·</span>
              <span>Updated {{ formatTimestamp(project.updatedAt) }}</span>
            </p>
          </div>
        </div>

        <div class="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
          <div class="flex min-w-0 flex-col gap-4">
            <TablatureViewport
              :project="project"
              :selected-note-id="store.selectedNoteId"
              @select-note="store.selectNote"
            />

            <section class="rt-panel min-w-0 rounded-[var(--rt-radius-lg)] p-4" aria-labelledby="transcription-heading">
              <div class="mb-3 flex items-center justify-between gap-2">
                <h2 id="transcription-heading" class="text-sm font-semibold text-text-primary">
                  Transcription
                </h2>
                <span class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
                  Editor
                </span>
              </div>
              <div
                v-if="project.notes.length > 0"
                class="min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-4"
                data-testid="transcription-summary"
              >
                <p class="text-[13px] font-medium text-text-primary">
                  {{ formatNoteCountLabel(project.notes.length) }} analyzed
                </p>
                <p class="mt-1 text-xs leading-relaxed text-text-muted">
                  Spans {{ formatMeasureCountLabel(project.measures.length) }}. Review pitch,
                  confidence, origin, review state, and flags in the Inspector Note List.
                </p>
              </div>
              <EmptyState
                v-else
                :icon="Flag"
                compact
                title="No notes detected"
                :description="`Analysis found no notes in this audio. The project is saved with ${formatMeasureCountLabel(project.measures.length)} and is ready for editing.`"
              />
            </section>
          </div>

          <div class="flex min-w-0 flex-col gap-4">
            <InspectorPanel
              :notes="project.notes"
              :selected-note-id="store.selectedNoteId"
              :low-confidence-threshold="project.analysis.lowConfidenceThreshold"
              @select-note="store.selectNote"
            />

            <section class="rt-panel min-w-0 rounded-[var(--rt-radius-lg)] p-4" aria-labelledby="metadata-heading">
              <h2 id="metadata-heading" class="mb-3 text-sm font-semibold text-text-primary">
                Project metadata
              </h2>
              <dl class="flex flex-col gap-2.5">
                <div
                  v-for="item in metadata"
                  :key="item.label"
                  class="grid min-w-0 grid-cols-[minmax(0,96px)_minmax(0,1fr)] gap-2 border-b border-border-subtle pb-2.5 last:border-b-0 last:pb-0"
                >
                  <dt class="text-xs text-text-muted">{{ item.label }}</dt>
                  <dd
                    class="min-w-0 break-words text-xs text-text-primary"
                    :data-testid="item.testId"
                  >
                    {{ item.value }}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      </template>

      <EmptyState
        v-else
        :icon="Flag"
        title="No project is open"
        description="Choose a project from the library to open it in the editor."
      >
        <Button variant="primary" size="sm" @click="store.goToLibrary()">Back to Library</Button>
      </EmptyState>
    </div>
  </section>
</template>
