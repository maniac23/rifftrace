<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  CircleAlert,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const searchQuery = ref('')
const renameOpen = ref(false)
const renameTargetId = ref('')
const renameInitial = ref('')
const deleteOpen = ref(false)
const deleteTargetId = ref('')
const deleteTriggerEl = ref<HTMLElement | null>(null)

const normalizedQuery = computed(() => searchQuery.value.trim().toLowerCase())
const hasSearch = computed(() => normalizedQuery.value.length > 0)
const filteredProjects = computed(() => {
  const query = normalizedQuery.value
  if (!query) return store.projects
  return store.projects.filter((project) =>
    [project.title, project.artist, project.key, project.audioFile, project.tuning.name, project.audioFormat]
      .join(' ')
      .toLowerCase()
      .includes(query),
  )
})

const deleteTarget = computed(
  () => store.projects.find((project) => project.id === deleteTargetId.value) ?? null,
)
const deleteDescription = computed(() =>
  deleteTarget.value
    ? `"${deleteTarget.value.title}" will be removed from this browser's library. The message that appears after deleting it can undo the removal.`
    : 'This project will be removed from this browser. The message that appears after deleting it can undo the removal.',
)

function retryLibrary(): void {
  store.setLibraryState('ready')
  store.showToast({
    title: 'Library reloaded',
    message: `${store.projects.length} ${store.projects.length === 1 ? 'project is' : 'projects are'} ready to explore.`,
    tone: 'success',
  })
}

function askRename(projectId: string): void {
  const project = store.projects.find((item) => item.id === projectId)
  if (!project) return
  renameTargetId.value = projectId
  renameInitial.value = project.title
  renameOpen.value = true
}

function askDelete(projectId: string): void {
  const active = document.activeElement
  deleteTriggerEl.value = active instanceof HTMLElement && active !== document.body ? active : null
  deleteTargetId.value = projectId
  deleteOpen.value = true
}

function cancelDelete(): void {
  deleteTargetId.value = ''
  deleteTriggerEl.value = null
}

async function confirmDelete(): Promise<void> {
  const projectId = deleteTargetId.value
  const trigger = deleteTriggerEl.value
  deleteOpen.value = false
  if (projectId) store.deleteProject(projectId)
  deleteTargetId.value = ''
  deleteTriggerEl.value = null
  await nextTick()
  if (trigger && !trigger.isConnected) {
    const fallback =
      document.querySelector<HTMLElement>('[data-project-card] button[aria-label^="Delete project"]') ??
      document.getElementById('project-search')
    fallback?.focus({ preventScroll: true })
  }
}
</script>

<template>
  <section class="min-w-0" aria-labelledby="projects-heading">
    <div class="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1
          id="projects-heading"
          class="text-[19px] font-semibold leading-6 tracking-[-0.015em] text-text-primary"
        >
          Projects
        </h1>
        <p
          v-if="store.libraryState === 'ready' && store.projects.length > 0"
          id="project-search-hint"
          class="mt-0.5 text-helper text-text-muted"
        >
          Search matches title, artist, key, tuning, audio filename, or format.
        </p>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
        <div v-if="store.libraryState === 'ready' && store.projects.length > 0" class="relative w-full sm:w-[220px]">
          <label for="project-search" class="sr-only">Search projects</label>
          <Search
            :size="14"
            :stroke-width="2"
            class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <input
            id="project-search"
            v-model="searchQuery"
            type="search"
            placeholder="Search projects…"
            autocomplete="off"
            aria-describedby="project-search-hint"
            class="h-8 w-full rounded-[var(--rt-radius-md)] border border-border-default bg-surface-sunken pl-8 pr-8 text-xs text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            aria-label="Clear project search"
            @click="searchQuery = ''"
          >
            <X :size="13" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>

        <span
          v-if="store.libraryState === 'ready'"
          class="rt-numeric inline-flex h-8 items-center rounded-[var(--rt-radius-pill)] border border-border-subtle bg-surface-default px-2.5 text-[11px] text-text-muted"
        >
          <template v-if="hasSearch">
            {{ filteredProjects.length }} of {{ store.projects.length }}
          </template>
          <template v-else>
            {{ store.projects.length }} {{ store.projects.length === 1 ? 'project' : 'projects' }}
          </template>
        </span>
        <span
          v-else-if="store.libraryState === 'loading'"
          class="inline-flex h-8 items-center gap-1.5 text-[11px] text-text-muted"
        >
          <LoaderCircle :size="12" :stroke-width="2" class="animate-spin" aria-hidden="true" />
          Loading…
        </span>
      </div>
    </div>

    <!-- Loading -->
    <div
      v-if="store.libraryState === 'loading'"
      class="grid grid-cols-1 items-start gap-3 md:grid-cols-2"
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
      <div class="mt-3 flex items-start gap-2 rounded-[var(--rt-radius-md)] bg-surface-sunken px-3 py-2.5 text-helper text-text-muted">
        <CircleAlert :size="14" :stroke-width="2" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          This is a simulated error state. Retrying restores the default demo library; the New
          transcription panel still works while the list is unavailable.
        </span>
      </div>
    </div>

    <!-- Empty (mock state) -->
    <div
      v-else-if="store.libraryState === 'empty'"
      class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default"
    >
      <EmptyState
        :icon="FolderOpen"
        title="No projects yet"
        description="Use the New transcription panel to upload a take or use the sample take. Its transcription will appear here for review."
      >
        <Button variant="secondary" size="sm" @click="store.restoreDemoProjects()">
          Restore demo projects
        </Button>
      </EmptyState>
    </div>

    <!-- Ready with no saved projects -->
    <div v-else-if="store.projects.length === 0">
      <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default">
        <EmptyState
          :icon="FolderOpen"
          title="No projects yet"
          description="Use the New transcription panel to upload a take or use the sample take. Its transcription will appear here for review."
        >
          <Button variant="secondary" size="sm" @click="store.restoreDemoProjects()">
            Restore demo projects
          </Button>
        </EmptyState>
      </div>
    </div>

    <!-- Search has no matches -->
    <div v-else-if="hasSearch && filteredProjects.length === 0">
      <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default">
        <EmptyState
          :icon="Search"
          title="No matching projects"
          :description="`Nothing matched “${searchQuery.trim()}”. Search by project title, artist, tuning, key, or audio filename.`"
        >
          <Button variant="secondary" size="sm" @click="searchQuery = ''">
            Clear search
          </Button>
        </EmptyState>
      </div>
    </div>

    <div v-else class="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
      <ProjectCard
        v-for="project in filteredProjects"
        :key="project.id"
        :project="project"
        @open="store.openProject($event)"
        @rename="askRename"
        @delete="askDelete"
      />
    </div>

    <RenameProjectDialog
      v-model:open="renameOpen"
      :project-id="renameTargetId"
      :initial-title="renameInitial"
    />

    <ConfirmDialog
      :open="deleteOpen"
      :title="deleteTarget ? `Delete “${deleteTarget.title}”?` : 'Delete this project?'"
      :description="deleteDescription"
      confirm-label="Delete project"
      tone="danger"
      @update:open="deleteOpen = $event"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />
  </section>
</template>
