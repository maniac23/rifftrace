<script setup lang="ts">
import { AudioWaveform, CircleAlert, FolderOpen, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()

function retryLibrary(): void {
  store.setLibraryState('ready')
  store.showToast({
    title: 'Library reloaded',
    message: `${store.projects.length} mock projects are ready to explore.`,
    tone: 'success',
  })
}

function analyzeSample(): void {
  store.simulateUpload('neon-tide-take-4.wav')
}
</script>

<template>
  <section class="min-w-0" aria-labelledby="projects-heading">
    <div class="mb-3 flex items-end justify-between gap-3">
      <div>
        <p class="text-[10.5px] font-semibold uppercase tracking-[0.15em] text-text-muted">
          Transcription workspace
        </p>
        <h1
          id="projects-heading"
          class="mt-0.5 text-[19px] font-semibold leading-6 tracking-[-0.015em] text-text-primary"
        >
          Projects
        </h1>
      </div>
      <span
        v-if="store.libraryState === 'ready'"
        class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-pill)] border border-border-subtle bg-surface-default px-2.5 text-[11px] text-text-muted"
      >
        {{ store.projects.length }} {{ store.projects.length === 1 ? 'project' : 'projects' }}
      </span>
      <span
        v-else-if="store.libraryState === 'loading'"
        class="inline-flex h-6 items-center gap-1.5 text-[11px] text-text-muted"
      >
        <LoaderCircle :size="12" :stroke-width="2" class="animate-spin" aria-hidden="true" />
        Loading…
      </span>
    </div>

    <!-- Loading -->
    <div
      v-if="store.libraryState === 'loading'"
      class="grid gap-3 md:grid-cols-2"
      aria-busy="true"
      aria-live="polite"
    >
      <span class="sr-only">Loading projects…</span>
      <div
        v-for="index in 4"
        :key="index"
        class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3"
        aria-hidden="true"
      >
        <div class="flex items-start gap-2.5">
          <div class="h-9 w-9 shrink-0 animate-pulse rounded-[var(--rt-radius-md)] bg-surface-raised" />
          <div class="flex-1 space-y-1.5 pt-0.5">
            <div class="h-3 w-1/2 animate-pulse rounded-sm bg-surface-raised" />
            <div class="h-2.5 w-1/3 animate-pulse rounded-sm bg-surface-raised" />
          </div>
          <div class="h-5 w-20 animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-raised" />
        </div>
        <div class="mt-3 h-11 animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-sunken" />
        <div class="mt-3 flex gap-1.5">
          <div class="h-6 w-20 animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-raised" />
          <div class="h-6 w-16 animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-raised" />
          <div class="h-6 w-12 animate-pulse rounded-[var(--rt-radius-sm)] bg-surface-raised" />
        </div>
        <div class="mt-3 flex justify-between border-t border-border-subtle pt-2.5">
          <div class="h-2.5 w-1/2 animate-pulse rounded-sm bg-surface-raised" />
          <div class="h-2.5 w-10 animate-pulse rounded-sm bg-surface-raised" />
        </div>
      </div>
    </div>

    <!-- Error -->
    <div
      v-else-if="store.libraryState === 'error'"
      class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3"
    >
      <ErrorBanner
        tone="error"
        title="We couldn't load your projects"
        message="The local library store didn't respond. Your source audio and session edits aren't affected in this mock."
      >
        <Button variant="primary" size="sm" @click="retryLibrary()">
          <RefreshCw :size="13" :stroke-width="2" aria-hidden="true" />
          Retry loading
        </Button>
      </ErrorBanner>
      <div class="mt-3 flex items-start gap-2 rounded-[var(--rt-radius-md)] bg-surface-sunken px-3 py-2.5 text-[11.5px] leading-relaxed text-text-muted">
        <CircleAlert :size="14" :stroke-width="2" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          This is a simulated error state. Retrying restores the default demo library; the New
          transcription panel still works while the list is unavailable.
        </span>
      </div>
    </div>

    <!-- Empty -->
    <div
      v-else-if="store.libraryState === 'empty'"
      class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default"
    >
      <EmptyState
        :icon="FolderOpen"
        title="No projects yet"
        description="Upload a source audio take in the New transcription panel — or try the sample take — and its transcription will appear right here for review."
      >
        <Button variant="primary" size="sm" @click="analyzeSample()">
          <AudioWaveform :size="14" :stroke-width="2" aria-hidden="true" />
          Analyze sample take
        </Button>
        <Button variant="secondary" size="sm" @click="retryLibrary()">
          Restore demo projects
        </Button>
      </EmptyState>
    </div>

    <!-- Ready -->
    <div v-else-if="store.projects.length === 0">
      <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default">
        <EmptyState
          :icon="FolderOpen"
          title="No projects yet"
          description="Upload a source audio take in the New transcription panel to start a transcription."
        >
          <Button variant="primary" size="sm" @click="analyzeSample()">Try sample take</Button>
        </EmptyState>
      </div>
    </div>

    <div v-else class="grid gap-3 md:grid-cols-2">
      <ProjectCard
        v-for="project in store.projects"
        :key="project.id"
        :project="project"
        @open="store.openProject($event)"
      />
    </div>
  </section>
</template>
