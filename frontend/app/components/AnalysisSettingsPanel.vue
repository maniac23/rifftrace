<script setup lang="ts">
import { ChevronRight, Flag, RefreshCw, SlidersHorizontal } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import {
  ANALYSIS_FIELD_LABELS,
  ANALYSIS_FIELD_METADATA,
  ANALYSIS_FIELDS,
  analysisDraftFromSettings,
  formatAnalysisSummary,
  isAnalysisDraftDirty,
  parseAnalysisDraft,
  type AnalysisDraft,
  type AnalysisField,
  type AnalysisFieldErrors,
} from '~/lib/analysis'
import { formatMeasureCountLabel, formatNoteCountLabel } from '~/lib/notes'
import { useStudioStore } from '~/stores/studio'

const REQUEST_FALLBACK = 'Could not update analysis settings.'
const SAVE_ERROR_TITLE = "Couldn't save analysis settings"
const RERUN_ERROR_TITLE = "Couldn't re-run analysis"
const FAILED_ACTION = {
  save: 'save',
  rerun: 'rerun',
} as const
type FailedAction = (typeof FAILED_ACTION)[keyof typeof FAILED_ACTION]

const store = useStudioStore()
const project = computed(() => store.activeProject)
const analysis = computed(() => project.value?.analysis ?? null)
const summary = computed(() =>
  analysis.value
    ? formatAnalysisSummary(analysis.value)
    : 'Set thresholds and re-run analysis.',
)

const isExpanded = ref(true)
const draft = ref<AnalysisDraft>({
  onsetThreshold: '',
  frameThreshold: '',
  minimumNoteLengthMs: '',
  lowConfidenceThreshold: '',
})
const fieldErrors = ref<AnalysisFieldErrors>({})
const isSaving = ref(false)
const isRerunning = ref(false)
const isConfirmOpen = ref(false)
const statusMessage = ref<string | null>(null)
const lastFailedAction = ref<FailedAction>(FAILED_ACTION.save)
const errorTitle = ref(SAVE_ERROR_TITLE)
const { error, errorMessage, clearError, setError } = useActionError(REQUEST_FALLBACK)

const isBusy = computed(() => isSaving.value || isRerunning.value)
const hasDraftChanges = computed(
  () => analysis.value !== null && isAnalysisDraftDirty(draft.value, analysis.value),
)
const collapseLabel = computed(() =>
  isExpanded.value ? 'Collapse Analysis settings' : 'Expand Analysis settings',
)

watch(
  () =>
    [
      project.value?.id ?? null,
      project.value?.analysis.onsetThreshold ?? null,
      project.value?.analysis.frameThreshold ?? null,
      project.value?.analysis.minimumNoteLengthMs ?? null,
      project.value?.analysis.lowConfidenceThreshold ?? null,
    ] as const,
  () => {
    const current = project.value?.analysis
    draft.value = current
      ? analysisDraftFromSettings(current)
      : {
          onsetThreshold: '',
          frameThreshold: '',
          minimumNoteLengthMs: '',
          lowConfidenceThreshold: '',
        }
    fieldErrors.value = {}
    statusMessage.value = null
    isConfirmOpen.value = false
    isSaving.value = false
    isRerunning.value = false
    clearError()
  },
  { immediate: true, flush: 'sync' },
)

function updateField(field: AnalysisField, value: string): void {
  draft.value = { ...draft.value, [field]: value }
  if (fieldErrors.value[field]) {
    fieldErrors.value = { ...fieldErrors.value, [field]: undefined }
  }
  statusMessage.value = null
  clearError()
}

function resetControl(): void {
  if (!analysis.value) return
  draft.value = analysisDraftFromSettings(analysis.value)
  fieldErrors.value = {}
  statusMessage.value = null
  clearError()
}

function validateDraft() {
  const result = parseAnalysisDraft(draft.value)
  fieldErrors.value = result.errors
  return result.values
}

async function saveSettings(): Promise<void> {
  if (isBusy.value) return
  const values = validateDraft()
  if (!values) return
  clearError()
  statusMessage.value = null
  lastFailedAction.value = FAILED_ACTION.save
  errorTitle.value = SAVE_ERROR_TITLE
  isSaving.value = true
  try {
    const updated = await store.updateAnalysisSettings(values)
    draft.value = analysisDraftFromSettings(updated.analysis)
    statusMessage.value = 'Analysis settings saved.'
  } catch (caught) {
    setError(caught)
  } finally {
    isSaving.value = false
  }
}

function openRerunDialog(): void {
  if (isBusy.value) return
  if (!validateDraft()) return
  clearError()
  isConfirmOpen.value = true
}

function handleConfirmOpenChange(isNextOpen: boolean): void {
  if (isRerunning.value && !isNextOpen) return
  isConfirmOpen.value = isNextOpen
}

function cancelRerun(): void {
  if (isRerunning.value) return
  isConfirmOpen.value = false
}

async function confirmRerun(): Promise<void> {
  if (isBusy.value) return
  const values = validateDraft()
  if (!values) {
    isConfirmOpen.value = false
    return
  }
  clearError()
  statusMessage.value = null
  lastFailedAction.value = FAILED_ACTION.rerun
  errorTitle.value = RERUN_ERROR_TITLE
  isRerunning.value = true
  try {
    const updated = await store.rerunAnalysis({ analysis: values })
    draft.value = analysisDraftFromSettings(updated.analysis)
    statusMessage.value = `Analysis re-run complete: ${formatNoteCountLabel(updated.notes.length)} across ${formatMeasureCountLabel(updated.measures.length)}.`
  } catch (caught) {
    setError(caught)
  } finally {
    isRerunning.value = false
    isConfirmOpen.value = false
  }
}

