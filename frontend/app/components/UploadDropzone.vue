<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Check,
  FileAudio,
  LoaderCircle,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import {
  AUDIO_ACCEPT,
  AUDIO_FORMATS,
  AUDIO_LIMITS,
  SAMPLE_ACTION_LABEL,
  SAMPLE_FILE_NAME,
} from '~/lib/copy'

const store = useStudioStore()
const fileInput = ref<HTMLInputElement | null>(null)
const dragDepth = ref(0)

const dragActive = computed(() => dragDepth.value > 0 && store.uploadState === 'idle')

const ANALYZE_STEPS = [
  { label: 'Finding notes in the recording', done: true },
  { label: 'Choosing strings and frets', done: true },
  { label: 'Snapping timing and building tablature', done: false },
]

function pickFile(): void {
  fileInput.value?.click()
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) store.simulateUpload(file.name)
  input.value = ''
}

function onDragEnter(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes('Files')) return
  dragDepth.value += 1
}

function onDragLeave(): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

function onDrop(event: DragEvent): void {
  dragDepth.value = 0
  const file = event.dataTransfer?.files?.[0]
  store.simulateUpload(file?.name || 'dropped-take.wav')
}

function analyzeSample(): void {
  store.simulateUpload(SAMPLE_FILE_NAME)
}
</script>

