<script setup lang="ts">
import { AlertTriangle, CheckCircle2, ChevronDown, Eye, FileAudio, FileMusic, ListChecks, RefreshCw, Upload, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch, type ComponentPublicInstance } from 'vue'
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
  clearImportDraft,
  loadImportDraft,
  saveImportDraftFiles,
  saveImportDraftMetadata,
  type ImportDraftFiles,
  type ImportDraftMetadata,
} from '~/lib/import-draft'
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
  PracticeProject,
} from '~/lib/practice-schemas'
import { PROJECT_TITLE_MAX_LENGTH, validateProjectTitle } from '~/lib/project'
import { BUILTIN_TUNINGS } from '~/lib/tunings'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{ isOpen: boolean }>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  created: [project: PracticeProject]
}>()

const LEGACY_GP_FORMATS = new Set(['gp3', 'gp4', 'gp5'])
const GP_PREVIEW_BEAT_PRECISION = 100
const GP_PREVIEW_BEAT_DECIMALS = 2
const GP_PREVIEW_BOUNDARY_EPSILON = 1e-9

const store = usePracticeStore()
useDialogFocusReturn(() => props.isOpen)
const nameInput = ref<HTMLInputElement | null>(null)
const audioInput = ref<HTMLInputElement | null>(null)
const tabInput = ref<HTMLInputElement | null>(null)
const tuningSelect = ref<HTMLSelectElement | null>(null)
const gpPreviewHeading = ref<HTMLHeadingElement | null>(null)
const midiPreviewHeading = ref<HTMLHeadingElement | null>(null)
const discardDraftButton = ref<ComponentPublicInstance | null>(null)
const keepDraftButton = ref<ComponentPublicInstance | null>(null)
const previewButton = ref<ComponentPublicInstance | null>(null)
const name = ref('')
const isNameValidationActive = ref(false)
const isDraftHydrated = ref(false)
const isDiscardConfirming = ref(false)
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

interface GpPreviewNoteRow {
  id: string
  beatLabel: string
  string: number
  fret: number
}

interface GpMeasurePreview {
  index: number
  number: number
  notes: GpPreviewNoteRow[]
}

function rationalValue(value: { numerator: number; denominator: number }): number {
  return value.numerator / value.denominator
}

function formatPreviewBeat(offset: number): string {
  const beat = Math.round((offset + 1) * GP_PREVIEW_BEAT_PRECISION) / GP_PREVIEW_BEAT_PRECISION
  return Number.isInteger(beat) ? String(beat) : beat.toFixed(GP_PREVIEW_BEAT_DECIMALS).replace(/0+$/, '').replace(/\.$/, '')
}

const gpActiveTrack = computed(() => {
  const draft = gpDraft.value?.draft
  if (!draft) return null
  const targetId = gpPreview.value?.activeTrackId || activeTrackId.value
  return draft.tracks.find((track) => track.id === targetId) ?? draft.tracks[0] ?? null
})

