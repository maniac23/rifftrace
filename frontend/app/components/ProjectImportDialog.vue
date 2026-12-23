<script setup lang="ts">
import { AlertTriangle, CheckCircle2, FileAudio, FileMusic, Upload, X } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import { useDialogFocusReturn } from '~/composables/useDialogFocusReturn'
import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES, HTTP_STATUS } from '~/lib/constants'
import { midiToNoteName } from '~/lib/format'
import {
  GP_LEGACY_ENCODINGS,
  PRACTICE_TAB_ACCEPT,
  isGuitarProFilename,
  parseGuitarProFile,
  validateGuitarProFile,
  type GuitarProEncoding,
  type ParsedGuitarPro,
} from '~/lib/guitar-pro-import'
import {
  PRACTICE_AUDIO_ACCEPT,
  PRACTICE_AUDIO_FORMAT_SUMMARY,
  PRACTICE_MAX_AUDIO_BYTES,
  PRACTICE_MAX_AUDIO_MB,
  formatMeasureCount,
  formatNoteCount,
  formatPracticeNotePosition,
  formatRational,
  formatRationalNumber,
  validateMidiFile,
  validatePracticeAudioUpload,
} from '~/lib/practice'
import { previewGuitarPro, previewMidi } from '~/lib/practice-api'
import type {
  PracticeGuitarProPreview,
  PracticePreviewNote,
  PracticePreviewResponse,
} from '~/lib/practice-schemas'
import { PROJECT_TITLE_MAX_LENGTH, validateProjectTitle } from '~/lib/project'
import { BUILTIN_TUNINGS } from '~/lib/tunings'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{ isOpen: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const LEGACY_GP_FORMATS = new Set(['gp3', 'gp4', 'gp5'])

const store = usePracticeStore()
useDialogFocusReturn(() => props.isOpen)
const name = ref('')
const audioFile = ref<File | null>(null)
const tabFile = ref<File | null>(null)
const tuningId = ref('')
const activeTrackId = ref('')
const excludedNoteIds = ref<string[]>([])
const preview = ref<PracticePreviewResponse | null>(null)
const gpDraft = ref<ParsedGuitarPro | null>(null)
const gpPreview = ref<PracticeGuitarProPreview | null>(null)
const gpEncoding = ref<GuitarProEncoding>('windows-1252')
const isPreviewing = ref(false)
const isConfirmed = ref(false)
const isCommitting = ref(false)
const previewRequestId = ref(0)
const { error, errorMessage, clearError, setError } = useActionError(
  'Could not import the practice project.',
)

const nameValidation = computed(() => validateProjectTitle(name.value))
const isGuitarPro = computed(() => isGuitarProFilename(tabFile.value?.name ?? ''))
const previewMapping = computed(() => preview.value?.mapping ?? null)
const notes = computed<PracticePreviewNote[]>(() => previewMapping.value?.notes ?? [])
const unmappedCount = computed(() => previewMapping.value?.unmappedCount ?? 0)
const primaryTempo = computed(() => preview.value?.writtenTempoMap[0] ?? null)
const primaryTimeSignature = computed(() => preview.value?.timeSignatureMap[0] ?? null)
const gpPrimaryTempo = computed(() => gpPreview.value?.writtenTempoMap[0] ?? null)
const gpPrimaryTimeSignature = computed(() => gpPreview.value?.timeSignatureMap[0] ?? null)
const isLegacyGp = computed(() => {
  const filename = tabFile.value?.name.toLowerCase() ?? ''
  return ['.gp3', '.gp4', '.gp5'].some((extension) => filename.endsWith(extension))
})
const hasBlockingUnmapped = computed(() => unmappedCount.value > 0)
const canPreview = computed(
  () =>
    tabFile.value !== null &&
    !isPreviewing.value &&
    (isGuitarPro.value || tuningId.value.length > 0),
)
const canCommit = computed(
  () =>
    nameValidation.value.ok &&
    audioFile.value !== null &&
    tabFile.value !== null &&
    isConfirmed.value &&
    !isCommitting.value &&
    (isGuitarPro.value
      ? gpPreview.value !== null
      : tuningId.value.length > 0 &&
        preview.value !== null &&
        previewMapping.value !== null &&
        !hasBlockingUnmapped.value),
)
const audioSizeLabel = computed(() => {
  if (!audioFile.value) return ''
  const megabytes = audioFile.value.size / PRACTICE_MAX_AUDIO_BYTES * PRACTICE_MAX_AUDIO_MB
  return `${audioFile.value.name} · ${megabytes.toFixed(1)} MB`
})
const previewButtonLabel = computed(() =>
  isGuitarPro.value ? 'Parse & review tab' : 'Preview MIDI mapping',
)
const previewHint = computed(() =>
  isGuitarPro.value
    ? 'GP3–GP8 files are parsed in your browser before the review report is required.'
    : 'Choose a tuning and preview before confirming the import.',
)

function resetFlow(): void {
  name.value = ''
  audioFile.value = null
  tabFile.value = null
  tuningId.value = ''
  activeTrackId.value = ''
  excludedNoteIds.value = []
  preview.value = null
  gpDraft.value = null
  gpPreview.value = null
  gpEncoding.value = 'windows-1252'
  isPreviewing.value = false
  isConfirmed.value = false
  isCommitting.value = false
  previewRequestId.value += 1
  clearError()
}

watch(
  () => props.isOpen,
  (isOpen) => {
    if (isOpen) resetFlow()
  },
  { immediate: true },
)

function setValidationError(message: string): void {
  setError(new ApiRequestError(HTTP_STATUS.BAD_REQUEST, ERROR_CODES.VALIDATION_ERROR, message))
}

function handleAudioChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  clearError()
  if (!file) {
    audioFile.value = null
    return
  }
  const validationError = validatePracticeAudioUpload(file)
  if (validationError) {
    audioFile.value = null
    input.value = ''
    setError(validationError)
    return
  }
  audioFile.value = file
  if (!name.value.trim()) {
    name.value = file.name.replace(/\.[^.]+$/, '').slice(0, PROJECT_TITLE_MAX_LENGTH)
  }
}

function handleTabChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  clearError()
  if (!file) {
    tabFile.value = null
    resetPreview()
    return
  }
  if (isGuitarProFilename(file.name)) {
    const gpError = validateGuitarProFile(file)
    if (gpError) {
      tabFile.value = null
      input.value = ''
      setError(gpError)
      return
    }
    tabFile.value = file
    gpEncoding.value = 'windows-1252'
  } else {
    const validationError = validateMidiFile(file)
    if (validationError) {
      tabFile.value = null
      input.value = ''
      setValidationError(validationError)
      return
    }
    tabFile.value = file
  }
  activeTrackId.value = ''
  resetPreview()
}

function handleTuningChange(): void {
  resetPreview()
}

function handleActiveTrackChange(): void {
  isConfirmed.value = false
  void runPreview()
}

function resetPreview(): void {
  preview.value = null
  gpDraft.value = null
  gpPreview.value = null
  isConfirmed.value = false
  excludedNoteIds.value = []
  previewRequestId.value += 1
  isPreviewing.value = false
}

async function runPreview(): Promise<void> {
  if (isGuitarPro.value) {
    await runGuitarProPreview()
  } else {
    await runMidiPreview()
  }
}

async function runMidiPreview(): Promise<void> {
  if (!tabFile.value || !tuningId.value) return
  const requestId = previewRequestId.value + 1
  previewRequestId.value = requestId
  isPreviewing.value = true
  isConfirmed.value = false
  clearError()
  try {
    const response = await previewMidi(store.apiBase, {
      tab: tabFile.value,
      tuningId: tuningId.value,
      excludedNoteIds: excludedNoteIds.value,
      activeTrackId: activeTrackId.value || undefined,
    })
    if (previewRequestId.value !== requestId) return
    preview.value = response
    if (!activeTrackId.value) activeTrackId.value = response.activeTrackId
  } catch (caught) {
    if (previewRequestId.value !== requestId) return
    preview.value = null
    setError(caught)
  } finally {
    if (previewRequestId.value === requestId) isPreviewing.value = false
  }
}

