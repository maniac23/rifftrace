<script setup lang="ts">
import { AlertTriangle, CheckCircle2, FileAudio, FileMusic, Upload, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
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
import { replacementPreservesAlignment } from '~/lib/practice-replacement'
import { BUILTIN_TUNINGS } from '~/lib/tunings'
import { usePracticeStore, type ReplacementKind } from '~/stores/practice'

const props = defineProps<{ kind: ReplacementKind }>()
const emit = defineEmits<{ close: [] }>()

const LEGACY_GP_FORMATS = new Set(['gp3', 'gp4', 'gp5'])
const BYTES_PER_MB = 1024 * 1024
const SIZE_DECIMAL_PLACES = 1

const store = usePracticeStore()
useDialogFocusReturn(() => true)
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
const isResetConfirmOpen = ref(false)
const previewRequestId = ref(0)
const { error, errorMessage, clearError, setError } = useActionError(
  'Could not replace the project file.',
)

const isAudioReplacement = computed(() => props.kind === 'audio')
const isGuitarPro = computed(() => isGuitarProFilename(tabFile.value?.name ?? ''))
const isLegacyGp = computed(() => {
  const filename = tabFile.value?.name.toLowerCase() ?? ''
  return ['.gp3', '.gp4', '.gp5'].some((extension) => filename.endsWith(extension))
})
const isCommitting = computed(() => store.isReplacingFile)
const previewMapping = computed(() => preview.value?.mapping ?? null)
const notes = computed<PracticePreviewNote[]>(() => previewMapping.value?.notes ?? [])
const unmappedCount = computed(() => previewMapping.value?.unmappedCount ?? 0)
const primaryTempo = computed(() => preview.value?.writtenTempoMap[0] ?? null)
const primaryTimeSignature = computed(() => preview.value?.timeSignatureMap[0] ?? null)
const gpPrimaryTempo = computed(() => gpPreview.value?.writtenTempoMap[0] ?? null)
const gpPrimaryTimeSignature = computed(() => gpPreview.value?.timeSignatureMap[0] ?? null)
const hasBlockingUnmapped = computed(() => unmappedCount.value > 0)

const currentRevision = computed(() => store.activeProject?.alignment.anchorRevision ?? 0)
const candidateTab = computed<PracticePreviewResponse | PracticeGuitarProPreview | null>(() =>
  isGuitarPro.value ? gpPreview.value : preview.value,
)
const isAlignmentPreserved = computed(() => {
  const project = store.activeProject
  const candidate = candidateTab.value
  if (!project || !candidate) return false
  return replacementPreservesAlignment(project, candidate)
})
const isAlignmentResetRequired = computed(() =>
  isAudioReplacement.value ? true : !isAlignmentPreserved.value,
)
const nextRevision = computed(() => currentRevision.value + 1)

const canPreview = computed(
  () =>
    tabFile.value !== null &&
    !isPreviewing.value &&
    (isGuitarPro.value || tuningId.value.length > 0),
)
const canCommitAudio = computed(
  () => audioFile.value !== null && !isCommitting.value && store.activeProject !== null,
)
const canCommitTab = computed(
  () =>
    tabFile.value !== null &&
    isConfirmed.value &&
    !isPreviewing.value &&
    !isCommitting.value &&
    store.activeProject !== null &&
    (isGuitarPro.value
      ? gpDraft.value !== null && gpPreview.value !== null
      : tuningId.value.length > 0 &&
        preview.value !== null &&
        previewMapping.value !== null &&
        !hasBlockingUnmapped.value),
)
const canCommit = computed(() =>
  isAudioReplacement.value ? canCommitAudio.value : canCommitTab.value,
)
const audioSizeLabel = computed(() => {
  if (!audioFile.value) return ''
  const megabytes = (audioFile.value.size / BYTES_PER_MB).toFixed(SIZE_DECIMAL_PLACES)
  return `${audioFile.value.name} · ${megabytes} MB`
})
const previewButtonLabel = computed(() =>
  isGuitarPro.value ? 'Parse & review tab' : 'Preview MIDI mapping',
)
const previewHint = computed(() =>
  isGuitarPro.value
    ? 'GP3–GP8 files are parsed in your browser before the replacement review report is required.'
    : 'Choose a tuning and preview the mapping before replacing the tab.',
)
const dialogTitle = computed(() =>
  isAudioReplacement.value ? 'Replace Source Audio' : 'Replace Imported Tab',
)
const dialogDescription = computed(() =>
  isAudioReplacement.value
    ? 'Upload new Source Audio and review the replacement. The Imported Tab and project metadata stay unchanged.'
    : 'Upload a Standard MIDI or Guitar Pro file, review its mapping or import report, and confirm the replacement.',
)
const hasManualAnchor = computed(
  () => (store.activeProject?.alignment.anchors.length ?? 0) > 0,
)
const isAlignmentResetDestructive = computed(
  () => !isAudioReplacement.value || hasManualAnchor.value,
)
const alignmentNoticeTitle = computed(() => {
  if (isAlignmentResetRequired.value) {
    if (isAudioReplacement.value && !hasManualAnchor.value) {
      return 'Sync Map is already Provisional'
    }
    return isAudioReplacement.value
      ? 'Alignment will reset to Provisional'
      : 'Alignment will reset: measure grid or Written Tempo Map changed'
  }
  return 'Alignment will be preserved'
})
const alignmentNoticeBody = computed(() => {
  if (isAlignmentResetRequired.value) {
    if (isAudioReplacement.value && !hasManualAnchor.value) {
      return `No manual anchor or Tempo Scale edits are present to discard. Replacing Source Audio keeps the Provisional Sync Map and advances its revision from r${currentRevision.value} to r${nextRevision.value}.`
    }
    return `Replacing will discard the current manual anchor and Tempo Scale edits, reset the Sync Map to Beat 0 at 0:00.00 with Tempo Scale 1, and increment Sync Map revision from r${currentRevision.value} to r${nextRevision.value}.`
  }
  return `Measure grid and Written Tempo Map match, so the current Sync Map anchor and Tempo Scale stay unchanged at revision r${currentRevision.value}.`
})
const resetConfirmTitle = computed(() => {
  if (isAudioReplacement.value) {
    return hasManualAnchor.value
      ? 'Reset Sync Map and replace Source Audio?'
      : 'Replace Source Audio?'
  }
  return 'Reset Sync Map and replace Imported Tab?'
})
const resetConfirmLabel = computed(() =>
  isAlignmentResetDestructive.value ? 'Reset and replace' : 'Replace audio',
)
const resetConfirmDescription = computed(
  () =>
    `${alignmentNoticeBody.value} Choosing Cancel leaves the project and Sync Map unchanged.`,
)
const commitButtonLabel = computed(() => {
  if (isCommitting.value) return 'Replacing…'
  return isAudioReplacement.value ? 'Replace Source Audio' : 'Replace Imported Tab'
})
const footerHint = computed(() => {
  if (isAudioReplacement.value) {
    return 'Replacing Source Audio always resets the Sync Map to Provisional after confirmation.'
  }
  if (!candidateTab.value) {
    return 'Review and confirm the replacement tab before committing.'
  }
  if (!isConfirmed.value) return 'Confirm the tab review to continue.'
  return isAlignmentResetRequired.value
    ? 'Replacement requires confirmation to reset the Sync Map.'
    : 'Replacement preserves the current Sync Map.'
})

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
  void runPreview(false)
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

async function runPreview(isReparse = true): Promise<void> {
  if (isGuitarPro.value) {
    await runGuitarProPreview(isReparse)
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
  if (!gpDraft.value) return
  resetPreview()
  void runGuitarProPreview(true)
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
  isResetConfirmOpen.value = false
  emit('close')
}

function handleDialogOpenChange(isNextOpen: boolean): void {
  if (!isNextOpen) close()
}

function handleResetConfirmOpenChange(isNextOpen: boolean): void {
  isResetConfirmOpen.value = isNextOpen
}

function requestCommit(): void {
  if (!canCommit.value) return
  clearError()
  if (isAlignmentResetRequired.value) {
    isResetConfirmOpen.value = true
    return
  }
  void commit()
}

async function confirmResetAndCommit(): Promise<void> {
  isResetConfirmOpen.value = false
  await commit()
}

async function commit(): Promise<void> {
  if (!canCommit.value || isCommitting.value) return
  clearError()
  try {
    if (isAudioReplacement.value) {
      if (!audioFile.value) return
      await store.replaceSourceAudio(audioFile.value)
      return
    }
    if (!tabFile.value) return
    if (isGuitarPro.value) {
      if (!gpDraft.value || !gpPreview.value) return
      await store.replaceImportedTab({
        tab: tabFile.value,
        activeTrackId: activeTrackId.value || undefined,
        excludedNoteIds: [],
        tabSha256: gpPreview.value.sourceSha256,
        draft: { ...gpDraft.value.draft, encoding: gpDraft.value.encoding },
        report: gpPreview.value.importReport,
        encoding: LEGACY_GP_FORMATS.has(gpDraft.value.draft.sourceFormat)
          ? gpDraft.value.encoding
          : undefined,
      })
    } else {
      if (!preview.value || !tuningId.value) return
      await store.replaceImportedTab({
        tab: tabFile.value,
        tuningId: tuningId.value,
        activeTrackId: activeTrackId.value || undefined,
        excludedNoteIds: excludedNoteIds.value,
        tabSha256: preview.value.sourceSha256,
      })
    }
  } catch (caught) {
    setError(caught)
  }
}
</script>

<template>
  <DialogRoot :open="true" @update:open="handleDialogOpenChange">
    <DialogPortal>
      <DialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
      <DialogContent
        class="rt-dialog-frame rt-dialog-surface rt-replace-dialog w-[min(calc(100vw-2rem),760px)]"
        data-testid="replace-dialog"
      >
        <div class="rt-dialog-header">
          <div class="min-w-0">
            <DialogTitle class="rt-dialog-title">
              {{ dialogTitle }}
            </DialogTitle>
            <DialogDescription class="rt-dialog-description">
              {{ dialogDescription }}
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton
              label="Close replacement dialog"
              variant="ghost"
              size="sm"
              :disabled="isCommitting"
              data-testid="replace-cancel"
              @click="close"
            >
              <Icon :icon="X" :size="16" />
            </IconButton>
          </DialogClose>
        </div>

        <div class="rt-scrollbar rt-dialog-body">
          <div v-if="isAudioReplacement" class="grid gap-3">
            <label
              class="rt-replace-card flex min-w-0 cursor-pointer flex-col gap-2"
            >
              <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                <Icon :icon="FileAudio" :size="16" class="text-accent" />
                New Source Audio
              </span>
              <span class="text-small leading-4 text-text-muted">
                {{ PRACTICE_AUDIO_FORMAT_SUMMARY }}. Normalized to mono 44.1 kHz 16-bit WAV.
              </span>
              <input
                type="file"
                :accept="PRACTICE_AUDIO_ACCEPT"
                class="rt-replace-file-input text-xs text-text-secondary"
                data-testid="replace-audio-input"
                @change="handleAudioChange"
              >
              <span v-if="audioFile" class="truncate text-small text-text-secondary" data-testid="replace-audio-summary">
                {{ audioSizeLabel }}
              </span>
              <span v-else class="text-small text-text-muted">Max {{ PRACTICE_MAX_AUDIO_MB }} MB</span>
            </label>

            <section
              v-if="audioFile && store.activeProject"
              class="rt-replace-card rt-replace-preview min-w-0 text-xs text-text-secondary"
              aria-label="Source Audio replacement review"
              data-testid="replace-audio-review"
            >
              <h3 class="text-sm font-semibold text-text-primary">Replacement review</h3>
              <dl class="mt-2 grid gap-1.5 sm:grid-cols-2">
                <div>
                  <dt class="text-text-muted">Current Source Audio</dt>
                  <dd class="truncate text-text-primary">
                    {{ store.activeProject.sourceAudio.originalFilename }}
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">New Source Audio</dt>
                  <dd class="truncate text-text-primary">{{ audioFile.name }}</dd>
                </div>
              </dl>
              <p class="mt-2 text-small text-text-muted">
                The Imported Tab, active track, title, creation date, and original tab snapshot stay unchanged.
              </p>
            </section>
          </div>

          <template v-else>
            <div class="grid gap-3 sm:grid-cols-2">
              <div v-if="!isGuitarPro" class="min-w-0">
                <label class="rt-field-label block text-text-secondary" for="replace-tuning-select">
                  Tuning
                </label>
                <select
                  id="replace-tuning-select"
                  v-model="tuningId"
                  class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-ui text-text-primary transition-colors focus:border-accent"
                  data-testid="replace-tuning-select"
                  :disabled="isPreviewing"
                  @change="handleTuningChange"
                >
                  <option value="" disabled>Choose a six-string tuning</option>
                  <option v-for="tuning in BUILTIN_TUNINGS" :key="tuning.id" :value="tuning.id">
                    {{ tuning.name }}
                  </option>
                </select>
              </div>

              <label
                class="rt-replace-card flex min-w-0 cursor-pointer flex-col gap-2"
              >
                <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                  <Icon :icon="FileMusic" :size="16" class="text-accent" />
                  New MIDI or Guitar Pro tab
                </span>
                <span class="text-small leading-4 text-text-muted">
                  Standard MIDI (.mid/.midi) or Guitar Pro 3–8 (.gp3/.gp4/.gp5/.gpx/.gp).
                </span>
                <input
                  type="file"
                  :accept="PRACTICE_TAB_ACCEPT"
                  class="rt-replace-file-input text-xs text-text-secondary"
                  data-testid="replace-tab-input"
                  @change="handleTabChange"
                >
                <span v-if="tabFile" class="truncate text-small text-text-secondary">
                  {{ tabFile.name }}
                </span>
              </label>
            </div>

            <div
              v-if="isGuitarPro && isLegacyGp"
              class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
            >
              <label for="replace-encoding-select" class="rt-field-label text-text-secondary">Legacy text encoding</label>
              <select
                id="replace-encoding-select"
                v-model="gpEncoding"
                class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                data-testid="replace-encoding-select"
                :disabled="isPreviewing"
                @change="handleEncodingChange"
              >
                <option v-for="encoding in GP_LEGACY_ENCODINGS" :key="encoding" :value="encoding">
                  {{ encoding }}
                </option>
              </select>
              <span class="text-small text-text-muted">
                Defaults to windows-1252 for GP3–GP5. Changing it re-parses before commit.
              </span>
            </div>

            <div class="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="md"
                :disabled="!canPreview"
                :loading="isPreviewing"
                data-testid="replace-preview-button"
                @click="runPreview(true)"
              >
                <Icon :icon="Upload" :size="16" />
                {{ previewButtonLabel }}
              </Button>
              <span class="text-small text-text-muted">{{ previewHint }}</span>
            </div>

            <section
              v-if="gpPreview"
              class="rt-replace-card rt-replace-preview mt-4 min-w-0"
              aria-labelledby="replace-gp-preview-heading"
              data-testid="replace-gp-preview"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 id="replace-gp-preview-heading" class="text-sm font-semibold text-text-primary">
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
                  class="rt-replace-badge inline-flex items-center gap-1 px-2 py-1 text-small text-text-secondary"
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

              <ErrorBanner
                v-if="gpPreview.repeatFallback"
                class="mt-3"
                tone="warning"
                title="Repeat fallback used"
                message="Repeat structure was invalid or non-progressing; imported one source-order pass without expansion."
                data-testid="replace-repeat-fallback"
              />

              <div class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                <label for="replace-active-track-select" class="rt-field-label text-text-secondary">Active track</label>
                <select
                  id="replace-active-track-select"
                  v-model="activeTrackId"
                  class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                  data-testid="replace-active-track-select"
                  :disabled="isPreviewing"
                  @change="handleActiveTrackChange"
                >
                  <option v-for="track in gpDraft?.draft.tracks ?? []" :key="track.id" :value="track.id">
                    {{ track.name }} ({{ formatNoteCount(track.notes.length) }})
                  </option>
                </select>
                <span class="text-small text-text-muted">
                  Supported six-string guitar tracks: <span class="rt-numeric">{{ gpDraft?.draft.tracks.length ?? 0 }}</span>
                </span>
              </div>

              <div
                v-if="gpPreview.importReport.warnings.length > 0"
                class="rt-replace-report mt-3"
                data-testid="replace-warnings"
              >
                <p class="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                  <Icon :icon="AlertTriangle" :size="16" class="text-text-muted" />
                  Import warnings
                </p>
                <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                  <li
                    v-for="warning in gpPreview.importReport.warnings"
                    :key="warning.code + warning.message"
                  >
                    {{ warning.message }} [{{ warning.code }}] ({{ warning.count }})
                  </li>
                </ul>
              </div>

              <div
                v-if="gpPreview.importReport.losses.length > 0"
                class="rt-replace-report mt-3"
                data-testid="replace-losses"
              >
                <p class="text-xs font-medium text-text-primary">Dropped / approximated features</p>
                <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                  <li v-for="loss in gpPreview.importReport.losses" :key="loss.code">
                    {{ loss.message }} (<span class="rt-numeric">{{ loss.count }}</span>)
                  </li>
                </ul>
              </div>

              <label class="rt-replace-confirm mt-3 text-xs text-text-secondary">
                <input
                  v-model="isConfirmed"
                  type="checkbox"
                  class="mt-0.5"
                  data-testid="replace-confirm-gp-review"
                >
                <span>
                  I confirm this Guitar Pro import report, track, encoding, and loss details for replacement.
                </span>
              </label>
            </section>

            <section
              v-if="preview"
              class="rt-replace-preview mt-4 min-w-0"
              aria-labelledby="replace-preview-heading"
              data-testid="replace-preview"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 id="replace-preview-heading" class="text-sm font-semibold text-text-primary">
                    MIDI mapping preview
                  </h3>
                  <p class="mt-0.5 text-xs text-text-muted">
                    {{ preview.title }} · {{ preview.sourceFormat.toUpperCase() }} ·
                    {{ formatMeasureCount(preview.measures.length) }} ·
                    {{ preview.originalFilename }}
                  </p>
                </div>
                <span
                  class="rt-replace-badge inline-flex items-center gap-1 px-2 py-1 text-small text-text-secondary"
                >
                  <Icon :icon="CheckCircle2" :size="16" class="text-accent" />
                  Derived · unlocked
                </span>
              </div>

              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
                <span v-if="primaryTempo">
                  Tempo:
                  <span class="rt-numeric">{{ formatRationalNumber(primaryTempo.bpm) }} BPM</span>
                </span>
                <span v-if="primaryTimeSignature">
                  Time signature:
                  {{ primaryTimeSignature.numerator }}/{{ primaryTimeSignature.denominator }}
                </span>
                <span>Tuning: {{ preview.tuning?.name ?? '—' }}</span>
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
                <label for="replace-midi-active-track-select" class="rt-field-label text-text-secondary">Active track</label>
                <select
                  id="replace-midi-active-track-select"
                  v-model="activeTrackId"
                  class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                  data-testid="replace-active-track-select"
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
                class="rt-replace-report mt-3"
                data-testid="replace-warnings"
              >
                <p class="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                  <Icon :icon="AlertTriangle" :size="16" class="text-text-muted" />
                  Import warnings
                </p>
                <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                  <li v-for="warning in preview.importReport.warnings" :key="warning.code">
                    {{ warning.message }} (<span class="rt-numeric">{{ warning.count }}</span>)
                  </li>
                </ul>
              </div>

              <div
                v-if="preview.importReport.losses.length > 0"
                class="rt-replace-report mt-3"
                data-testid="replace-losses"
              >
                <p class="text-xs font-medium text-text-primary">Import loss report</p>
                <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                  <li v-for="loss in preview.importReport.losses" :key="loss.code">
                    {{ loss.message }} (<span class="rt-numeric">{{ loss.count }}</span>)
                  </li>
                </ul>
              </div>

              <ErrorBanner
                v-if="hasBlockingUnmapped"
                class="mt-3"
                tone="warning"
                :title="`${unmappedCount} ${unmappedCount === 1 ? 'note is' : 'notes are'} outside this tuning`"
                message="Change the tuning or explicitly exclude the unmapped notes before replacing the Imported Tab."
                data-testid="replace-unmapped-warning"
              />

              <div class="rt-replace-table-wrap mt-3 max-h-64 overflow-y-auto">
                <table class="rt-replace-table w-full border-collapse text-left text-small">
                  <thead class="sticky top-0 text-text-muted">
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
                      class="rt-replace-table__row border-t text-text-secondary"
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
                            :data-testid="`replace-exclude-${note.id}`"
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
                      <td class="px-2 py-1.5" :class="note.unmapped ? 'font-medium text-text-primary' : ''">
                        {{ formatPracticeNotePosition(note) }}
                      </td>
                      <td class="px-2 py-1.5">
                        <span v-if="note.excluded" class="text-text-muted">Excluded</span>
                        <span v-else-if="note.unmapped" class="font-medium text-text-primary">Unmapped</span>
                        <span v-else class="text-accent">Derived · unlocked</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <label class="rt-replace-confirm mt-3 text-xs text-text-secondary">
                <input
                  v-model="isConfirmed"
                  type="checkbox"
                  class="mt-0.5"
                  data-testid="replace-confirm-mapping"
                >
                <span>
                  I confirm this tuning, mapping, exclusions, and active track for replacement.
                </span>
              </label>
            </section>
          </template>

          <ErrorBanner
            v-if="error"
            class="mt-3"
            title="Couldn't replace project file"
            :message="errorMessage"
            data-testid="replace-error"
          />

          <div
            v-if="isAudioReplacement || candidateTab"
            class="rt-replace-card rt-replace-alignment mt-4 text-xs"
            :data-alignment-mode="isAlignmentResetRequired ? 'reset' : 'preserve'"
            data-testid="replace-alignment-notice"
          >
            <p class="font-semibold text-text-primary">{{ alignmentNoticeTitle }}</p>
            <p class="mt-1 text-text-secondary">{{ alignmentNoticeBody }}</p>
          </div>
          <p v-else-if="!isPreviewing" class="mt-4 text-xs text-text-muted">
            Choose a replacement tab, choose a tuning for MIDI, and run preview to review changes before committing.
          </p>
        </div>

        <div class="rt-dialog-footer justify-between">
          <span class="text-xs text-text-muted">{{ footerHint }}</span>
          <div class="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              :disabled="isCommitting"
              data-testid="replace-cancel-button"
              @click="close"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              :disabled="!canCommit"
              :loading="isCommitting"
              data-testid="replace-commit-button"
              @click="requestCommit"
            >
              {{ commitButtonLabel }}
            </Button>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>

  <ConfirmDialog
    :is-open="isResetConfirmOpen"
    :title="resetConfirmTitle"
    :description="resetConfirmDescription"
    :confirm-label="resetConfirmLabel"
    cancel-label="Cancel"
    :is-destructive="isAlignmentResetDestructive"
    test-id="replace-reset-dialog"
    confirm-test-id="replace-reset-confirm"
    cancel-test-id="replace-reset-cancel"
    @update:open="handleResetConfirmOpenChange"
    @confirm="confirmResetAndCommit"
  />
</template>

<style scoped>
.rt-replace-dialog {
  background: var(--rt-surface-overlay);
  border-color: var(--rt-border-default);
}

.rt-replace-card {
  padding: 12px;
  border: 1px solid var(--rt-border-default);
  border-radius: var(--rt-radius-lg);
  background: var(--rt-surface-default);
}

.rt-replace-preview {
  border-color: var(--rt-border-subtle);
}

label.rt-replace-card {
  transition: border-color var(--rt-motion-fast) ease, background var(--rt-motion-fast) ease;
}

label.rt-replace-card:hover {
  border-color: var(--rt-border-strong);
}

label.rt-replace-card:focus-within {
  border-color: var(--rt-accent);
  box-shadow: 0 0 0 1px var(--rt-accent);
}

.rt-replace-dialog :deep(.rt-replace-file-input) {
  padding: 0;
  color: var(--rt-text-secondary);
  font-size: var(--rt-text-small);
}

.rt-replace-dialog :deep(.rt-replace-file-input)::file-selector-button {
  margin-right: 8px;
  padding: 5px 9px;
  border: 1px solid var(--rt-border-default);
  border-radius: var(--rt-radius-sm);
  background: var(--rt-surface-raised);
  color: var(--rt-text-primary);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--rt-motion-fast) ease, background var(--rt-motion-fast) ease;
}

.rt-replace-dialog :deep(.rt-replace-file-input)::file-selector-button:hover {
  border-color: var(--rt-accent);
}

.rt-replace-badge {
  border: 1px solid var(--rt-accent);
  border-radius: var(--rt-radius-sm);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.rt-replace-report {
  padding: 8px;
  border: 1px solid var(--rt-border-subtle);
  border-radius: var(--rt-radius-sm);
  background: var(--rt-surface-raised);
}

.rt-replace-confirm {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
}

.rt-replace-confirm input[type='checkbox'],
.rt-replace-table input[type='checkbox'] {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--rt-accent-fill);
  cursor: pointer;
}

.rt-replace-confirm input[type='checkbox'] {
  margin-top: 2px;
}

.rt-replace-table-wrap {
  border: 1px solid var(--rt-border-default);
  border-radius: var(--rt-radius-sm);
  background: var(--rt-surface-default);
}

.rt-replace-table thead {
  background: var(--rt-surface-raised);
}

.rt-replace-table th {
  padding: 6px 8px;
  border-bottom: 1px solid var(--rt-border-default);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-weight: 600;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  white-space: nowrap;
}

.rt-replace-table__row {
  border-color: var(--rt-border-subtle);
}

.rt-replace-table__row[data-note-unmapped='true'] {
  background: var(--rt-flag-out-subtle);
}
</style>