const gpMeasurePreviews = computed<GpMeasurePreview[]>(() => {
  const draft = gpDraft.value?.draft
  const track = gpActiveTrack.value
  if (!draft || !track) return []
  return draft.measures.map((measure, index) => {
    const start = rationalValue(measure.startBeat)
    const end = start + rationalValue(measure.durationBeats)
    const notes = track.notes
      .filter((note) => {
        const noteStart = rationalValue(note.startBeat)
        return noteStart >= start - GP_PREVIEW_BOUNDARY_EPSILON
          && noteStart < end - GP_PREVIEW_BOUNDARY_EPSILON
      })
      .sort((left, right) =>
        rationalValue(left.startBeat) - rationalValue(right.startBeat)
        || left.position.string - right.position.string
        || left.position.fret - right.position.fret,
      )
      .map((note) => ({
        id: note.id,
        beatLabel: formatPreviewBeat(Math.max(0, rationalValue(note.startBeat) - start)),
        string: note.position.string,
        fret: note.position.fret,
      }))
    return { index, number: index + 1, notes }
  })
})
const isLegacyGp = computed(() => {
  const filename = tabFile.value?.name.toLowerCase() ?? ''
  return ['.gp3', '.gp4', '.gp5'].some((extension) => filename.endsWith(extension))
})
const hasBlockingUnmapped = computed(() => unmappedCount.value > 0)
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
const shouldShowNameValidation = computed(
  () => isNameValidationActive.value && !nameValidation.value.ok,
)
const nextStep = computed(() => {
  const reviewLabel = isGuitarPro.value ? 'Review tab' : 'Preview notes'
  const reviewAgainLabel = isGuitarPro.value ? 'Review again' : 'Preview again'
  if (!audioFile.value) {
    return { key: 'audio', actionLabel: 'Add riff audio', message: 'Choose a riff audio file to get started.' }
  }
  if (!tabFile.value) {
    return { key: 'tab', actionLabel: 'Add tab', message: 'Choose a MIDI or Guitar Pro tab.' }
  }
  if (!isGuitarPro.value && !tuningId.value) {
    return { key: 'tuning', actionLabel: 'Choose tuning', message: 'Choose a tuning for this MIDI tab.' }
  }
  if (isGuitarPro.value ? !gpPreview.value : !preview.value) {
    return {
      key: 'preview',
      actionLabel: reviewLabel,
      message: isGuitarPro.value
        ? 'Review the tab to check notes and string and fret positions.'
        : 'Preview the notes to check string and fret positions.',
    }
  }
  if (isNameValidationActive.value && !nameValidation.value.ok) {
    return {
      key: 'name',
      actionLabel: reviewAgainLabel,
      message: nameValidation.value.ok ? '' : nameValidation.value.message,
    }
  }
  if (!isGuitarPro.value && hasBlockingUnmapped.value) {
    return {
      key: 'exclude',
      actionLabel: reviewAgainLabel,
      message: 'Leave out the notes outside this tuning, or choose another tuning.',
    }
  }
  if (!isConfirmed.value) {
    return {
      key: 'confirm',
      actionLabel: reviewAgainLabel,
      message: 'Tick the review confirmation to create the practice project.',
    }
  }
  return {
    key: 'ready',
    actionLabel: reviewAgainLabel,
    message: 'Ready to save — create the practice project to add it to your Library.',
  }
})
const previewButtonLabel = computed(() => nextStep.value.actionLabel)
const hasPreviewResult = computed(() => (isGuitarPro.value ? gpPreview.value !== null : preview.value !== null))
const nextStepIcon = computed(() => {
  const key = nextStep.value.key
  if (key === 'audio' || key === 'tab') return Upload
  if (key === 'tuning') return ChevronDown
  if (hasPreviewResult.value) return RefreshCw
  return isGuitarPro.value ? ListChecks : Eye
})
const nextStepMessage = computed(() => (isPreviewing.value ? 'Checking the tab…' : nextStep.value.message))
const isFooterError = computed(() => nextStep.value.key === 'name')
const isDraftDirty = computed(() =>
  Boolean(
    name.value.trim() ||
      audioFile.value ||
      tabFile.value ||
      tuningId.value ||
      activeTrackId.value ||
      excludedNoteIds.value.length > 0 ||
      preview.value ||
      gpDraft.value ||
      gpPreview.value ||
      isConfirmed.value ||
      isNameValidationActive.value,
  ),
)

function setAppShellInert(isOpen: boolean): void {
  if (typeof document === 'undefined') return
  const shell = document.querySelector('[data-testid="app-shell"]')
  if (!(shell instanceof HTMLElement)) return
  if (isOpen) {
    shell.setAttribute('inert', '')
    shell.setAttribute('aria-hidden', 'true')
    return
  }
  shell.removeAttribute('inert')
  shell.removeAttribute('aria-hidden')
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault()
  void nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
}

