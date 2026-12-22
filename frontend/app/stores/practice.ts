import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES, NETWORK_ERROR_STATUS, THEME_STORAGE_KEY, THEMES, type Theme } from '~/lib/constants'
import {
  createPracticeProject,
  deletePracticeProject,
  fetchPracticeProject,
  fetchPracticeProjects,
  renamePracticeProject,
  type CreatePracticeProjectInput,
} from '~/lib/practice-api'
import type { PracticeProject, PracticeProjectSummary } from '~/lib/practice-schemas'

export const VIEWS = {
  LIBRARY: 'library',
  PROJECT: 'project',
} as const

type PracticeView = (typeof VIEWS)[keyof typeof VIEWS]

export const LIBRARY_STATUS = {
  LOADING: 'loading',
  READY: 'ready',
  EMPTY: 'empty',
  ERROR: 'error',
} as const

type LibraryStatus = (typeof LIBRARY_STATUS)[keyof typeof LIBRARY_STATUS]

export const PROJECT_STATUS = {
  IDLE: 'idle',
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
} as const

type ProjectStatus = (typeof PROJECT_STATUS)[keyof typeof PROJECT_STATUS]

function toApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error
  return new ApiRequestError(
    NETWORK_ERROR_STATUS,
    ERROR_CODES.INTERNAL_ERROR,
    'Something went wrong. Please try again.',
  )
}

const NARROW_BREAKPOINT_QUERY = '(min-width: 1280px)'

export const usePracticeStore = defineStore('practice', () => {
  const apiBase = (useRuntimeConfig().public.apiBase as string).replace(/\/$/, '')

  const view = ref<PracticeView>(VIEWS.LIBRARY)
  const theme = ref<Theme>(THEMES.DARK)
  const isStudioInspectorOpen = ref<boolean | null>(null)
  const projects = ref<PracticeProjectSummary[]>([])
  const libraryStatus = ref<LibraryStatus>(LIBRARY_STATUS.LOADING)
  const libraryError = ref<ApiRequestError | null>(null)
  const activeProjectId = ref<string | null>(null)
  const activeProject = ref<PracticeProject | null>(null)
  const activeStatus = ref<ProjectStatus>(PROJECT_STATUS.IDLE)
  const activeError = ref<ApiRequestError | null>(null)

  function applyTheme(nextTheme: Theme): void {
    theme.value = nextTheme
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', nextTheme)
    }
  }

  function initTheme(): void {
    if (typeof window === 'undefined') return
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    applyTheme(stored === THEMES.LIGHT ? THEMES.LIGHT : THEMES.DARK)
  }

  function toggleTheme(): void {
    const nextTheme = theme.value === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK
    applyTheme(nextTheme)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    }
  }

  function ensureStudioInspectorDefault(): void {
    if (isStudioInspectorOpen.value !== null) return
    if (typeof window === 'undefined') {
      isStudioInspectorOpen.value = true
      return
    }
    isStudioInspectorOpen.value = window.matchMedia(NARROW_BREAKPOINT_QUERY).matches
  }

  function setStudioInspectorOpen(isOpen: boolean): void {
    isStudioInspectorOpen.value = isOpen
  }

  async function loadProjects(): Promise<void> {
    libraryStatus.value = LIBRARY_STATUS.LOADING
    libraryError.value = null
    try {
      const result = await fetchPracticeProjects(apiBase)
      projects.value = result
      libraryStatus.value = result.length > 0 ? LIBRARY_STATUS.READY : LIBRARY_STATUS.EMPTY
    } catch (error) {
      libraryError.value = toApiError(error)
      libraryStatus.value = LIBRARY_STATUS.ERROR
    }
  }

  async function fetchActiveProject(projectId: string): Promise<void> {
    activeStatus.value = PROJECT_STATUS.LOADING
    activeError.value = null
    try {
      const project = await fetchPracticeProject(apiBase, projectId)
      if (activeProjectId.value !== projectId) return
      activeProject.value = project
      activeStatus.value = PROJECT_STATUS.READY
    } catch (error) {
      if (activeProjectId.value !== projectId) return
      activeProject.value = null
      activeError.value = toApiError(error)
      activeStatus.value = PROJECT_STATUS.ERROR
    }
  }

  function openProject(projectId: string): void {
    ensureStudioInspectorDefault()
    view.value = VIEWS.PROJECT
    activeProjectId.value = projectId
    activeProject.value = null
    void fetchActiveProject(projectId)
  }

  function retryActiveProject(): void {
    if (activeProjectId.value) {
      void fetchActiveProject(activeProjectId.value)
    }
  }

  function goToLibrary(): void {
    view.value = VIEWS.LIBRARY
    activeProjectId.value = null
    activeProject.value = null
    activeStatus.value = PROJECT_STATUS.IDLE
    activeError.value = null
    void loadProjects()
  }

  async function renameProject(projectId: string, name: string): Promise<void> {
    const updated = await renamePracticeProject(apiBase, projectId, name)
    if (activeProjectId.value === updated.id) {
      activeProject.value = updated
    }
    await loadProjects()
  }

  async function deleteProject(projectId: string): Promise<void> {
    await deletePracticeProject(apiBase, projectId)
    if (activeProjectId.value === projectId) {
      view.value = VIEWS.LIBRARY
      activeProjectId.value = null
      activeProject.value = null
      activeStatus.value = PROJECT_STATUS.IDLE
    }
    await loadProjects()
  }

  async function createProject(input: CreatePracticeProjectInput): Promise<PracticeProject> {
    const created = await createPracticeProject(apiBase, input)
    await loadProjects()
    return created
  }

  return {
    apiBase,
    view,
    theme,
    isStudioInspectorOpen,
    projects,
    libraryStatus,
    libraryError,
    activeProjectId,
    activeProject,
    activeStatus,
    activeError,
    initTheme,
    toggleTheme,
    ensureStudioInspectorDefault,
    setStudioInspectorOpen,
    loadProjects,
    openProject,
    retryActiveProject,
    goToLibrary,
    renameProject,
    deleteProject,
    createProject,
  }
})