async function runGuitarProPreview(isReparse = true): Promise<void> {
  if (!tabFile.value) return
  const requestId = previewRequestId.value + 1
  previewRequestId.value = requestId
  isPreviewing.value = true
  isConfirmed.value = false
  clearError()
  try {
    let draft = gpDraft.value
    if (isReparse || !draft) {
      const parsed = await parseGuitarProFile(tabFile.value, {
        encoding: gpEncoding.value,
      })
      if (previewRequestId.value !== requestId) return
      draft = parsed
      gpDraft.value = parsed
      const isTrackStillPresent = parsed.draft.tracks.some(
        (track) => track.id === activeTrackId.value,
      )
      if (!isTrackStillPresent) {
        activeTrackId.value = parsed.draft.suggestedActiveTrackId ?? parsed.draft.tracks[0]?.id ?? ''
      }
    }
    const response = await previewGuitarPro(store.apiBase, {
      tab: tabFile.value,
      draft: draft.draft,
      activeTrackId: activeTrackId.value || undefined,
      encoding: LEGACY_GP_FORMATS.has(draft.draft.sourceFormat) ? draft.encoding : undefined,
    })
    if (previewRequestId.value !== requestId) return
    gpPreview.value = response
    activeTrackId.value = response.activeTrackId
  } catch (caught) {
    if (previewRequestId.value !== requestId) return
    gpPreview.value = null
    setError(caught)
  } finally {
    if (previewRequestId.value === requestId) isPreviewing.value = false
  }
}

function handleEncodingChange(): void {
  isConfirmed.value = false
  if (!gpDraft.value) return
  resetPreviewKeepEncoding()
  void runGuitarProPreview()
}

function resetPreviewKeepEncoding(): void {
  preview.value = null
  gpDraft.value = null
  gpPreview.value = null
  excludedNoteIds.value = []
  previewRequestId.value += 1
  isPreviewing.value = false
}

function toggleExcluded(noteId: string): void {
  if (excludedNoteIds.value.includes(noteId)) {
    excludedNoteIds.value = excludedNoteIds.value.filter((id) => id !== noteId)
  } else {
    excludedNoteIds.value = [...excludedNoteIds.value, noteId]
  }
  void runMidiPreview()
}

function close(): void {
  if (isCommitting.value) return
  emit('update:open', false)
}

async function commit(): Promise<void> {
  if (!canCommit.value || !audioFile.value || !tabFile.value) return
  isCommitting.value = true
  clearError()
  try {
    const common = {
      name: nameValidation.value.ok ? nameValidation.value.value : name.value.trim(),
      audio: audioFile.value,
      tab: tabFile.value,
      activeTrackId: activeTrackId.value || undefined,
    }
    if (isGuitarPro.value) {
      if (!gpDraft.value || !gpPreview.value) return
      await store.createProject({
        ...common,
        excludedNoteIds: [],
        tabSha256: gpPreview.value.sourceSha256,
        draft: { ...gpDraft.value.draft, encoding: gpDraft.value.encoding },
        report: gpPreview.value.importReport,
        encoding: LEGACY_GP_FORMATS.has(gpDraft.value.draft.sourceFormat)
          ? gpDraft.value.encoding
          : undefined,
      })
    } else {
      if (!preview.value) return
      await store.createProject({
        ...common,
        tuningId: tuningId.value,
        excludedNoteIds: excludedNoteIds.value,
        tabSha256: preview.value.sourceSha256,
      })
    }
    emit('update:open', false)
  } catch (caught) {
    setError(caught)
  } finally {
    isCommitting.value = false
  }
}
</script>

