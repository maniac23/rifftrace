<script setup lang="ts">
import { FolderOpen, RefreshCw, Search, SearchX } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { matchesProjectSearch } from '~/lib/format'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const searchQuery = ref('')

const filteredProjects = computed(() =>
  store.projects.filter((project) => matchesProjectSearch(project, searchQuery.value)),
)

const errorMeta = computed(() => {
  const error = store.libraryError
  if (!error) return undefined
  return error.status > 0 ? `${error.code} · HTTP ${error.status}` : error.code
})

function clearSearch(): void {
  searchQuery.value = ''
}
</script>

<template>
  <section class="min-w-0" aria-labelledby="projects-heading">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <h2 id="projects-heading" class="text-sm font-semibold text-text-primary">Projects</h2>
        <p class="text-xs text-text-muted">
          <template v-if="store.libraryStatus === 'ready'">
            {{ store.projects.length }}
            {{ store.projects.length === 1 ? 'saved project' : 'saved projects' }}
          </template>
          <template v-else>Your persisted guitar transcriptions</template>
        </p>
      </div>

      <div v-if="store.libraryStatus === 'ready' && store.projects.length > 0" class="relative min-w-0">
        <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon :icon="Search" :size="16" />
        </span>
        <input
          v-model="searchQuery"
          type="search"
          placeholder="Search projects…"
          aria-label="Search projects"
          class="h-8 w-48 max-w-full rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken pl-8 pr-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
        >
      </div>
    </div>

    <div
      v-if="store.libraryStatus === 'loading'"
      class="flex flex-col gap-2"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span class="sr-only">Loading projects…</span>
      <div
        v-for="index in 3"
        :key="index"
        class="rt-panel h-[108px] animate-pulse rounded-[var(--rt-radius-md)] bg-surface-sunken"
        aria-hidden="true"
      />
    </div>

    <ErrorBanner
      v-else-if="store.libraryStatus === 'error'"
      title="Couldn't load projects"
      :message="store.libraryError ? `${store.libraryError.message}${errorMeta ? ` (${errorMeta})` : ''}` : undefined"
      tone="error"
    >
      <Button variant="primary" size="sm" @click="store.loadProjects()">
        <Icon :icon="RefreshCw" :size="16" />
        Retry
      </Button>
    </ErrorBanner>

    <EmptyState
      v-else-if="store.libraryStatus === 'empty'"
      :icon="FolderOpen"
      title="No projects yet"
      description="Upload a guitar riff to normalize the audio, detect its tempo, and save your first project."
    />

    <template v-else>
      <div v-if="filteredProjects.length > 0" class="flex flex-col gap-2" data-testid="project-list">
        <ProjectCard
          v-for="project in filteredProjects"
          :key="project.id"
          :project="project"
        />
      </div>
      <EmptyState
        v-else
        :icon="SearchX"
        title="No matching projects"
        :description="`Nothing matches “${searchQuery.trim()}”. Search checks title, filename, tuning, and format.`"
      >
        <Button variant="secondary" size="sm" @click="clearSearch()">Clear search</Button>
      </EmptyState>
    </template>
  </section>
</template>
