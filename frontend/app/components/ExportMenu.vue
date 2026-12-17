<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import {
  EXPORT_GROUP_LABEL,
  EXPORT_OPTIONS,
  exportOption,
  type ProjectExportFormat,
} from '~/lib/exports'
import { useStudioStore } from '~/stores/studio'

const REQUEST_FALLBACK = 'Could not export the project.'
const OBJECT_URL_REVOKE_DELAY_MS = 1000

const store = useStudioStore()
const project = computed(() => store.activeProject)

const isMenuOpen = ref(false)
const exportingFormat = ref<ProjectExportFormat | null>(null)
const statusMessage = ref<string | null>(null)
const errorTitle = ref("Couldn't export project")
const { error, errorMessage, clearError, setError } = useActionError(REQUEST_FALLBACK)

const isExporting = computed(() => exportingFormat.value !== null)
const busyMessage = computed(() => {
  if (!exportingFormat.value) return null
  const option = exportOption(exportingFormat.value)
  return `Preparing ${option.label} (${option.extension}) download…`
})
const statusText = computed(() => busyMessage.value ?? statusMessage.value)

watch(
  () => project.value?.id,
  () => {
    isMenuOpen.value = false
    exportingFormat.value = null
    statusMessage.value = null
    clearError()
  },
)

function handleMenuOpenChange(isNextOpen: boolean): void {
  if (isExporting.value && !isNextOpen) return
  isMenuOpen.value = isNextOpen
  if (isNextOpen) {
    clearError()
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

async function exportProject(format: ProjectExportFormat): Promise<void> {
  if (isExporting.value) return
  clearError()
  statusMessage.value = null
  errorTitle.value = "Couldn't export project"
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
</script>

<template>
  <PopoverRoot :open="isMenuOpen" @update:open="handleMenuOpenChange">
    <PopoverTrigger as-child>
      <button
        type="button"
        aria-label="Export project"
        class="inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-xs text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:bg-surface-overlay focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="isExporting"
        data-testid="export-menu-trigger"
        @keydown.stop
        @keyup.stop
      >
        <Icon :icon="Download" :size="16" aria-hidden="true" />
        <span class="hidden sm:inline">Export</span>
      </button>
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
        <section aria-labelledby="export-data-heading">
          <h2 class="text-sm font-semibold text-text-primary">Export</h2>
          <h3
            id="export-data-heading"
            class="mt-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
          >
            {{ EXPORT_GROUP_LABEL }}
          </h3>
          <ul class="mt-1.5 flex flex-col gap-1">
            <li v-for="option in EXPORT_OPTIONS" :key="option.format">
              <button
                type="button"
                class="flex w-full cursor-pointer items-start justify-between gap-3 rounded-[var(--rt-radius-sm)] border border-transparent px-2 py-2 text-left outline-none transition-colors duration-[var(--rt-motion-fast)] hover:border-border-default hover:bg-surface-raised focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-60"
                :disabled="isExporting"
                :aria-busy="exportingFormat === option.format ? 'true' : undefined"
                :data-testid="`export-${option.format}`"
                @click="exportProject(option.format)"
              >
                <span class="min-w-0">
                  <span class="block text-xs font-medium text-text-primary">
                    {{ option.label }} ({{ option.extension }})
                  </span>
                  <span class="mt-0.5 block text-helper leading-relaxed text-text-muted">
                    {{ option.description }}
                  </span>
                </span>
                <span
                  v-if="exportingFormat === option.format"
                  class="shrink-0 pt-0.5 text-helper text-text-secondary"
                >
                  Preparing…
                </span>
              </button>
            </li>
          </ul>
        </section>
        <p
          v-if="statusText"
          role="status"
          class="mt-2.5 rounded-[var(--rt-radius-sm)] border border-accent/40 bg-surface-sunken px-2.5 py-2 text-helper text-text-primary"
          data-testid="export-status"
        >
          {{ statusText }}
        </p>
        <div v-if="error" class="mt-2.5">
          <ErrorBanner
            :title="errorTitle"
            :message="errorMessage"
            dismissible
            data-testid="export-error"
            @dismiss="clearError"
          />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
