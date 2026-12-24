<script setup lang="ts">
import { FolderOpen, RefreshCw, Search, SearchX, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, type ComponentPublicInstance } from 'vue'
import { matchesPracticeProjectSearch } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore, LIBRARY_STATUS } from '~/stores/practice'

const SKELETON_ROW_COUNT = 3
const SKELETON_META_CELL_COUNT = 4

const emit = defineEmits<{
  'retry-succeeded': [projectCount: number]
}>()

const store = usePracticeStore()
const searchQuery = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const retryButton = ref<ComponentPublicInstance | null>(null)
const isRetrying = ref(false)
const isRenameOpen = ref(false)
const renameTarget = ref<PracticeProjectSummary | null>(null)
const renameReturnFocus = ref<HTMLElement | null>(null)
const isDeleteOpen = ref(false)
const deleteTarget = ref<PracticeProjectSummary | null>(null)
const deleteReturnFocus = ref<HTMLElement | null>(null)

const filteredProjects = computed(() =>
  store.projects
    .map((project, channelIndex) => ({ project, channelIndex }))
    .filter(({ project }) => matchesPracticeProjectSearch(project, searchQuery.value)),
)

const hasSearch = computed(
  () => store.libraryStatus === LIBRARY_STATUS.READY && store.projects.length > 0,
)

const projectCountLabel = computed(() => {
  const total = store.projects.length
  const noun = total === 1 ? 'project' : 'projects'
  if (searchQuery.value.trim()) return `${filteredProjects.value.length} of ${total} ${noun}`
  return `${total} ${noun}`
})

const statusSubline = computed(() => {
  if (store.libraryStatus === LIBRARY_STATUS.LOADING) return 'Loading projects…'
  if (store.libraryStatus === LIBRARY_STATUS.ERROR) return 'Projects unavailable'
  return 'No saved projects'
})

const filterAnnouncement = computed(() => {
  const query = searchQuery.value.trim()
  if (!query) return ''
  const matches = filteredProjects.value.length
  if (matches === 0) return `No matching projects for ${query}.`
  return `${matches} of ${store.projects.length} ${store.projects.length === 1 ? 'project' : 'projects'} match ${query}.`
})

const loadErrorMessage = computed(() =>
  store.libraryError
    ? 'RiffTrace couldn\'t read your projects from this computer. Try again. If it keeps happening, restart RiffTrace.'
    : undefined,
)

function focusRetryButton(): void {
  const element = retryButton.value?.$el
  if (element instanceof HTMLElement && element.isConnected) element.focus()
}

async function retryLoadProjects(): Promise<void> {
  if (isRetrying.value) return
  isRetrying.value = true
  try {
    await store.loadProjects()
  } finally {
    isRetrying.value = false
  }
  if (store.libraryStatus === LIBRARY_STATUS.ERROR) {
    await nextTick()
    focusRetryButton()
    return
  }
  emit('retry-succeeded', store.projects.length)
}

function clearSearch(): void {
  searchQuery.value = ''
  searchInput.value?.focus()
}

function handleSearchEscape(): void {
  if (searchQuery.value) {
    searchQuery.value = ''
    searchInput.value?.focus()
    return
  }
  searchInput.value?.blur()
}

function focusSearch(): void {
  if (!hasSearch.value) return
  searchInput.value?.focus()
  searchInput.value?.select()
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(
    target.closest('input, textarea, select, [contenteditable="true"]'),
  )
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
  const isSearchShortcut = (event.metaKey || event.ctrlKey)
    && event.key.toLowerCase() === 'k'
  const isSlashShortcut = event.key === '/'
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
    && !isTypingTarget(event.target)
  if (!isSearchShortcut && !isSlashShortcut) return
  if (!hasSearch.value) return
  event.preventDefault()
  focusSearch()
}

onMounted(() => window.addEventListener('keydown', handleGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleGlobalKeydown))

function openRename(project: PracticeProjectSummary, returnFocus: HTMLElement | null = null): void {
  renameReturnFocus.value = returnFocus
  renameTarget.value = project
  isRenameOpen.value = true
}