function retryFailedAction(): void {
  if (lastFailedAction.value === FAILED_ACTION.rerun) {
    openRerunDialog()
  } else {
    void saveSettings()
  }
}
</script>

<template>
  <section
    class="rt-panel min-w-0 rounded-[var(--rt-radius-lg)] p-4"
    aria-labelledby="analysis-settings-heading"
    :aria-busy="isBusy ? 'true' : undefined"
    data-testid="analysis-settings-panel"
  >
    <button
      type="button"
      class="flex min-h-6 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[var(--rt-radius-sm)] py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
      :aria-expanded="isExpanded"
      aria-controls="analysis-settings-body"
      :aria-label="collapseLabel"
      data-testid="analysis-settings-toggle"
      @click="isExpanded = !isExpanded"
    >
      <span class="flex shrink-0 items-center gap-2">
        <Icon :icon="SlidersHorizontal" :size="16" />
        <h2 id="analysis-settings-heading" class="text-sm font-semibold text-text-primary">
          Analysis settings
        </h2>
      </span>
      <span
        class="min-w-0 flex-1 break-words text-[11px] leading-snug text-text-muted"
        data-testid="analysis-settings-summary"
      >
        {{ summary }}
      </span>
      <Icon
        :icon="ChevronRight"
        :size="16"
        class="text-text-muted transition-[rotate] duration-[350ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none"
        :class="isExpanded ? 'rotate-90' : 'rotate-0'"
      />
    </button>

    <div
      class="grid transition-[grid-template-rows] duration-[350ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none"
      :class="isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
    >
      <div class="min-h-0 overflow-hidden" :inert="!isExpanded">
        <div
          id="analysis-settings-body"
          class="mt-3 flex flex-col gap-4 transition-[opacity,translate,filter] duration-[350ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] motion-reduce:transition-none"
          :class="
            isExpanded
              ? 'translate-y-0 opacity-100 blur-0'
              : 'translate-y-[6px] opacity-0 blur-[2px]'
          "
        >
          <div
            v-if="project && project.notes.length > 0"
            class="min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
            data-testid="analysis-derived-summary"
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
            v-else-if="project"
            :icon="Flag"
            compact
            title="No notes detected"
            :description="`Analysis found no notes in this audio. The project is saved with ${formatMeasureCountLabel(project.measures.length)} and is ready for editing.`"
          />

          <form class="flex flex-col gap-3" novalidate @submit.prevent="saveSettings">
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <NumberField
                v-for="field in ANALYSIS_FIELDS"
                :id="ANALYSIS_FIELD_METADATA[field].id"
                :key="field"
                :label="ANALYSIS_FIELD_LABELS[field]"
                :model-value="draft[field]"
                :input-mode="ANALYSIS_FIELD_METADATA[field].inputMode"
                :min="ANALYSIS_FIELD_METADATA[field].min"
                :max="ANALYSIS_FIELD_METADATA[field].max"
                :step="ANALYSIS_FIELD_METADATA[field].step"
                :disabled="isBusy"
                :error="fieldErrors[field]"
                :error-test-id="`${ANALYSIS_FIELD_METADATA[field].testId}-error`"
                :data-testid="ANALYSIS_FIELD_METADATA[field].testId"
                @update:model-value="updateField(field, $event)"
              />
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                type="submit"
                :loading="isSaving"
                :disabled="isBusy"
                data-testid="analysis-save"
              >
                {{ isSaving ? 'Saving…' : 'Save settings' }}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                :disabled="isBusy"
                data-testid="analysis-rerun"
                @click="openRerunDialog"
              >
                <Icon :icon="RefreshCw" :size="16" />
                Re-run analysis…
              </Button>
              <Button
                v-if="hasDraftChanges"
                variant="ghost"
                size="sm"
                type="button"
                :disabled="isBusy"
                data-testid="analysis-reset"
                @click="resetControl"
              >
                Reset
              </Button>
            </div>
          </form>

          <div v-if="error" class="min-w-0">
            <ErrorBanner
              :title="errorTitle"
              :message="errorMessage"
              dismissible
              data-testid="analysis-settings-error"
              @dismiss="clearError"
            >
              <Button
                variant="secondary"
                size="sm"
                :disabled="isBusy"
                data-testid="analysis-retry"
                @click="retryFailedAction"
              >
                Retry
              </Button>
            </ErrorBanner>
          </div>

          <p
            v-if="statusMessage"
            class="text-xs font-medium text-text-secondary"
            role="status"
            aria-live="polite"
            data-testid="analysis-status"
          >
            {{ statusMessage }}
          </p>
        </div>
      </div>
    </div>
  </section>

  <AlertDialogRoot :open="isConfirmOpen" @update:open="handleConfirmOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-sunken/80" />
      <AlertDialogContent
        class="fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),440px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        data-testid="analysis-rerun-dialog"
      >
        <AlertDialogTitle class="text-sm font-semibold text-text-primary">
          Re-run analysis?
        </AlertDialogTitle>
        <AlertDialogDescription
          class="mt-1 text-helper text-text-muted"
          data-testid="analysis-rerun-description"
        >
          This replaces all notes and measures with fresh results from the audio, including manual
          edits, note positions, review statuses, and flags. Project settings, tuning, and manual
          tempo are preserved. You can undo this while the editing session stays open.
        </AlertDialogDescription>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="md"
            :disabled="isRerunning"
            data-testid="analysis-rerun-cancel"
            @click="cancelRerun"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            :loading="isRerunning"
            :disabled="isSaving"
            data-testid="analysis-rerun-confirm"
            @click="confirmRerun"
          >
            {{ isRerunning ? 'Re-running analysis…' : 'Re-run analysis' }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
