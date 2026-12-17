<script setup lang="ts">
import { SlidersHorizontal } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import { previewQuantize, type QuantizationGrid } from '~/lib/quantization'
import { useStudioStore } from '~/stores/studio'

const REQUEST_FALLBACK = 'Could not update quantization settings.'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const quantization = computed(
  () => project.value?.quantization ?? { enabled: true, grid: '1/16' as const },
)
const quantizationStatus = computed(
  () => `${quantization.value.enabled ? 'On' : 'Off'} · ${quantization.value.grid}`,
)
const preview = computed(() =>
  previewQuantize(project.value?.notes ?? [], quantization.value.grid),
)
const confirmDescription = computed(() => {
  const counts = preview.value
  if (counts.affectedNotes === 0) {
    return `No starts or durations are off the ${quantization.value.grid} grid. Confirming records this grid preference and leaves every note where it is.`
  }
  const notes = `${counts.affectedNotes} ${counts.affectedNotes === 1 ? 'note' : 'notes'}`
  const starts = `${counts.movedStarts} ${counts.movedStarts === 1 ? 'start' : 'starts'}`
  const durations = `${counts.movedDurations} ${counts.movedDurations === 1 ? 'duration' : 'durations'}`
  return `${notes} will snap to the ${quantization.value.grid} grid: ${starts} and ${durations} move. Pitches stay the same, and any automatic string and fret choices are made again.`
})

const isMenuOpen = ref(false)
const isConfirmOpen = ref(false)
const isSaving = ref(false)
const statusMessage = ref<string | null>(null)
const errorTitle = ref("Couldn't update quantization")
const { error, errorMessage, clearError, setError } = useActionError(REQUEST_FALLBACK)

watch(
  () => project.value?.id,
  () => {
    isMenuOpen.value = false
    isConfirmOpen.value = false
    isSaving.value = false
    statusMessage.value = null
    clearError()
  },
)

function handleMenuOpenChange(nextOpen: boolean): void {
  if (isSaving.value && !nextOpen) return
  isMenuOpen.value = nextOpen
  if (nextOpen) clearError()
}

function handleConfirmOpenChange(nextOpen: boolean): void {
  if (isSaving.value && !nextOpen) return
  if (!nextOpen) {
    isConfirmOpen.value = false
    isMenuOpen.value = true
  }
}

async function updateSettings(next: { enabled: boolean; grid: QuantizationGrid }): Promise<void> {
  if (isSaving.value) return
  clearError()
  errorTitle.value = "Couldn't update quantization"
  isSaving.value = true
  try {
    await store.changeQuantization(next)
    statusMessage.value = null
  } catch (caught) {
    setError(caught)
  } finally {
    isSaving.value = false
  }
}

function handleEnableToggle(enabled: boolean): void {
  if (enabled === quantization.value.enabled) return
  void updateSettings({ enabled, grid: quantization.value.grid })
}

function handleGridChange(grid: QuantizationGrid): void {
  if (grid === quantization.value.grid) return
  void updateSettings({ enabled: quantization.value.enabled, grid })
}

function requestQuantize(): void {
  if (isSaving.value) return
  clearError()
  isMenuOpen.value = false
  isConfirmOpen.value = true
}

function cancelConfirm(): void {
  if (isSaving.value) return
  isConfirmOpen.value = false
  isMenuOpen.value = true
}

async function confirmQuantize(): Promise<void> {
  if (isSaving.value) return
  const grid = quantization.value.grid
  const counts = preview.value
  clearError()
  errorTitle.value = "Couldn't quantize notes"
  isSaving.value = true
  try {
    await store.quantizeProject({ enabled: true, grid })
    statusMessage.value =
      counts.affectedNotes === 0
        ? `Quantized to ${grid} grid · Every note was already on the grid. The grid preference is saved.`
        : `Quantized to ${grid} grid · ${counts.movedStarts} ${counts.movedStarts === 1 ? 'start' : 'starts'} and ${counts.movedDurations} ${counts.movedDurations === 1 ? 'duration' : 'durations'} snapped across ${counts.affectedNotes} ${counts.affectedNotes === 1 ? 'note' : 'notes'}.`
    isConfirmOpen.value = false
    isMenuOpen.value = true
  } catch (caught) {
    setError(caught)
    isConfirmOpen.value = false
    isMenuOpen.value = true
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <PopoverRoot :open="isMenuOpen" @update:open="handleMenuOpenChange">
    <PopoverTrigger as-child>
      <button
        type="button"
        class="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-xs text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-overlay focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="isSaving"
        data-testid="quantization-menu-trigger"
        @keydown.stop
        @keyup.stop
      >
        <Icon :icon="SlidersHorizontal" :size="16" aria-hidden="true" />
        <span class="hidden sm:inline">Quantization</span>
        <span
          class="rt-numeric rounded-[var(--rt-radius-sm)] border px-1 py-0.5 text-[10px] font-medium"
          :class="
            quantization.enabled
              ? 'border-accent/50 bg-surface-sunken text-accent'
              : 'border-border-subtle bg-surface-sunken text-text-muted'
          "
        >
          {{ quantizationStatus }}
        </span>
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="end"
        :side-offset="6"
        aria-label="Quantization settings"
        class="z-50 w-[min(calc(100vw-1rem),20rem)] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-panel)] outline-none"
        data-testid="quantization-menu"
        @keydown.stop
        @keyup.stop
      >
        <QuantizationControl
          :is-saving="isSaving"
          :status-message="statusMessage"
          @update-enabled="handleEnableToggle"
          @update-grid="handleGridChange"
          @quantize="requestQuantize"
        />
        <div v-if="error" class="mt-3">
          <ErrorBanner
            :title="errorTitle"
            :message="errorMessage"
            dismissible
            data-testid="quantization-error"
            @dismiss="clearError"
          />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>

  <AlertDialogRoot :open="isConfirmOpen" @update:open="handleConfirmOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-sunken/80" />
      <AlertDialogContent
        class="fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        data-testid="quantize-dialog"
      >
        <AlertDialogTitle class="text-sm font-semibold text-text-primary">
          Quantize timing to {{ quantization.grid }}?
        </AlertDialogTitle>
        <AlertDialogDescription
          class="mt-1 text-helper text-text-muted"
          data-testid="quantize-preview"
        >
          {{ confirmDescription }}
        </AlertDialogDescription>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="md"
            :disabled="isSaving"
            data-testid="quantization-cancel"
            @click="cancelConfirm"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            :loading="isSaving"
            data-testid="quantization-confirm"
            @click="confirmQuantize"
          >
            {{ isSaving ? 'Quantizing…' : 'Quantize notes' }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