function openDelete(project: PracticeProjectSummary, returnFocus: HTMLElement | null = null): void {
  deleteReturnFocus.value = returnFocus
  deleteTarget.value = project
  isDeleteOpen.value = true
}
</script>

<template>
  <section class="rt-lib-projects min-w-0" aria-labelledby="projects-heading">
    <div class="rt-lib-projects__head">
      <div class="min-w-0">
        <h2
          id="projects-heading"
          class="text-display font-semibold tracking-[-0.03em] text-text-primary"
          tabindex="-1"
        >
          Projects
        </h2>
        <p
          v-if="store.libraryStatus === LIBRARY_STATUS.READY"
          class="rt-lib-count mt-1.5"
          data-testid="library-saved-count"
        >
          {{ projectCountLabel }}
        </p>
        <p
          v-else
          class="rt-lib-count mt-1.5"
          data-testid="library-saved-count"
        >
          {{ statusSubline }}
        </p>
        <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {{ filterAnnouncement }}
        </p>
      </div>

      <div v-if="hasSearch" class="rt-lib-search relative min-w-0">
        <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon :icon="Search" :size="16" />
        </span>
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="text"
          inputmode="search"
          enterkeyhint="search"
          placeholder="Search projects…"
          aria-label="Search projects"
          aria-keyshortcuts="/ Control+K Meta+K"
          class="h-8 w-full min-w-0 rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default pl-8 pr-8 text-ui text-text-primary placeholder:text-text-muted transition-colors focus:border-accent"
          data-testid="project-search"
          @keydown.escape.prevent="handleSearchEscape"
        >
        <button
          v-if="searchQuery"
          type="button"
          class="rt-lib-search__clear absolute right-0 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-sunken hover:text-text-primary"
          aria-label="Clear search field"
          data-testid="search-clear"
          @click="clearSearch()"
        >
          <Icon :icon="X" :size="16" />
        </button>
        <kbd
          v-else
          class="rt-kbd rt-lib-search__kbd pointer-events-none absolute right-1.5 top-1/2 hidden -translate-y-1/2 sm:inline-flex"
          aria-hidden="true"
        >
          /
        </kbd>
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
      :message="loadErrorMessage"
      tone="error"
    >
      <Button
        ref="retryButton"
        variant="primary"
        size="sm"
        :loading="isRetrying"
        @click="retryLoadProjects()"
      >
        <Icon :icon="RefreshCw" :size="16" />
        Retry
      </Button>
    </ErrorBanner>

    <EmptyState
      v-else-if="store.libraryStatus === LIBRARY_STATUS.EMPTY"
      :icon="FolderOpen"
      title="No projects yet"
      description="Create your first practice project from a recorded riff and a tab."
    />

    <template v-else>
      <div
        v-if="filteredProjects.length > 0"
        class="rt-project-list__head"
        data-testid="project-list-head"
        aria-hidden="true"
      >
        <span>Duration</span>
        <span>Measures</span>
        <span>Tuning</span>
        <span>Notes</span>
      </div>
      <ul
        v-if="filteredProjects.length > 0"
        class="rt-project-list flex min-w-0 flex-col"
        data-testid="project-list"
      >
        <ProjectCard
          v-for="(entry, displayIndex) in filteredProjects"
          :key="entry.project.id"
          :project="entry.project"
          :index="entry.channelIndex"
          :row-index="displayIndex"
          @rename="openRename"
          @delete="openDelete"
        />
      </ul>
      <EmptyState
        v-else
        :icon="SearchX"
        title="No matching projects"
        :description="`Nothing matches “${searchQuery.trim()}”. Search checks project name, audio file name, tab title, tuning, and format.`"
      >
        <Button variant="secondary" size="sm" @click="clearSearch()">Clear search</Button>
      </EmptyState>
    </template>

    <RenameProjectDialog
      :is-open="isRenameOpen"
      :project="renameTarget"
      :return-focus="renameReturnFocus"
      @update:open="isRenameOpen = $event"
    />
    <DeleteProjectDialog
      :is-open="isDeleteOpen"
      :project="deleteTarget"
      :return-focus="deleteReturnFocus"
      @update:open="isDeleteOpen = $event"
    />
  </section>
</template>
