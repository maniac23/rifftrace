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
import {
  DEFAULT_QUANTIZATION,
  formatQuantizationCompletion,
  formatQuantizationConfirmation,
  previewQuantize,
  quantizationStatus,
  type QuantizationGrid,
} from '~/lib/quantization'
import type { QuantizationSettings } from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

const REQUEST_FALLBACK = 'Could not complete the quantization request.'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const quantization = computed<QuantizationSettings>(
  () => project.value?.quantization ?? DEFAULT_QUANTIZATION,
)
const statusLabel = computed(() => quantizationStatus(quantization.value))
const preview = computed(() =>
  previewQuantize(project.value?.notes ?? [], quantization.value.grid),
)
const confirmDescription = computed(() =>
  formatQuantizationConfirmation(preview.value, quantization.value.grid),
)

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

function closeConfirm(): void {
  isConfirmOpen.value = false
  isMenuOpen.value = true
}

function handleMenuOpenChange(isNextOpen: boolean): void {
  if (isSaving.value && !isNextOpen) return
  isMenuOpen.value = isNextOpen
  if (isNextOpen) clearError()
}

function handleConfirmOpenChange(isNextOpen: boolean): void {
  if (isSaving.value && !isNextOpen) return
  if (!isNextOpen) closeConfirm()
}

async function updateSettings(next: QuantizationSettings): Promise<void> {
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

function handleEnableToggle(isEnabled: boolean): void {
  if (isEnabled === quantization.value.enabled) return
  void updateSettings({ enabled: isEnabled, grid: quantization.value.grid })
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
  closeConfirm()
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
    statusMessage.value = formatQuantizationCompletion(counts, grid)
  } catch (caught) {
    setError(caught)
  } finally {
    isSaving.value = false
    closeConfirm()
  }
}
</script>

<template>
  <PopoverRoot :open="isMenuOpen" @update:open="handleMenuOpenChange">
    <PopoverTrigger as-child>
      <button
        type="button"
        :aria-label="`Quantization settings: ${statusLabel}`"
        class="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-xs text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-overlay focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="isSaving"
        data-testid="quantization-menu-trigger"
        @keydown.stop
        @keyup.stop
      >
        <Icon :icon="SlidersHorizontal" :size="16" aria-hidden="true" />
        <span class="hidden sm:inline">Quantization</span>
        <QuantizationStatusBadge :quantization="quantization" compact />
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
          :quantization="quantization"
          :preview="preview"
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
