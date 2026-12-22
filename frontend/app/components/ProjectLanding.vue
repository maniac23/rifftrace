<script setup lang="ts">
import { AlertTriangle, ChevronLeft, FileAudio, FileMusic, Music2, RefreshCw } from 'lucide-vue-next'
import { computed } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { formatDuration, formatTimestamp, midiToNoteName } from '~/lib/format'
import {
  formatMeasureCount,
  formatNoteCount,
  formatRational,
  formatRationalNumber,
} from '~/lib/practice'
import { PROJECT_STATUS, usePracticeStore } from '~/stores/practice'

const store = usePracticeStore()
const errorMeta = useApiErrorMeta(() => store.activeError)
const project = computed(() => store.activeProject)
const activeTrack = computed(() => {
  const current = project.value
  if (!current) return null
  return (
    current.importedTab.tracks.find((track) => track.id === current.importedTab.activeTrackId) ??
    current.importedTab.tracks[0] ??
    null
  )
})
const activeTuning = computed(() => activeTrack.value?.tuning ?? null)
const tempoEntries = computed(() => project.value?.importedTab.writtenTempoMap ?? [])
const timeSignatureEntries = computed(() => project.value?.importedTab.timeSignatureMap ?? [])
const tracks = computed(() => project.value?.importedTab.tracks ?? [])
const alignment = computed(() => project.value?.alignment ?? null)
</script>

