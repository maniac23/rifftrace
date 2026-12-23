<script setup lang="ts">
import { FolderOpen, RefreshCw, Search, SearchX, X } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { matchesPracticeProjectSearch } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore, LIBRARY_STATUS } from '~/stores/practice'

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
  <section class="min-w-0" aria-labelledby="projects-heading">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <h2 id="projects-heading" class="text-sm font-semibold text-text-primary">Projects</h2>
        <p class="text-xs text-text-muted">
          <template v-if="store.libraryStatus === LIBRARY_STATUS.READY">
            <span class="rt-numeric">{{ store.projects.length }}</span>
            {{ store.projects.length === 1 ? 'saved project' : 'saved projects' }}
          </template>
          <template v-else>Saved audio + MIDI practice projects</template>
        </p>
      </div>

      <div
        v-if="store.libraryStatus === LIBRARY_STATUS.READY && store.projects.length > 0"
        class="relative min-w-0"
      >
        <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon :icon="Search" :size="16" />
        </span>
        <input
          v-model="searchQuery"
          type="search"
          placeholder="Search projects…"
          aria-label="Search projects"
          class="h-8 w-48 max-w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default pl-8 text-[13px] text-text-primary transition-colors placeholder:text-text-muted focus:border-accent"
          :class="searchQuery ? 'pr-8' : 'pr-2'"
          data-testid="project-search"
        >
        <button
          v-if="searchQuery"
          type="button"
          class="absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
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
      v-else-if="store.libraryStatus === LIBRARY_STATUS.ERROR"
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
      <div v-if="filteredProjects.length > 0" class="flex flex-col gap-2" data-testid="project-list">
        <ProjectCard
          v-for="project in filteredProjects"
          :key="project.id"
          :project="project"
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