<template>
  <section
    class="relative overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default"
    aria-label="New transcription"
  >
    <div class="flex h-10 items-center justify-between gap-2 border-b border-border-subtle px-3">
      <h2 class="text-[12px] font-semibold tracking-[0.01em] text-text-primary">
        New transcription
      </h2>
      <span
        class="inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-text-muted"
      >
        Simulated
      </span>
    </div>

    <div class="p-3">
      <input
        ref="fileInput"
        type="file"
        :accept="AUDIO_ACCEPT"
        class="sr-only"
        aria-label="Choose a source audio file"
        tabindex="-1"
        @change="onFileChange"
      />

      <!-- Idle / drop target -->
      <div
        v-if="store.uploadState === 'idle'"
        class="flex flex-col items-center rounded-[var(--rt-radius-md)] border border-dashed px-4 py-5 text-center transition-colors duration-[var(--rt-motion-fast)]"
        :class="
          dragActive
            ? 'border-accent bg-accent/10'
            : 'border-border-default bg-surface-sunken/60 hover:border-border-strong'
        "
        @dragenter.prevent="onDragEnter"
        @dragover.prevent
        @dragleave.prevent="onDragLeave"
        @drop.prevent="onDrop"
      >
        <span
          class="flex h-10 w-10 items-center justify-center rounded-[var(--rt-radius-md)] border bg-surface-raised transition-colors"
          :class="dragActive ? 'border-accent text-accent' : 'border-border-subtle text-text-secondary'"
        >
          <UploadCloud :size="19" :stroke-width="1.9" aria-hidden="true" />
        </span>
        <p class="mt-2.5 text-[13px] font-medium leading-5 text-text-primary">
          {{ dragActive ? 'Drop to start simulated analysis' : 'Drop a source audio take here' }}
        </p>
        <p class="mt-1 max-w-[290px] text-helper text-text-muted">
          {{ AUDIO_FORMATS }} · {{ AUDIO_LIMITS }}. Analysis is simulated in this prototype; nothing
          leaves your browser.
        </p>
        <div class="mt-3.5 flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" size="sm" @click="pickFile">
            <FileAudio :size="14" :stroke-width="2" aria-hidden="true" />
            Choose audio file
          </Button>
          <Button variant="ghost" size="sm" @click="analyzeSample">
            {{ SAMPLE_ACTION_LABEL }}
          </Button>
        </div>
      </div>

      <!-- Uploading -->
      <div
        v-else-if="store.uploadState === 'uploading'"
        class="rounded-[var(--rt-radius-md)] border border-border-default bg-surface-sunken p-3"
      >
        <div class="flex items-start gap-2.5">
          <span
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised text-accent"
          >
            <FileAudio :size="16" :stroke-width="2" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] font-medium text-text-primary">
              {{ store.uploadFileName || 'source-take.wav' }}
            </p>
            <p class="text-helper text-text-muted">
              {{ store.uploadFileName || 'source-take.wav' }} · simulated upload
            </p>
          </div>
          <span class="rt-numeric text-[12px] font-medium text-accent">{{ store.uploadProgress }}%</span>
        </div>
        <div
          class="mt-3 h-1.5 overflow-hidden rounded-[var(--rt-radius-pill)] bg-surface-default"
          role="progressbar"
          aria-label="Simulated upload progress"
          :aria-valuenow="store.uploadProgress"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div
            class="h-full rounded-[var(--rt-radius-pill)] bg-accent transition-[width] duration-150 ease-out"
            :style="{ width: `${store.uploadProgress}%` }"
          />
        </div>
        <div class="mt-2.5 flex items-center justify-between gap-2">
          <span class="text-[11px] text-text-muted">Uploading source audio…</span>
          <Button variant="ghost" size="sm" @click="store.cancelUpload()">
            <X :size="13" :stroke-width="2" aria-hidden="true" />
            Cancel
          </Button>
        </div>
      </div>

      <!-- Analyzing -->
      <div
        v-else-if="store.uploadState === 'analyzing'"
        class="rounded-[var(--rt-radius-md)] border border-border-default bg-surface-sunken p-3"
        role="status"
        aria-live="polite"
      >
        <div class="flex items-start gap-2.5">
          <span
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-accent bg-accent/10 text-accent"
          >
            <LoaderCircle :size="16" :stroke-width="2" class="animate-spin" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-[13px] font-medium text-text-primary">Analyzing recording</p>
            <p class="text-helper text-text-muted">
              {{ store.uploadFileName || 'source-take.wav' }} · simulated analysis
            </p>
          </div>
        </div>
        <div class="mt-3 h-1.5 overflow-hidden rounded-[var(--rt-radius-pill)] bg-surface-default">
          <div class="h-full w-2/3 animate-pulse rounded-[var(--rt-radius-pill)] bg-accent" />
        </div>
        <ul class="mt-3 space-y-1.5">
          <li
            v-for="step in ANALYZE_STEPS"
            :key="step.label"
            class="flex items-center gap-2 text-helper"
            :class="step.done ? 'text-text-secondary' : 'text-text-primary'"
          >
            <span
              class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
              :class="
                step.done
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-border-default text-text-muted'
              "
            >
              <Check v-if="step.done" :size="10" :stroke-width="2.5" aria-hidden="true" />
              <LoaderCircle v-else :size="10" :stroke-width="2" class="animate-spin" aria-hidden="true" />
            </span>
            {{ step.label }}
          </li>
        </ul>
        <div class="mt-3 flex justify-end">
          <Button variant="ghost" size="sm" @click="store.cancelUpload()">Cancel</Button>
        </div>
      </div>

      <!-- Failed -->
      <div v-else-if="store.uploadState === 'failed'">
        <ErrorBanner
          tone="error"
          title="We couldn't read that audio take"
          :message="`${store.uploadFileName || 'That file'} may be damaged, empty, or in a format RiffTrace cannot read. Pick another file, or retry the simulated upload.`"
        >
          <Button variant="primary" size="sm" @click="store.retryUpload()">
            <RotateCcw :size="13" :stroke-width="2" aria-hidden="true" />
            Try again
          </Button>
          <Button variant="secondary" size="sm" @click="pickFile">Choose another file</Button>
        </ErrorBanner>
        <p class="mt-2 px-0.5 text-helper text-text-muted">
          Simulated failure state — no real file was read or uploaded.
        </p>
      </div>
    </div>
  </section>
</template>