<template>
  <DialogRoot :open="props.isOpen" @update:open="(open) => (open ? emit('update:open', true) : close())">
    <DialogPortal>
      <DialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
      <DialogContent
        class="rt-dialog-frame rt-dialog-surface w-[min(calc(100vw-2rem),760px)]"
        data-testid="import-dialog"
      >
        <div class="rt-dialog-header">
          <div class="min-w-0">
            <DialogTitle class="rt-dialog-title">
              Create Practice Project
            </DialogTitle>
            <DialogDescription class="rt-dialog-description">
              Choose normalized audio and a Standard MIDI or Guitar Pro 3–8 tab, then review the mapping or import report.
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton
              label="Close import dialog"
              variant="ghost"
              size="sm"
              data-testid="import-cancel"
              @click="close"
            >
              <Icon :icon="X" :size="16" />
            </IconButton>
          </DialogClose>
        </div>

        <div class="rt-scrollbar rt-dialog-body">
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="min-w-0">
              <label class="rt-field-label block text-text-secondary" for="import-name-input">
                Project name
              </label>
              <input
                id="import-name-input"
                v-model="name"
                type="text"
                :maxlength="PROJECT_TITLE_MAX_LENGTH"
                class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-[13px] text-text-primary transition-colors placeholder:text-text-muted focus:border-accent"
                placeholder="My riff"
                data-testid="import-name-input"
              >
            </div>
            <div v-if="!isGuitarPro" class="min-w-0">
              <label class="rt-field-label block text-text-secondary" for="import-tuning-select">
                Tuning
              </label>
              <select
                id="import-tuning-select"
                v-model="tuningId"
                class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-[13px] text-text-primary transition-colors focus:border-accent"
                data-testid="import-tuning-select"
                @change="handleTuningChange"
              >
                <option value="" disabled>Choose a six-string tuning</option>
                <option v-for="tuning in BUILTIN_TUNINGS" :key="tuning.id" :value="tuning.id">
                  {{ tuning.name }}
                </option>
              </select>
            </div>
          </div>

          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label
              class="flex min-w-0 cursor-pointer flex-col gap-2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3 transition-colors hover:border-border-strong focus-within:border-accent"
            >
              <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                <Icon :icon="FileAudio" :size="16" class="text-accent" />
                Source Audio
              </span>
              <span class="text-[11px] leading-4 text-text-muted">
                {{ PRACTICE_AUDIO_FORMAT_SUMMARY }}. Normalized to mono 44.1 kHz 16-bit WAV.
              </span>
              <input
                type="file"
                :accept="PRACTICE_AUDIO_ACCEPT"
                class="text-xs text-text-secondary file:mr-2 file:rounded-[var(--rt-radius-sm)] file:border-0 file:bg-surface-raised file:px-2 file:py-1 file:text-xs file:text-text-primary"
                data-testid="import-audio-input"
                @change="handleAudioChange"
              >
              <span v-if="audioFile" class="truncate text-[11px] text-text-secondary">
                {{ audioSizeLabel }}
              </span>
              <span v-else class="text-[11px] text-text-muted">Max {{ PRACTICE_MAX_AUDIO_MB }} MB</span>
            </label>

            <label
              class="flex min-w-0 cursor-pointer flex-col gap-2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3 transition-colors hover:border-border-strong focus-within:border-accent"
            >
              <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                <Icon :icon="FileMusic" :size="16" class="text-accent" />
                MIDI or Guitar Pro tab
              </span>
              <span class="text-[11px] leading-4 text-text-muted">
                Standard MIDI (.mid/.midi) or Guitar Pro 3–8 (.gp3/.gp4/.gp5/.gpx/.gp). Guitar Pro is parsed in your browser.
              </span>
              <input
                type="file"
                :accept="PRACTICE_TAB_ACCEPT"
                class="text-xs text-text-secondary file:mr-2 file:rounded-[var(--rt-radius-sm)] file:border-0 file:bg-surface-raised file:px-2 file:py-1 file:text-xs file:text-text-primary"
                data-testid="import-tab-input"
                @change="handleTabChange"
              >
              <span v-if="tabFile" class="truncate text-[11px] text-text-secondary">
                {{ tabFile.name }}
              </span>
            </label>
          </div>

          <div
            v-if="isGuitarPro && isLegacyGp"
            class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
          >
            <label for="import-encoding-select" class="rt-field-label text-text-secondary">Legacy text encoding</label>
            <select
              id="import-encoding-select"
              v-model="gpEncoding"
              class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
              data-testid="import-encoding-select"
              :disabled="isPreviewing"
              @change="handleEncodingChange"
            >
              <option v-for="encoding in GP_LEGACY_ENCODINGS" :key="encoding" :value="encoding">
                {{ encoding }}
              </option>
            </select>
            <span class="text-[11px] text-text-muted">
              Defaults to windows-1252 for GP3–GP5. Changing it re-parses before commit.
            </span>
          </div>

          <div class="mt-4 flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="md"
              :disabled="!canPreview"
              :loading="isPreviewing"
              data-testid="import-preview-button"
              @click="runPreview"
            >
              <Icon :icon="Upload" :size="16" />
              {{ previewButtonLabel }}
            </Button>
            <span class="text-[11px] text-text-muted">
              {{ previewHint }}
            </span>
          </div>

          <ErrorBanner
            v-if="error"
            class="mt-3"
            title="Couldn't import project"
            :message="errorMessage"
            data-testid="import-error"
          />

          <section
            v-if="gpPreview"
            class="mt-4 min-w-0 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3"
            aria-labelledby="import-gp-preview-heading"
            data-testid="import-gp-preview"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h3 id="import-gp-preview-heading" class="text-sm font-semibold text-text-primary">
                  Guitar Pro import report
                </h3>
                <p class="mt-0.5 text-xs text-text-muted">
                  {{ gpPreview.title }} · {{ gpPreview.sourceFormat.toUpperCase() }} ·
                  {{ gpPreview.encoding }} ·
                  {{ formatMeasureCount(gpPreview.measures.length) }} ·
                  {{ gpPreview.originalFilename }}
                </p>
              </div>
              <span
                class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle px-2 py-1 text-[11px] text-text-secondary"
              >
                <Icon :icon="CheckCircle2" :size="16" class="text-accent" />
                {{ gpPreview.parser }} {{ gpPreview.parserVersion }}
              </span>
            </div>

            <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
              <span v-if="gpPrimaryTempo">
                Tempo:
                <span class="rt-numeric">{{ formatRationalNumber(gpPrimaryTempo.bpm) }} BPM</span>
                (<span class="rt-numeric">{{ gpPreview.writtenTempoMap.length }}</span>
                {{ gpPreview.writtenTempoMap.length === 1 ? 'entry' : 'entries' }})
              </span>
              <span v-if="gpPrimaryTimeSignature">
                Time signature: <span class="rt-numeric">{{ gpPrimaryTimeSignature.numerator }}/{{ gpPrimaryTimeSignature.denominator }}</span>
                (<span class="rt-numeric">{{ gpPreview.timeSignatureMap.length }}</span>
                {{ gpPreview.timeSignatureMap.length === 1 ? 'entry' : 'entries' }})
              </span>
              <span>Tuning: {{ gpPreview.tuning.name }}</span>
              <span>
                Measures: <span class="rt-numeric">{{ gpPreview.sourceMeasureCount }}</span> source →
                <span class="rt-numeric">{{ gpPreview.measures.length }}</span> expanded
                (<span class="rt-numeric">{{ gpPreview.repeatExpansionCount }}</span> repeat expansion)
              </span>
              <span>Notes: <span class="rt-numeric">{{ formatNoteCount(gpPreview.noteCount) }}</span></span>
              <span>Encoding used: {{ gpPreview.encoding }}</span>
            </div>

            <div
              v-if="gpPreview.repeatFallback"
              class="mt-3 rounded-[var(--rt-radius-lg)] border border-danger bg-danger-surface p-2 text-xs text-danger-text"
              role="alert"
              data-testid="import-repeat-fallback"
            >
              Repeat structure was invalid or non-progressing; imported one source-order pass
              without expansion.
            </div>

            <div class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <label for="import-active-track-select" class="rt-field-label text-text-secondary">Active track</label>
              <select
                id="import-active-track-select"
                v-model="activeTrackId"
                class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                data-testid="import-active-track-select"
                :disabled="isPreviewing"
                @change="handleActiveTrackChange"
              >
                <option
                  v-for="track in gpDraft?.draft.tracks ?? []"
                  :key="track.id"
                  :value="track.id"
                >
                  {{ track.name }} ({{ formatNoteCount(track.notes.length) }})
                </option>
              </select>
              <span class="text-[11px] text-text-muted">
                Supported six-string guitar tracks: <span class="rt-numeric">{{ gpDraft?.draft.tracks.length ?? 0 }}</span>
              </span>
            </div>

            <div
              v-if="gpPreview.importReport.warnings.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-warnings"
            >
              <p class="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                <Icon :icon="AlertTriangle" :size="16" class="text-danger-text" />
                Import warnings
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-[11px] text-text-secondary">
                <li v-for="warning in gpPreview.importReport.warnings" :key="warning.code + warning.message">
                  {{ warning.message }} [{{ warning.code }}] ({{ warning.count }})
                </li>
              </ul>
            </div>

            <div
              v-if="gpPreview.importReport.losses.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-losses"
            >
              <p class="text-xs font-medium text-text-primary">Dropped / approximated features</p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-[11px] text-text-secondary">
                <li v-for="loss in gpPreview.importReport.losses" :key="loss.code">
                  {{ loss.message }} (<span class="rt-numeric">{{ loss.count }}</span>)
                </li>
              </ul>
            </div>

            <label class="mt-3 flex items-start gap-2 text-xs text-text-secondary">
              <input
                v-model="isConfirmed"
                type="checkbox"
                class="mt-0.5"
                data-testid="import-confirm-gp-review"
              >
              <span>
                I confirm this Guitar Pro import report. The normalized tab is authoritative and
                the original GP file is retained as provenance.
              </span>
            </label>
          </section>

          <section
            v-if="preview"
            class="mt-4 min-w-0 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3"
            aria-labelledby="import-preview-heading"
            data-testid="import-preview"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h3 id="import-preview-heading" class="text-sm font-semibold text-text-primary">
                  MIDI mapping preview
                </h3>
                <p class="mt-0.5 text-xs text-text-muted">
                  {{ preview.title }} · {{ preview.sourceFormat.toUpperCase() }} ·
                  {{ formatMeasureCount(preview.measures.length) }} ·
                  {{ preview.originalFilename }}
                </p>
              </div>
              <span
                class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle px-2 py-1 text-[11px] text-text-secondary"
              >
                <Icon :icon="CheckCircle2" :size="16" class="text-accent" />
                Derived · unlocked
              </span>
            </div>

            <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
              <span v-if="primaryTempo">
                Tempo:
                <span class="rt-numeric">
                  {{ formatRationalNumber(primaryTempo.bpm) }} BPM
                </span>
              </span>
              <span v-if="primaryTimeSignature">
                Time signature:
                {{ primaryTimeSignature.numerator }}/{{ primaryTimeSignature.denominator }}
              </span>
              <span>
                Tuning: {{ preview.tuning?.name ?? '—' }}
              </span>
              <span>
                Tracks:
                {{
                  preview.tracks
                    .map((track) => `${track.name} (${formatNoteCount(track.noteCount)})`)
                    .join(', ')
                }}
              </span>
            </div>

            <div
              v-if="preview.tracks.length > 1"
              class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
            >
              <label for="import-active-track-select" class="rt-field-label text-text-secondary">Active track</label>
              <select
                id="import-active-track-select"
                v-model="activeTrackId"
                class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                data-testid="import-active-track-select"
                :disabled="isPreviewing"
                @change="handleActiveTrackChange"
              >
                <option v-for="track in preview.tracks" :key="track.id" :value="track.id">
                  {{ track.name }} ({{ formatNoteCount(track.noteCount) }})
                </option>
              </select>
            </div>

            <div
              v-if="preview.importReport.warnings.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-warnings"
            >
              <p class="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                <Icon :icon="AlertTriangle" :size="16" class="text-danger-text" />
                Import warnings
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-[11px] text-text-secondary">
                <li v-for="warning in preview.importReport.warnings" :key="warning.code">
                  {{ warning.message }} ({{ warning.count }})
                </li>
              </ul>
            </div>

            <div
              v-if="preview.importReport.losses.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-losses"
            >
              <p class="text-xs font-medium text-text-primary">Import loss report</p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-[11px] text-text-secondary">
                <li v-for="loss in preview.importReport.losses" :key="loss.code">
                  {{ loss.message }} (<span class="rt-numeric">{{ loss.count }}</span>)
                </li>
              </ul>
            </div>

            <div
              v-if="hasBlockingUnmapped"
              class="mt-3 rounded-[var(--rt-radius-lg)] border border-danger bg-danger-surface p-2 text-xs text-danger-text"
              role="alert"
              data-testid="import-unmapped-warning"
            >
              <span class="rt-numeric">{{ unmappedCount }}</span>
              {{ unmappedCount === 1 ? 'note is' : 'notes are' }} outside this tuning. Change the
              tuning or explicitly exclude the unmapped
              {{ unmappedCount === 1 ? 'note' : 'notes' }} before creating the project.
            </div>

            <div class="mt-3 max-h-64 overflow-y-auto rounded-[var(--rt-radius-sm)] border border-border-subtle">
              <table class="w-full border-collapse text-left text-[11px]">
                <thead class="sticky top-0 bg-surface-raised text-text-muted">
                  <tr>
                    <th class="px-2 py-1.5 font-medium">Exclude</th>
                    <th class="px-2 py-1.5 font-medium">Pitch</th>
                    <th class="px-2 py-1.5 font-medium">Start beat</th>
                    <th class="px-2 py-1.5 font-medium">Duration</th>
                    <th class="px-2 py-1.5 font-medium">Velocity</th>
                    <th class="px-2 py-1.5 font-medium">Position</th>
                    <th class="px-2 py-1.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="note in notes"
                    :key="note.id"
                    class="border-t border-border-subtle text-text-secondary"
                    :data-note-id="note.id"
                    :data-note-unmapped="note.unmapped ? 'true' : 'false'"
                  >
                    <td class="p-0">
                      <label class="flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          class="h-4 w-4 cursor-pointer"
                          :checked="note.excluded"
                          :aria-label="`Exclude note ${midiToNoteName(note.pitch)}`"
                          :data-testid="`import-exclude-${note.id}`"
                          :disabled="isPreviewing"
                          @change="toggleExcluded(note.id)"
                        >
                      </label>
                    </td>
                    <td class="px-2 py-1.5 font-medium text-text-primary">
                      {{ midiToNoteName(note.pitch) }} ({{ note.pitch }})
                    </td>
                    <td class="rt-numeric px-2 py-1.5">{{ formatRational(note.startBeat) }}</td>
                    <td class="rt-numeric px-2 py-1.5">{{ formatRational(note.durationBeats) }}</td>
                    <td class="rt-numeric px-2 py-1.5">{{ note.velocity }}</td>
                    <td
                      class="px-2 py-1.5"
                      :class="note.unmapped ? 'text-danger-text' : ''"
                    >
                      {{ formatPracticeNotePosition(note) }}
                    </td>
                    <td class="px-2 py-1.5">
                      <span v-if="note.excluded" class="text-text-muted">Excluded</span>
                      <span v-else-if="note.unmapped" class="text-danger-text">Unmapped</span>
                      <span v-else class="text-accent">Derived · unlocked</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <label class="mt-3 flex items-start gap-2 text-xs text-text-secondary">
              <input
                v-model="isConfirmed"
                type="checkbox"
                class="mt-0.5"
                data-testid="import-confirm-mapping"
              >
              <span>
                I confirm this MIDI mapping preview. Derived positions stay unlocked and editable
                later.
              </span>
            </label>
          </section>

          <p v-if="!preview && !isPreviewing" class="mt-4 text-xs text-text-muted">
            Choose audio and a MIDI or Guitar Pro tab, then preview or review to see positions, timing, warnings, and losses.
          </p>
        </div>

        <div class="rt-dialog-footer justify-between">
          <span v-if="preview && !nameValidation.ok" class="text-xs text-danger-text">
            {{ nameValidation.message }}
          </span>
          <span v-else-if="preview && !isConfirmed" class="text-xs text-text-muted">
            Confirm the import review to create the project.
          </span>
          <span v-else class="text-xs text-text-muted">
            Commit writes an atomic local project bundle.
          </span>
          <div class="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              :disabled="isCommitting"
              data-testid="import-cancel-button"
              @click="close"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              :disabled="!canCommit"
              :loading="isCommitting"
              data-testid="import-commit-button"
              @click="commit"
            >
              {{ isCommitting ? 'Creating…' : 'Create project' }}
            </Button>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