function openAudioPicker(): void {
  audioInput.value?.click()
}

function openTabPicker(): void {
  tabInput.value?.click()
}

function handleNextStepAction(): void {
  if (isPreviewing.value) return
  if (nextStep.value.key === 'audio') {
    openAudioPicker()
    return
  }
  if (nextStep.value.key === 'tab') {
    openTabPicker()
    return
  }
  if (nextStep.value.key === 'tuning') {
    tuningSelect.value?.focus()
    return
  }
  void runPreview()
}

function clearNativeFileInputs(): void {
  if (audioInput.value) audioInput.value.value = ''
  if (tabInput.value) tabInput.value.value = ''
}

function focusControl(control: ComponentPublicInstance | null): void {
  const element = control?.$el
  if (element instanceof HTMLElement) element.focus()
}

function buildDraftMetadata(): ImportDraftMetadata {
  return {
    name: name.value,
    tuningId: tuningId.value,
    activeTrackId: activeTrackId.value,
    excludedNoteIds: [...excludedNoteIds.value],
    preview: preview.value,
    gpDraft: gpDraft.value,
    gpPreview: gpPreview.value,
    gpEncoding: gpEncoding.value,
    isConfirmed: isConfirmed.value,
    isNameValidationActive: isNameValidationActive.value,
  }
}

function persistDraftMetadata(): void {
  if (!isDraftHydrated.value) return
  if (!isDraftDirty.value) {
    void clearImportDraft()
    return
  }
  void saveImportDraftMetadata(buildDraftMetadata())
}

function persistDraftFiles(): void {
  if (!isDraftHydrated.value) return
  if (!isDraftDirty.value) {
    void clearImportDraft()
    return
  }
  const files: ImportDraftFiles = {
    audioFile: toRaw(audioFile.value),
    tabFile: toRaw(tabFile.value),
  }
  void saveImportDraftFiles(files)
}

async function restorePersistedDraft(): Promise<void> {
  try {
    const stored = await loadImportDraft()
    if (stored && !isDraftDirty.value) {
      name.value = stored.metadata.name
      isNameValidationActive.value = stored.metadata.isNameValidationActive
      audioFile.value = stored.files.audioFile
      tabFile.value = stored.files.tabFile
      tuningId.value = stored.metadata.tuningId
      activeTrackId.value = stored.metadata.activeTrackId
      excludedNoteIds.value = stored.metadata.excludedNoteIds
      preview.value = stored.metadata.preview
      gpDraft.value = stored.metadata.gpDraft
      gpPreview.value = stored.metadata.gpPreview
      gpEncoding.value = stored.metadata.gpEncoding
      isConfirmed.value = stored.metadata.isConfirmed
    }
  } catch {
    // The draft still stays available for the current session if local storage is unavailable.
  } finally {
    isDraftHydrated.value = true
  }
}

function requestDiscardDraft(): void {
  if (isCommitting.value) return
  isDiscardConfirming.value = true
  void nextTick(() => focusControl(keepDraftButton.value))
}

function cancelDiscardDraft(): void {
  isDiscardConfirming.value = false
  void nextTick(() => focusControl(discardDraftButton.value))
}

function resetFlow(): void {
  clearNativeFileInputs()
  isDiscardConfirming.value = false
  isNameValidationActive.value = false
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
  void clearImportDraft()
}

watch(
  () => props.isOpen,
  (isOpen) => {
    setAppShellInert(isOpen)
    if (!isOpen) isDiscardConfirming.value = false
  },
  { immediate: true },
)

watch(
  [
    name,
    isNameValidationActive,
    tuningId,
    activeTrackId,
    excludedNoteIds,
    preview,
    gpDraft,
    gpPreview,
    gpEncoding,
    isConfirmed,
  ],
  persistDraftMetadata,
)

