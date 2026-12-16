<script setup lang="ts">
import { Music2, Upload } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { AUDIO_ACCEPT, AUDIO_FORMAT_SUMMARY, UPLOAD_HELPER } from '~/lib/copy'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const fileInput = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)

const errorMeta = computed(() => {
  const error = store.uploadError
  if (!error) return undefined
  return error.status > 0 ? `${error.code} · HTTP ${error.status}` : error.code
})

function openPicker(): void {
  if (store.isUploading) return
  fileInput.value?.click()
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  void store.uploadFile(file)
}

function onDrop(event: DragEvent): void {
  isDragging.value = false
  if (store.isUploading) return
  const file = event.dataTransfer?.files?.[0]
  if (file) void store.uploadFile(file)
}
</script>

<template>
  <section
    class="rt-panel min-w-0 rounded-[var(--rt-radius-lg)] p-4"
    aria-labelledby="upload-heading"
  >
    <div class="mb-3 flex items-center justify-between gap-2">
      <h2 id="upload-heading" class="text-sm font-semibold text-text-primary">Upload audio</h2>
      <span class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
        Source audio
      </span>
    </div>

    <input
      ref="fileInput"
      type="file"
      :accept="AUDIO_ACCEPT"
      class="sr-only"
      aria-label="Choose audio file"
      :disabled="store.isUploading"
      data-testid="upload-input"
      @change="onFileChange"
    >

    <div
      class="relative overflow-hidden rounded-[var(--rt-radius-md)] border border-dashed transition-colors duration-[var(--rt-motion-fast)]"
      :class="
        isDragging
          ? 'border-accent bg-accent/10'
          : 'border-border-default bg-surface-sunken hover:border-border-strong'
      "
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDrop"
    >
      <button
        v-if="!store.isUploading"
        type="button"
        class="flex w-full flex-col items-center gap-2 px-4 py-7 text-center"
        @click="openPicker"
      >
        <span
          class="flex h-10 w-10 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-default text-accent"
        >
          <Icon :icon="Upload" :size="20" />
        </span>
        <span class="text-[13px] font-medium text-text-primary">Choose an audio file</span>
        <span class="text-helper text-text-muted">{{ UPLOAD_HELPER }}</span>
        <span class="text-[11px] text-text-muted">{{ AUDIO_FORMAT_SUMMARY }}</span>
      </button>

      <div v-else class="flex flex-col gap-3 px-4 py-7" role="status" aria-live="polite">
        <div class="flex min-w-0 items-center gap-2.5">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-default text-accent"
          >
            <Icon :icon="Music2" :size="20" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] font-medium text-text-primary" :title="store.uploadFileName">
              {{ store.uploadFileName }}
            </p>
            <p class="text-xs text-text-muted">
              {{
                store.uploadStatus === 'analyzing'
                  ? 'Analyzing audio and detecting tempo…'
                  : 'Uploading source audio…'
              }}
            </p>
          </div>
          <span class="rt-numeric shrink-0 text-xs text-text-secondary">
            {{ store.uploadProgress }}%
          </span>
        </div>
        <div
          class="h-1.5 w-full overflow-hidden rounded-[var(--rt-radius-pill)] bg-surface-overlay"
          role="progressbar"
          :aria-valuenow="store.uploadProgress"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="
            store.uploadStatus === 'analyzing' ? 'Analyzing upload' : 'Uploading audio'
          "
        >
          <div
            class="h-full rounded-[var(--rt-radius-pill)] bg-accent transition-[width] duration-[var(--rt-motion-base)]"
            :style="{ width: `${store.uploadProgress}%` }"
          />
        </div>
      </div>
    </div>

    <div v-if="store.uploadError" class="mt-3">
      <ErrorBanner
        :title="store.uploadError.message"
        :message="errorMeta"
        tone="error"
        data-testid="upload-error"
      >
        <Button variant="primary" size="sm" data-testid="upload-retry" @click="store.retryUpload()">
          Retry
        </Button>
        <Button
          variant="secondary"
          size="sm"
          data-testid="upload-choose-another"
          @click="openPicker"
        >
          Choose another file
        </Button>
      </ErrorBanner>
    </div>
  </section>
</template>
