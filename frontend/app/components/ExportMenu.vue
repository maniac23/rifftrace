<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import { exportGuitarPro7 } from '~/lib/client-exports'
import {
  EXPORT_GROUPS,
  exportOption,
  type ProjectExportFormat,
  type ServerExportFormat,
} from '~/lib/exports'
import { countUnpositionedNotes, formatCountLabel } from '~/lib/notes'
import {
  PRINT_DIALOG_FAILED_MESSAGE,
  requestScorePrint,
  ScorePrintError,
} from '~/lib/score-print'
import { useStudioStore } from '~/stores/studio'

const REQUEST_FALLBACK = 'Could not export the project.'
const GUITAR_PRO_FALLBACK = 'Could not create the Guitar Pro 7 file. Try again.'
const NO_PROJECT_MESSAGE = 'No project is open to export. Open a project and try again.'
const ERROR_TITLE = "Couldn't export project"
const OBJECT_URL_REVOKE_DELAY_MS = 1000

const store = useStudioStore()
const project = computed(() => store.activeProject)

const isMenuOpen = ref(false)
const exportingFormat = ref<ProjectExportFormat | null>(null)
const statusMessage = ref<string | null>(null)
const clientErrorMessage = ref<string | null>(null)
const { error, errorMessage, clearError, setError } = useActionError(REQUEST_FALLBACK)

const isExporting = computed(() => exportingFormat.value !== null)
const hasError = computed(() => error.value !== null || clientErrorMessage.value !== null)
const displayErrorMessage = computed(
  () => clientErrorMessage.value ?? errorMessage.value,
)
const busyMessage = computed(() => {
  if (!exportingFormat.value) return null
  const option = exportOption(exportingFormat.value)
  return exportingFormat.value === 'pdf'
    ? `Preparing ${option.label} print preview…`
    : `Preparing ${option.label} (${option.extension}) download…`
})
const statusText = computed(() => busyMessage.value ?? statusMessage.value)
const omittedCount = computed(() => countUnpositionedNotes(project.value?.notes ?? []))
const omittedNotice = computed(() => {
  const count = omittedCount.value
  const title = `${formatCountLabel(count, 'out-of-range note', 'out-of-range notes')} omitted from positioned tablature`
  if (count === 1) {
    return {
      title,
      message:
        'It has no playable string and fret in the current tuning. MusicXML keeps its pitch without string/fret, ASCII lists it in the unpositioned-notes footer, and PDF and Guitar Pro 7 omit it.',
    }
  }
  return {
    title,
    message:
      'They have no playable string and fret in the current tuning. MusicXML keeps their pitch without string/fret, ASCII lists them in the unpositioned-notes footer, and PDF and Guitar Pro 7 omit them.',
  }
})

watch(
  () => project.value?.id,
  () => {
    isMenuOpen.value = false
    exportingFormat.value = null
    statusMessage.value = null
    clearExportError()
  },
)

function clearExportError(): void {
  clearError()
  clientErrorMessage.value = null
}

function setClientErrorMessage(message: string): void {
  clearError()
  clientErrorMessage.value = message
}

function setClientError(caught: unknown, fallback: string): void {
  clearError()
  clientErrorMessage.value =
    caught instanceof ScorePrintError && caught.message ? caught.message : fallback
}

function handleMenuOpenChange(isNextOpen: boolean): void {
  if (isExporting.value && !isNextOpen) return
  isMenuOpen.value = isNextOpen
  if (isNextOpen) {
    clearExportError()
    statusMessage.value = null
  }
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), OBJECT_URL_REVOKE_DELAY_MS)
}

function printProject(): void {
  const activeProject = project.value
  if (!activeProject) {
    statusMessage.value = null
    setClientErrorMessage(NO_PROJECT_MESSAGE)
    return
  }
  clearExportError()
  statusMessage.value = null
  exportingFormat.value = 'pdf'
  try {
    requestScorePrint(activeProject.id, {
      onPreviewReady: () => {
        exportingFormat.value = null
        statusMessage.value = `Print preview opened for ${activeProject.title}. Use the browser print dialog to print or save as PDF.`
      },
      onPrintFailed: () => {
        exportingFormat.value = null
        statusMessage.value = null
        setClientErrorMessage(PRINT_DIALOG_FAILED_MESSAGE)
      },
    })
  } catch (caught) {
    exportingFormat.value = null
    setClientError(caught, PRINT_DIALOG_FAILED_MESSAGE)
  }
}