watch([audioFile, tabFile], persistDraftFiles)

onMounted(() => {
  void restorePersistedDraft()
})

onBeforeUnmount(() => setAppShellInert(false))

function setValidationError(message: string): void {
  setError(new ApiRequestError(HTTP_STATUS.BAD_REQUEST, ERROR_CODES.VALIDATION_ERROR, message))
}

function focusNextStepIfFileControlLost(controlTestId: string): void {
  if (typeof document === 'undefined') return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.dataset.testid === controlTestId) {
    void nextTick(() => focusControl(previewButton.value))
  }
}

function handleAudioChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  clearError()
  if (!file) {
    audioFile.value = null
    focusNextStepIfFileControlLost('import-change-audio')
    return
  }
  const validationError = validatePracticeAudioUpload(file)
  if (validationError) {
    audioFile.value = null
    input.value = ''
    setError(validationError)
    focusNextStepIfFileControlLost('import-change-audio')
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
    focusNextStepIfFileControlLost('import-change-tab')
    return
  }
  if (isGuitarProFilename(file.name)) {
    const gpError = validateGuitarProFile(file)
    if (gpError) {
      tabFile.value = null
      input.value = ''
      setError(gpError)
      focusNextStepIfFileControlLost('import-change-tab')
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
      focusNextStepIfFileControlLost('import-change-tab')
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

function focusPreviewResult(heading: () => HTMLHeadingElement | null): void {
  void nextTick(() => {
    const element = heading()
    if (!element) return
    element.focus({ preventScroll: true })
    const section = element.closest('section')
    ;(section ?? element).scrollIntoView({ block: 'start', inline: 'nearest' })
  })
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
  isNameValidationActive.value = true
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
    focusPreviewResult(() => midiPreviewHeading.value)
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
    focusPreviewResult(() => gpPreviewHeading.value)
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
  isDiscardConfirming.value = false
  emit('update:open', false)
}

function discardDraft(): void {
  if (isCommitting.value) return
  resetFlow()
  void nextTick(() => nameInput.value?.focus())
}

async function commit(): Promise<void> {
  isNameValidationActive.value = true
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
    let createdProject: PracticeProject
    if (isGuitarPro.value) {
      if (!gpDraft.value || !gpPreview.value) return
      createdProject = await store.createProject({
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
      createdProject = await store.createProject({
        ...common,
        tuningId: tuningId.value,
        excludedNoteIds: excludedNoteIds.value,
        tabSha256: preview.value.sourceSha256,
      })
    }
    resetFlow()
    emit('created', createdProject)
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
        aria-modal="true"
        @open-auto-focus="handleOpenAutoFocus"
      >
        <div class="rt-dialog-header">
          <div class="min-w-0">
            <DialogTitle class="rt-dialog-title">
              New practice project
            </DialogTitle>
            <DialogDescription class="rt-dialog-description">
              Add a riff and a tab, check the preview, and save the practice project on this computer.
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

        <div
          v-if="isDraftDirty"
          class="rt-import-draft"
          data-testid="import-draft-status"
        >
          <template v-if="!isDiscardConfirming">
            <p class="text-small text-text-secondary" role="status">
              Draft saved on this computer
            </p>
            <Button
              ref="discardDraftButton"
              variant="secondary"
              size="sm"
              :disabled="isCommitting"
              data-testid="import-discard-draft"
              @click="requestDiscardDraft"
            >
              Discard draft
            </Button>
          </template>
          <template v-else>
            <p class="text-small text-text-primary" role="status">
              Discard this draft?
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                ref="keepDraftButton"
                variant="secondary"
                size="sm"
                :disabled="isCommitting"
                data-testid="import-keep-draft"
                @click="cancelDiscardDraft"
              >
                Keep draft
              </Button>
              <Button
                variant="danger"
                size="sm"
                :disabled="isCommitting"
                data-testid="import-confirm-discard-draft"
                @click="discardDraft"
              >
                Discard draft
              </Button>
            </div>
          </template>
        </div>

        <div class="rt-scrollbar rt-dialog-body">
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="min-w-0">
              <label class="rt-field-label block text-text-secondary" for="import-name-input">
                Practice project name
              </label>
              <input
                id="import-name-input"
                ref="nameInput"
                v-model="name"
                type="text"
                :maxlength="PROJECT_TITLE_MAX_LENGTH"
                class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-ui text-text-primary transition-colors placeholder:text-text-muted focus:border-accent"
                placeholder="My riff"
                :aria-invalid="shouldShowNameValidation ? 'true' : undefined"
                :aria-describedby="shouldShowNameValidation ? 'import-name-validation' : undefined"
                data-testid="import-name-input"
                @input="isNameValidationActive = true"
              >
              <p
                v-if="shouldShowNameValidation"
                id="import-name-validation"
                class="mt-1 text-small text-danger-text"
                role="alert"
              >
                {{ nameValidation.ok ? '' : nameValidation.message }}
              </p>
            </div>
            <div v-if="tabFile && !isGuitarPro" class="min-w-0">
              <label class="rt-field-label block text-text-secondary" for="import-tuning-select">
                Tuning
              </label>
              <select
                id="import-tuning-select"
                ref="tuningSelect"
                v-model="tuningId"
                class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-ui text-text-primary transition-colors focus:border-accent"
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
            <div
              class="flex min-w-0 flex-col gap-2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3 transition-colors focus-within:border-accent focus-within:shadow-[0_0_0_1px_var(--rt-focus)]"
            >
              <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                <Icon :icon="FileAudio" :size="16" class="text-accent" />
                Riff audio
              </span>
              <span class="text-helper leading-5 text-text-muted">
                {{ PRACTICE_AUDIO_FORMAT_SUMMARY }}. Converted to mono 44.1 kHz WAV for playback.
              </span>
              <input
                id="import-audio-input"
                ref="audioInput"
                type="file"
                :accept="PRACTICE_AUDIO_ACCEPT"
                class="hidden"
                tabindex="-1"
                aria-hidden="true"
                data-testid="import-audio-input"
                @change="handleAudioChange"
              >
              <div v-if="audioFile" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  class="min-w-0 truncate text-small text-text-secondary"
                  :title="audioSizeLabel"
                >
                  {{ audioSizeLabel }}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="import-change-audio"
                  @click="openAudioPicker"
                >
                  Change audio
                </Button>
              </div>
              <span v-else class="text-small text-text-muted">No file chosen</span>
            </div>

            <div
              class="flex min-w-0 flex-col gap-2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-sunken p-3 transition-colors focus-within:border-accent focus-within:shadow-[0_0_0_1px_var(--rt-focus)]"
            >
              <span class="flex items-center gap-2 text-xs font-medium text-text-primary">
                <Icon :icon="FileMusic" :size="16" class="text-accent" />
                MIDI or Guitar Pro tab
              </span>
              <span class="text-helper leading-5 text-text-muted">
                Standard MIDI (.mid, .midi) or Guitar Pro 3–8 (.gp3, .gp4, .gp5, .gpx, .gp).
                Read in your browser.
              </span>
              <input
                id="import-tab-input"
                ref="tabInput"
                type="file"
                :accept="PRACTICE_TAB_ACCEPT"
                class="hidden"
                tabindex="-1"
                aria-hidden="true"
                data-testid="import-tab-input"
                @change="handleTabChange"
              >
              <div v-if="tabFile" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  class="min-w-0 truncate text-small text-text-secondary"
                  :title="tabFile.name"
                >
                  {{ tabFile.name }}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="import-change-tab"
                  @click="openTabPicker"
                >
                  Change tab
                </Button>
              </div>
              <span v-else class="text-small text-text-muted">No file chosen</span>
            </div>
          </div>

          <div
            v-if="isGuitarPro && isLegacyGp"
            class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
          >
            <label for="import-encoding-select" class="rt-field-label text-text-secondary">Text encoding</label>
            <select
              id="import-encoding-select"
              v-model="gpEncoding"
              class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
              data-testid="import-encoding-select"
              @change="handleEncodingChange"
            >
              <option v-for="encoding in GP_LEGACY_ENCODINGS" :key="encoding" :value="encoding">
                {{ encoding }}
              </option>
            </select>
            <span class="text-small text-text-muted">
              Older Guitar Pro 3–5 files default to windows-1252. Change this if a title or track name looks wrong.
            </span>
          </div>

          <div class="mt-4 flex flex-wrap items-center gap-2">
            <Button
              ref="previewButton"
              :variant="hasPreviewResult ? 'secondary' : 'primary'"
              size="md"
              :aria-busy="isPreviewing ? 'true' : undefined"
              data-testid="import-preview-button"
              @click="handleNextStepAction"
            >
              <Icon :icon="nextStepIcon" :size="16" />
              {{ previewButtonLabel }}
            </Button>
          </div>

          <ErrorBanner
            v-if="error"
            class="mt-3"
            title="Couldn't import practice project"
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
                <h3
                  id="import-gp-preview-heading"
                  ref="gpPreviewHeading"
                  tabindex="-1"
                  data-testid="import-gp-preview-heading"
                  class="text-sm font-semibold text-text-primary"
                >
                  Review this Guitar Pro tab
                </h3>
                <p class="mt-0.5 text-xs text-text-muted">
                  {{ gpPreview.title }} · {{ gpPreview.sourceFormat.toUpperCase() }}
                </p>
              </div>
              <span
                class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle px-2 py-1 text-small text-text-secondary"
              >
                <Icon :icon="CheckCircle2" :size="16" class="text-accent" />
                Preview ready
              </span>
            </div>

            <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
              <span v-if="gpPrimaryTempo">
                Tempo:
                <span class="rt-numeric">{{ formatRationalNumber(gpPrimaryTempo.bpm) }} BPM</span>
              </span>
              <span v-if="gpPrimaryTimeSignature">
                Time signature:
                <span class="rt-numeric">{{ gpPrimaryTimeSignature.numerator }}/{{ gpPrimaryTimeSignature.denominator }}</span>
              </span>
              <span>Tuning: {{ gpPreview.tuning.name }}</span>
              <span>
                Measures: <span class="rt-numeric">{{ gpPreview.sourceMeasureCount }}</span> source →
                <span class="rt-numeric">{{ gpPreview.measures.length }}</span> expanded
                (<span class="rt-numeric">{{ gpPreview.repeatExpansionCount }}</span> repeat expansion)
              </span>
              <span>Notes: <span class="rt-numeric">{{ formatNoteCount(gpPreview.noteCount) }}</span></span>
            </div>

            <div
              v-if="gpPreview.repeatFallback"
              class="mt-3 rounded-[var(--rt-radius-lg)] border border-danger bg-danger-surface p-2 text-xs text-danger-text"
              role="alert"
              data-testid="import-repeat-fallback"
            >
              Repeats could not be read, so the tab was brought in once in order.
            </div>

            <div class="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <label for="import-active-track-select" class="rt-field-label text-text-secondary">Track shown</label>
              <select
                id="import-active-track-select"
                v-model="activeTrackId"
                class="h-8 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2 text-xs text-text-primary transition-colors focus:border-accent"
                data-testid="import-active-track-select"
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
              <span class="text-small text-text-muted">
                Supported six-string guitar tracks: <span class="rt-numeric">{{ gpDraft?.draft.tracks.length ?? 0 }}</span>
              </span>
            </div>

            <div
              class="mt-3 min-w-0 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default p-2.5"
              data-testid="import-gp-notes-preview"
            >
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <p class="text-xs font-medium text-text-primary">
                  Notes and fret positions
                </p>
                <span v-if="gpActiveTrack" class="text-small text-text-muted">
                  {{ gpActiveTrack.name }}
                </span>
              </div>
              <div class="rt-gp-notes-scroll rt-scrollbar mt-2 space-y-1.5 pr-1">
                <section
                  v-for="measure in gpMeasurePreviews"
                  :key="measure.index"
                  class="rounded-[var(--rt-radius-xs)] border border-border-subtle bg-surface-raised px-2.5 py-2"
                  :data-testid="`import-gp-measure-${measure.number}`"
                >
                  <h4 class="text-small font-semibold text-text-primary">
                    Measure {{ measure.number }}
                  </h4>
                  <ul v-if="measure.notes.length > 0" class="mt-1 flex flex-wrap gap-1.5">
                    <li
                      v-for="note in measure.notes"
                      :key="note.id"
                      class="inline-flex items-center gap-1 rounded-[var(--rt-radius-xs)] border border-border-subtle bg-surface-default px-1.5 py-0.5 font-mono text-small text-text-secondary"
                    >
                      <span>Beat {{ note.beatLabel }}</span>
                      <span aria-hidden="true">·</span>
                      <span>String {{ note.string }}</span>
                      <span aria-hidden="true">·</span>
                      <span>Fret {{ note.fret }}</span>
                    </li>
                  </ul>
                  <p v-else class="mt-1 text-small text-text-muted">
                    No notes on this track in this measure.
                  </p>
                </section>
              </div>
            </div>

            <div
              v-if="gpPreview.importReport.warnings.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-warnings"
            >
              <p class="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                <Icon :icon="AlertTriangle" :size="16" class="text-danger-text" />
                Before you review
              </p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                <li v-for="warning in gpPreview.importReport.warnings" :key="warning.code + warning.message">
                  {{ warning.message }}
                  <span v-if="warning.count > 1">({{ warning.count }})</span>
                </li>
              </ul>
            </div>

            <div
              v-if="gpPreview.importReport.losses.length > 0"
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2"
              data-testid="import-losses"
            >
              <p class="text-xs font-medium text-text-primary">What changed when reading this tab</p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
                <li v-for="loss in gpPreview.importReport.losses" :key="loss.code">
                  {{ loss.message }} (<span class="rt-numeric">{{ loss.count }}</span>)
                </li>
              </ul>
            </div>

            <details
              class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle p-2 text-small text-text-secondary"
              data-testid="import-gp-technical"
            >
              <summary class="rt-gp-technical__summary cursor-pointer font-medium text-text-primary">Technical details</summary>
              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                <span>Original file: {{ gpPreview.originalFilename }}</span>
                <span>Format: {{ gpPreview.sourceFormat.toUpperCase() }}</span>
                <span>Encoding used: {{ gpPreview.encoding }}</span>
                <span>Parser: {{ gpPreview.parser }} {{ gpPreview.parserVersion }}</span>
                <span>
                  Source measures: <span class="rt-numeric">{{ gpPreview.sourceMeasureCount }}</span>
                </span>
                <span>
                  Expanded measures: <span class="rt-numeric">{{ gpPreview.measures.length }}</span>
                </span>
                <span>
                  Repeat expansion: <span class="rt-numeric">{{ gpPreview.repeatExpansionCount }}</span>
                </span>
              </div>
            </details>

            <label class="rt-confirm-row mt-3 flex items-start gap-2 text-xs text-text-secondary">
              <input
                v-model="isConfirmed"
                type="checkbox"
                class="mt-0.5"
                data-testid="import-confirm-gp-review"
              >
              <span>
                I've checked the notes and fret positions in the preview above. This is what the
                practice project will use. I can change the notes later, and the original file
                stays on this computer.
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
                <h3
                  id="import-preview-heading"
                  ref="midiPreviewHeading"
                  tabindex="-1"
                  data-testid="import-preview-heading"
                  class="text-sm font-semibold text-text-primary"
                >
                  MIDI mapping preview
                </h3>
                <p class="mt-0.5 text-xs text-text-muted">
                  {{ preview.title }} · {{ preview.sourceFormat.toUpperCase() }} ·
                  {{ formatMeasureCount(preview.measures.length) }} ·
                  {{ preview.originalFilename }}
                </p>
              </div>
              <span
                class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle px-2 py-1 text-small text-text-secondary"
              >
                <Icon :icon="CheckCircle2" :size="16" class="text-accent" />
                Preview ready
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
              <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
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
              <p class="text-xs font-medium text-text-primary">What changed when reading this tab</p>
              <ul class="mt-1 list-disc space-y-1 pl-5 text-small text-text-secondary">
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
              tuning or leave out the notes outside this tuning before creating the practice
              project.
            </div>

            <div class="rt-mapping-scroll mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle">
              <table class="rt-mapping-table w-full border-collapse text-left text-small">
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
                    <td class="rt-mapping-table__cell rt-mapping-table__exclude p-0">
                      <label class="rt-mapping-exclude-check flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
                        <span class="rt-mapping-exclude-label">Exclude</span>
                        <input
                          type="checkbox"
                          class="h-4 w-4 cursor-pointer"
                          :checked="note.excluded"
                          :aria-label="`Exclude note ${midiToNoteName(note.pitch)}`"
                          :data-testid="`import-exclude-${note.id}`"
                          @change="toggleExcluded(note.id)"
                        >
                      </label>
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__pitch px-2 py-1.5 font-medium text-text-primary"
                      data-label="Note"
                    >
                      {{ midiToNoteName(note.pitch) }} ({{ note.pitch }})
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__start rt-numeric px-2 py-1.5"
                      data-label="Start beat"
                    >
                      {{ formatRational(note.startBeat) }}
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__duration rt-numeric px-2 py-1.5"
                      data-label="Duration"
                    >
                      {{ formatRational(note.durationBeats) }}
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__velocity rt-numeric px-2 py-1.5"
                      data-label="Velocity"
                    >
                      {{ note.velocity }}
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__position px-2 py-1.5"
                      :class="note.unmapped ? 'text-danger-text' : ''"
                      data-label="Position"
                    >
                      {{ formatPracticeNotePosition(note) }}
                    </td>
                    <td
                      class="rt-mapping-table__cell rt-mapping-table__status px-2 py-1.5"
                      data-label="Status"
                    >
                      <span
                        v-if="note.excluded"
                        class="rt-mapping-table__status-value text-text-muted"
                      >Excluded</span>
                      <span
                        v-else-if="note.unmapped"
                        class="rt-mapping-table__status-value text-danger-text"
                      >Outside tuning</span>
                      <span
                        v-else
                        class="rt-mapping-table__status-value text-accent"
                      >Mapped</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <label class="rt-confirm-row mt-3 flex items-start gap-2 text-xs text-text-secondary">
              <input
                v-model="isConfirmed"
                type="checkbox"
                class="mt-0.5"
                data-testid="import-confirm-mapping"
              >
              <span>
                I've checked the notes and string and fret positions in this preview. I can
                change them later.
              </span>
            </label>
          </section>

        </div>

        <div class="rt-dialog-footer justify-between">
          <span
            class="text-small"
            :class="isFooterError ? 'text-danger-text' : 'text-text-muted'"
            role="status"
            aria-live="polite"
            data-testid="import-footer-hint"
          >
            {{ nextStepMessage }}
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
              :variant="canCommit ? 'primary' : 'secondary'"
              size="md"
              :disabled="!canCommit"
              :loading="isCommitting"
              data-testid="import-commit-button"
              @click="commit"
            >
              {{ isCommitting ? 'Creating…' : 'Create practice project' }}
            </Button>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
