<script setup lang="ts">
import { ArrowLeft, FileAudio, Flag, RefreshCw } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatAnalysisSummary } from '~/lib/analysis'
import {
  formatDuration,
  formatTempo,
  formatTempoConfidence,
  formatTimestamp,
  midiToNoteName,
  tuningSequence,
} from '~/lib/format'
import { FLAG_LABELS, formatBeat, hasActiveFlags } from '~/lib/notes'
import {
  resolveShortcut,
  SHORTCUT_ACTIONS,
  type ShortcutAction,
} from '~/lib/shortcuts'
import { beatsToSeconds, MS_PER_SECOND } from '~/lib/transport'
import { useStudioStore } from '~/stores/studio'
import { useTransportStore } from '~/stores/transport'

const store = useStudioStore()
const transport = useTransportStore()
const announcement = ref('')

const project = computed(() => store.activeProject)
const flaggedNotes = computed(() => {
  const value = project.value
  if (!value) return []
  return value.notes
    .filter(hasActiveFlags)
    .sort(
      (first, second) =>
        first.startBeat - second.startBeat ||
        second.pitch - first.pitch ||
        first.id.localeCompare(second.id),
    )
})

function focusNoteRow(noteId: string): void {
  const selector = `[data-testid="note-row"][data-note-id="${CSS.escape(noteId)}"]`
  const row = document.querySelector<HTMLElement>(selector)
  row?.focus()
}

function navigateFlaggedNote(direction: 1 | -1): void {
  const value = project.value
  const notes = flaggedNotes.value
  if (!value || notes.length === 0) return
  const currentIndex = notes.findIndex((note) => note.id === store.selectedNoteId)
  const nextIndex =
    currentIndex === -1
      ? direction === 1
        ? 0
        : notes.length - 1
      : (currentIndex + direction + notes.length) % notes.length
  const note = notes[nextIndex]!
  store.selectNote(note.id)
  transport.seekToMs(beatsToSeconds(note.startBeat, value.tempo.bpm) * MS_PER_SECOND)
  const labels = note.flags.map((flag) => FLAG_LABELS[flag]).join(', ')
  announcement.value = `Selected flagged note ${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)}: ${labels}.`
  void nextTick(() => focusNoteRow(note.id))
}

function announceHistoryError(label: 'Undo' | 'Redo'): void {
  const error = store.historyError
  const details = error?.details?.length ? ` ${error.details.join(' ')}` : ''
  announcement.value = error
    ? `${label} failed: ${error.message}${details}`
    : `${label} failed.`
}

async function runShortcutAction(action: ShortcutAction): Promise<void> {
  const value = project.value
  if (!value) return
  switch (action) {
    case SHORTCUT_ACTIONS.PLAY_PAUSE:
      transport.togglePlayPause()
      break
    case SHORTCUT_ACTIONS.PREVIOUS_BEAT:
      transport.stepBeat(-1, value.tempo.bpm)
      break
    case SHORTCUT_ACTIONS.NEXT_BEAT:
      transport.stepBeat(1, value.tempo.bpm)
      break
    case SHORTCUT_ACTIONS.SKIP_START:
      transport.skipToStart()
      break
    case SHORTCUT_ACTIONS.TOGGLE_LOOP:
      transport.toggleLooping()
      break
    case SHORTCUT_ACTIONS.NEXT_FLAGGED_NOTE:
      navigateFlaggedNote(1)
      break
    case SHORTCUT_ACTIONS.PREVIOUS_FLAGGED_NOTE:
      navigateFlaggedNote(-1)
      break
    case SHORTCUT_ACTIONS.UNDO:
      if (!store.canUndo) break
      try {
        await store.undo()
        announcement.value = 'Undid last edit.'
      } catch {
        announceHistoryError('Undo')
      }
      break
    case SHORTCUT_ACTIONS.REDO:
      if (!store.canRedo) break
      try {
        await store.redo()
        announcement.value = 'Redid last edit.'
      } catch {
        announceHistoryError('Redo')
      }
      break
  }
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (!project.value || store.activeStatus !== 'ready') return
  const action = resolveShortcut(event)
  if (!action) return
  event.preventDefault()
  void runShortcutAction(action)
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  transport.clearLoopRegion()
})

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
      value: `${(value.audio.sampleRate / MS_PER_SECOND).toFixed(1)} kHz · Mono · ${value.audio.storedFile}`,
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
      value: `${formatAnalysisSummary(value.analysis)} · ${value.analysis.modelVersion}`,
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
  <section
    class="rt-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6"
    data-testid="editor-scroll"
  >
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
            <WaveformPlayer :project="project" @select-note="store.selectNote" />

            <TablatureViewport
              :project="project"
              :selected-note-id="store.selectedNoteId"
              @select-note="store.selectNote"
            />

            <AnalysisSettingsPanel />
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
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="shortcut-announcer"
    >{{ announcement }}</p>
  </section>
</template>