<template>
  <section
    class="rt-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6"
    data-testid="project-landing"
  >
    <div class="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4">
      <button
        type="button"
        class="inline-flex w-fit items-center gap-1 rounded-[var(--rt-radius-sm)] px-1.5 py-1 text-xs text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
        data-testid="back-to-library"
        @click="store.goToLibrary()"
      >
        <Icon :icon="ChevronLeft" :size="16" />
        Back to Library
      </button>

      <div
        v-if="store.activeStatus === PROJECT_STATUS.LOADING"
        class="flex flex-col gap-2"
        role="status"
        aria-busy="true"
      >
        <span class="sr-only">Loading project…</span>
        <div class="rt-panel h-24 animate-pulse rounded-[var(--rt-radius-md)] bg-surface-sunken" />
        <div class="rt-panel h-48 animate-pulse rounded-[var(--rt-radius-md)] bg-surface-sunken" />
      </div>

      <ErrorBanner
        v-else-if="store.activeStatus === PROJECT_STATUS.ERROR"
        title="Couldn't load project"
        :message="store.activeError ? `${store.activeError.message}${errorMeta ? ` (${errorMeta})` : ''}` : undefined"
        tone="error"
        data-testid="project-load-error"
      >
        <Button variant="primary" size="sm" @click="store.retryActiveProject()">
          <Icon :icon="RefreshCw" :size="16" />
          Retry
        </Button>
      </ErrorBanner>

      <template v-else-if="project">
        <div class="min-w-0">
          <h1
            class="break-words text-xl font-semibold tracking-[-0.01em] text-text-primary"
            data-testid="project-landing-name"
          >
            {{ project.name }}
          </h1>
          <p class="mt-1 text-xs text-text-muted">
            Saved {{ formatTimestamp(project.updatedAt) }} · schema v{{ project.schemaVersion }} ·
            Practice Project
          </p>
        </div>

        <div class="grid gap-4 md:grid-cols-2">
          <article class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4" data-testid="project-audio-meta">
            <h2 class="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Icon :icon="FileAudio" :size="16" class="text-accent" />
              Source Audio
            </h2>
            <dl class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
              <dt class="text-text-muted">File</dt>
              <dd class="truncate text-text-secondary" :title="project.sourceAudio.originalFilename">
                {{ project.sourceAudio.originalFilename }}
              </dd>
              <dt class="text-text-muted">Duration</dt>
              <dd class="rt-numeric text-text-secondary">
                {{ formatDuration(project.sourceAudio.durationSec) }}
              </dd>
              <dt class="text-text-muted">Format</dt>
              <dd class="text-text-secondary">
                {{ project.sourceAudio.format.toUpperCase() }} · {{ project.sourceAudio.mimeType }}
              </dd>
              <dt class="text-text-muted">Normalized</dt>
              <dd class="rt-numeric text-text-secondary">
                {{ project.sourceAudio.channels }} channel · {{ project.sourceAudio.sampleRate }} Hz ·
                {{ project.sourceAudio.bitDepth }}-bit PCM · {{ project.sourceAudio.storedFile }}
              </dd>
            </dl>
          </article>

          <article class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4" data-testid="project-tab-meta">
            <h2 class="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Icon :icon="FileMusic" :size="16" class="text-accent" />
              Imported Tab
            </h2>
            <dl class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
              <dt class="text-text-muted">Title</dt>
              <dd class="truncate text-text-secondary" :title="project.importedTab.title">
                {{ project.importedTab.title }}
              </dd>
              <dt class="text-text-muted">Source</dt>
              <dd class="text-text-secondary">
                {{ project.importedTab.sourceFormat.toUpperCase() }} ·
                {{ project.importedTab.originalFilename }}
              </dd>
              <dt class="text-text-muted">Parser</dt>
              <dd class="text-text-secondary">
                {{ project.importedTab.parser }} v{{ project.importedTab.parserVersion }}
              </dd>
              <dt class="text-text-muted">SHA-256</dt>
              <dd class="truncate font-mono text-[11px] text-text-muted" :title="project.importedTab.sourceSha256">
                {{ project.importedTab.sourceSha256 }}
              </dd>
              <dt class="text-text-muted">Measures</dt>
              <dd class="rt-numeric text-text-secondary">
                {{ formatMeasureCount(project.importedTab.measures.length) }}
              </dd>
            </dl>
          </article>
        </div>

        <article class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4" data-testid="project-score-summary">
          <h2 class="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Icon :icon="Music2" :size="16" class="text-accent" />
            Musical timing and tracks
          </h2>
          <div class="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-text-secondary">
            <div>
              <span class="text-text-muted">Written tempo: </span>
              <span
                v-for="(entry, index) in tempoEntries"
                :key="`${entry.beat.numerator}-${entry.beat.denominator}`"
                class="rt-numeric"
              >
                <template v-if="index > 0"> · </template>
                {{ formatRationalNumber(entry.bpm) }} BPM at beat {{ formatRational(entry.beat) }}
              </span>
            </div>
            <div>
              <span class="text-text-muted">Time signature: </span>
              <span
                v-for="(entry, index) in timeSignatureEntries"
                :key="`${entry.beat.numerator}-${entry.beat.denominator}-${entry.numerator}`"
              >
                <template v-if="index > 0"> · </template>
                {{ entry.numerator }}/{{ entry.denominator }} at beat {{ formatRational(entry.beat) }}
              </span>
            </div>
          </div>

          <div class="mt-3 overflow-x-auto">
            <table class="w-full border-collapse text-left text-xs">
              <thead class="text-text-muted">
                <tr>
                  <th class="border-b border-border-subtle px-2 py-1.5 font-medium">Track</th>
                  <th class="border-b border-border-subtle px-2 py-1.5 font-medium">Channel</th>
                  <th class="border-b border-border-subtle px-2 py-1.5 font-medium">Tuning</th>
                  <th class="border-b border-border-subtle px-2 py-1.5 font-medium">Notes</th>
                  <th class="border-b border-border-subtle px-2 py-1.5 font-medium">Active</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="track in tracks"
                  :key="track.id"
                  class="text-text-secondary"
                  :data-track-id="track.id"
                >
                  <td class="border-b border-border-subtle px-2 py-1.5">{{ track.name }}</td>
                  <td class="rt-numeric border-b border-border-subtle px-2 py-1.5">
                    {{ track.sourceChannel ?? '—' }}
                  </td>
                  <td class="border-b border-border-subtle px-2 py-1.5">{{ track.tuning.name }}</td>
                  <td class="rt-numeric border-b border-border-subtle px-2 py-1.5">
                    {{ formatNoteCount(track.notes.length) }}
                  </td>
                  <td class="border-b border-border-subtle px-2 py-1.5">
                    <span v-if="track.id === project.importedTab.activeTrackId" class="text-accent">
                      Active
                    </span>
                    <span v-else class="text-text-muted">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-if="activeTuning" class="mt-3 text-xs text-text-muted">
            Active tuning: {{ activeTuning.name }} · strings 1–6:
            <span class="rt-numeric">
              {{ activeTuning.strings.map((entry) => midiToNoteName(entry.openPitch)).join(' ') }}
            </span>
          </p>
        </article>

        <div class="grid gap-4 md:grid-cols-2">
          <article class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4" data-testid="project-import-report">
            <h2 class="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Icon :icon="AlertTriangle" :size="16" class="text-flag-out-text" />
              Import report
            </h2>
            <p class="mt-2 text-xs text-text-muted">
              Mapping mode: {{ project.importReport.mappingMode }} ·
              {{ project.importReport.warnings.length }}
              {{ project.importReport.warnings.length === 1 ? 'warning' : 'warnings' }} ·
              {{ project.importReport.losses.length }}
              {{ project.importReport.losses.length === 1 ? 'loss' : 'losses' }} ·
              {{ project.importReport.excludedNotes.length }} excluded
            </p>
            <p class="mt-1 text-xs text-text-muted">
              Encoding: {{ project.importReport.encoding ?? '—' }} ·
              Measures: {{ project.importReport.sourceMeasureCount }} source →
              {{ project.importReport.unrolledMeasureCount }} expanded
              ({{ project.importReport.repeatExpansionCount }} repeat expansion) ·
              Repeat fallback: {{ project.importReport.repeatFallback ? 'yes' : 'no' }}
            </p>
            <ul
              v-if="project.importReport.warnings.length > 0"
              class="mt-2 list-disc space-y-1 pl-5 text-xs text-text-secondary"
            >
              <li v-for="warning in project.importReport.warnings" :key="warning.code">
                {{ warning.message }} [{{ warning.code }}] ({{ warning.count }})
              </li>
            </ul>
            <ul
              v-if="project.importReport.losses.length > 0"
              class="mt-2 list-disc space-y-1 pl-5 text-xs text-text-secondary"
            >
              <li v-for="loss in project.importReport.losses" :key="loss.code">
                {{ loss.message }} ({{ loss.count }})
              </li>
            </ul>
            <ul
              v-if="project.importReport.excludedNotes.length > 0"
              class="mt-2 list-disc space-y-1 pl-5 text-xs text-text-secondary"
            >
              <li
                v-for="excluded in project.importReport.excludedNotes"
                :key="excluded.noteId"
              >
                {{ midiToNoteName(excluded.pitch) }} ({{ excluded.pitch }}) —
                {{ excluded.reason }}
              </li>
            </ul>
          </article>

          <article class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4" data-testid="project-alignment">
            <h2 class="text-sm font-semibold text-text-primary">Alignment</h2>
            <p class="mt-2 text-xs leading-relaxed text-text-muted">
              Alignment is provisional until the Studio Desk workspace arrives.
            </p>
            <dl
              v-if="alignment"
              class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs"
            >
              <dt class="text-text-muted">Anchor revision</dt>
              <dd class="rt-numeric text-text-secondary">{{ alignment.anchorRevision }}</dd>
              <dt class="text-text-muted">Tempo scale</dt>
              <dd class="rt-numeric text-text-secondary">{{ formatRational(alignment.tempoScale) }}</dd>
              <dt class="text-text-muted">Anchors</dt>
              <dd class="rt-numeric text-text-secondary">{{ alignment.anchors.length }}</dd>
            </dl>
          </article>
        </div>
      </template>
    </div>
  </section>
</template>
