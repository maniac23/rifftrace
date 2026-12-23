<script setup lang="ts">
import { FolderOpen, RefreshCw, Search, SearchX, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { matchesPracticeProjectSearch } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore, LIBRARY_STATUS } from '~/stores/practice'

const SKELETON_ROW_COUNT = 3
const SKELETON_META_CELL_COUNT = 4

const store = usePracticeStore()
const searchQuery = ref('')
const errorMeta = useApiErrorMeta(() => store.libraryError)
const isRenameOpen = ref(false)
const renameTarget = ref<PracticeProjectSummary | null>(null)
const isDeleteOpen = ref(false)
const deleteTarget = ref<PracticeProjectSummary | null>(null)

const filteredProjects = computed(() =>
  store.projects.filter((project) => matchesPracticeProjectSearch(project, searchQuery.value)),
)

function clearSearch(): void {
  searchQuery.value = ''
}

function openRename(project: PracticeProjectSummary): void {
  renameTarget.value = project
  isRenameOpen.value = true
}

function openDelete(project: PracticeProjectSummary): void {
  deleteTarget.value = project
  isDeleteOpen.value = true
}
</script>

<template>
  <section class="rt-lib-projects min-w-0" aria-labelledby="projects-heading">
    <div class="rt-lib-projects__head">
      <div class="min-w-0">
        <h2 id="projects-heading" class="text-display font-semibold tracking-[-0.03em] text-text-primary">
          Projects
        </h2>
        <p
          v-if="store.libraryStatus === LIBRARY_STATUS.READY"
          class="mt-2 font-mono text-micro font-medium tracking-[0.015em] text-text-muted"
        >
          <span class="rt-numeric">{{ store.projects.length }}</span>
          {{ store.projects.length === 1 ? 'saved project' : 'saved projects' }}
        </p>
        <p v-else class="mt-2 text-helper text-text-muted">Saved audio + MIDI practice projects</p>
      </div>

      <div
        v-if="store.libraryStatus === LIBRARY_STATUS.READY && store.projects.length > 0"
        class="rt-lib-search relative min-w-0"
      >
        <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon :icon="Search" :size="16" />
        </span>
        <input
          v-model="searchQuery"
          type="search"
          placeholder="Search projects…"
          aria-label="Search projects"
          class="h-8 w-full min-w-0 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default pl-8 text-ui text-text-primary placeholder:text-text-muted transition-colors focus:border-accent"
          :class="searchQuery ? 'pr-8' : 'pr-2'"
          data-testid="project-search"
        >
        <button
          v-if="searchQuery"
          type="button"
          class="absolute right-0 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-sunken hover:text-text-primary"
          aria-label="Clear search"
          data-testid="search-clear"
          @click="clearSearch()"
        >
          <Icon :icon="X" :size="16" />
        </button>
      </div>
    </div>

    <div
      v-if="store.libraryStatus === LIBRARY_STATUS.LOADING"
      class="rt-lib-loading flex flex-col"
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid="project-list-loading"
    >
      <span class="sr-only">Loading projects…</span>
      <div
        v-for="index in SKELETON_ROW_COUNT"
        :key="index"
        class="rt-lib-skeleton"
        aria-hidden="true"
      >
        <div class="rt-lib-skeleton__idx" />
        <div class="rt-lib-skeleton__main">
          <span />
          <span />
          <span />
        </div>
        <div class="rt-lib-skeleton__grid">
          <span v-for="cell in SKELETON_META_CELL_COUNT" :key="cell" />
        </div>
      </div>
    </div>

    <ErrorBanner
      v-else-if="store.libraryStatus === LIBRARY_STATUS.ERROR"
      class="rt-lib-error"
      data-testid="library-error"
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
      v-else-if="store.libraryStatus === LIBRARY_STATUS.EMPTY"
      :icon="FolderOpen"
      title="No projects yet"
      description="Create your first practice project from an audio file and a MIDI tab."
    />

    <template v-else>
      <div v-if="filteredProjects.length > 0" class="flex min-w-0 flex-col" data-testid="project-list">
        <ProjectCard
          v-for="(project, index) in filteredProjects"
          :key="project.id"
          :project="project"
          :index="index"
          @rename="openRename"
          @delete="openDelete"
        />
      </div>
      <EmptyState
        v-else
        :icon="SearchX"
        title="No matching projects"
        :description="`Nothing matches “${searchQuery.trim()}”. Search checks project name, audio filename, tab title, tuning, and format.`"
      >
        <Button variant="secondary" size="sm" @click="clearSearch()">Clear search</Button>
      </EmptyState>
    </template>

    <RenameProjectDialog
      :is-open="isRenameOpen"
      :project="renameTarget"
      @update:open="isRenameOpen = $event"
    />
    <DeleteProjectDialog
      :is-open="isDeleteOpen"
      :project="deleteTarget"
      @update:open="isDeleteOpen = $event"
    />
  </section>
</template>