async function exportGuitarPro7Project(): Promise<void> {
  const activeProject = project.value
  if (!activeProject) {
    statusMessage.value = null
    setClientErrorMessage(NO_PROJECT_MESSAGE)
    return
  }
  clearExportError()
  statusMessage.value = null
  exportingFormat.value = 'gp7'
  try {
    const result = await exportGuitarPro7(activeProject)
    // Copy into an ArrayBuffer-backed view so Blob accepts the bytes under strict DOM types.
    const bytes = new Uint8Array(result.bytes.byteLength)
    bytes.set(result.bytes)
    const blob = new Blob([bytes], { type: exportOption('gp7').mediaType })
    triggerBrowserDownload(blob, result.filename)
    statusMessage.value = `Downloaded ${result.filename}.`
  } catch (caught) {
    setClientError(caught, GUITAR_PRO_FALLBACK)
  } finally {
    exportingFormat.value = null
  }
}

async function exportServerProject(format: ServerExportFormat): Promise<void> {
  clearExportError()
  statusMessage.value = null
  exportingFormat.value = format
  try {
    const download = await store.exportProject(format)
    triggerBrowserDownload(download.blob, download.filename)
    statusMessage.value = `Downloaded ${download.filename}.`
  } catch (caught) {
    setError(caught)
  } finally {
    exportingFormat.value = null
  }
}

function exportProject(format: ProjectExportFormat): void {
  if (isExporting.value) return
  if (format === 'pdf') {
    printProject()
    return
  }
  if (format === 'gp7') {
    void exportGuitarPro7Project()
    return
  }
  void exportServerProject(format)
}
</script>

<template>
  <PopoverRoot :open="isMenuOpen" @update:open="handleMenuOpenChange">
    <PopoverTrigger as-child>
      <Button
        variant="secondary"
        size="md"
        aria-label="Export project"
        :disabled="isExporting"
        data-testid="export-menu-trigger"
        @keydown.stop
        @keyup.stop
      >
        <Icon :icon="Download" :size="16" aria-hidden="true" />
        <span class="hidden sm:inline">Export</span>
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="end"
        :side-offset="6"
        aria-label="Export project"
        class="z-50 w-[min(calc(100vw-1rem),20rem)] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-panel)] outline-none"
        data-testid="export-menu"
        @keydown.stop
        @keyup.stop
      >
        <section aria-labelledby="export-heading">
          <h2 id="export-heading" class="text-sm font-semibold text-text-primary">Export</h2>
          <div v-for="group in EXPORT_GROUPS" :key="group.id" class="mt-3">
            <h3
              :id="`export-${group.id}-heading`"
              class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
            >
              {{ group.label }}
            </h3>
            <div
              v-if="group.hasNotationOmissionWarning && omittedCount > 0"
              class="mt-1.5"
            >
              <ErrorBanner
                tone="warning"
                :title="omittedNotice.title"
                :message="omittedNotice.message"
                data-testid="export-omitted-warning"
              />
            </div>
            <ul class="mt-1.5 flex flex-col gap-1">
              <li v-for="option in group.options" :key="option.format">
                <Button
                  variant="menu-item"
                  size="auto"
                  :disabled="isExporting"
                  :loading="exportingFormat === option.format"
                  :data-testid="`export-${option.format}`"
                  @click="exportProject(option.format)"
                >
                  <span class="min-w-0">
                    <span class="block text-xs font-medium text-text-primary">
                      {{ option.label }} ({{ option.extension }})
                    </span>
                    <span
                      class="mt-0.5 block text-helper font-normal leading-relaxed text-text-muted"
                    >
                      {{ option.description }}
                    </span>
                  </span>
                  <span
                    v-if="exportingFormat === option.format"
                    class="shrink-0 pt-0.5 text-helper font-normal text-text-secondary"
                  >
                    Preparing…
                  </span>
                </Button>
              </li>
            </ul>
          </div>
        </section>
        <p
          v-if="statusText"
          role="status"
          class="mt-2.5 rounded-[var(--rt-radius-sm)] border border-accent/40 bg-surface-sunken px-2.5 py-2 text-helper text-text-primary"
          data-testid="export-status"
        >
          {{ statusText }}
        </p>
        <div v-if="hasError" class="mt-2.5">
          <ErrorBanner
            :title="ERROR_TITLE"
            :message="displayErrorMessage"
            dismissible
            data-testid="export-error"
            @dismiss="clearExportError"
          />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
