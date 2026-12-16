import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  ApiRequestError,
  createProject,
  deleteProject as deleteProjectRequest,
  fetchProject,
  fetchProjects,
  updateProjectTitle,
} from '~/lib/api'
import {
  ERROR_CODES,
  NETWORK_ERROR_STATUS,
  THEME_STORAGE_KEY,
  THEMES,
  type Theme,
} from '~/lib/constants'
import { projectToSummary } from '~/lib/project'
import type { Project, ProjectSummary } from '~/lib/schemas'
import { validateAudioUpload } from '~/lib/upload'

const VIEWS = { LIBRARY: 'library', EDITOR: 'editor' } as const
type View = (typeof VIEWS)[keyof typeof VIEWS]
const LIBRARY_STATUS = { LOADING: 'loading', READY: 'ready', EMPTY: 'empty', ERROR: 'error' } as const
type LibraryStatus = (typeof LIBRARY_STATUS)[keyof typeof LIBRARY_STATUS]
const LOAD_STATUS = { IDLE: 'idle', LOADING: 'loading', READY: 'ready', ERROR: 'error' } as const
type LoadStatus = (typeof LOAD_STATUS)[keyof typeof LOAD_STATUS]
const UPLOAD_STATUS = { IDLE: 'idle', UPLOADING: 'uploading', ANALYZING: 'analyzing', FAILED: 'failed' } as const
type UploadStatus = (typeof UPLOAD_STATUS)[keyof typeof UPLOAD_STATUS]

function sortByUpdatedAt(projects: ProjectSummary[]): ProjectSummary[] {
  return [...projects].sort((a, b) => {
    const timeDifference = Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    return timeDifference !== 0 ? timeDifference : b.id.localeCompare(a.id)
  })
}

function toApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error
  return new ApiRequestError(
    NETWORK_ERROR_STATUS,
    ERROR_CODES.INTERNAL_ERROR,
    error instanceof Error ? error.message : 'An unexpected error occurred.',
  )
}

export const useStudioStore = defineStore('studio', () => {
  const config = useRuntimeConfig()
  const apiBase = String(config.public.apiBase).replace(/\/$/, '')

  const view = ref<View>(VIEWS.LIBRARY)
  const theme = ref<Theme>(THEMES.DARK)

  const projects = ref<ProjectSummary[]>([])
  const libraryStatus = ref<LibraryStatus>(LIBRARY_STATUS.LOADING)
  const libraryError = ref<ApiRequestError | null>(null)

  const activeProjectId = ref<string | null>(null)
  const activeProject = ref<Project | null>(null)
  const activeStatus = ref<LoadStatus>(LOAD_STATUS.IDLE)
  const activeError = ref<ApiRequestError | null>(null)
  const selectedNoteId = ref<string | null>(null)
  const selectedNote = computed(() => {
    const noteId = selectedNoteId.value
    if (!noteId) return null
    return activeProject.value?.notes.find((note) => note.id === noteId) ?? null
  })

  const uploadStatus = ref<UploadStatus>(UPLOAD_STATUS.IDLE)
  const uploadProgress = ref(0)
  const uploadFileName = ref('')
  const uploadError = ref<ApiRequestError | null>(null)
  const lastUploadFile = ref<File | null>(null)

  const isUploading = computed(
    () =>
      uploadStatus.value === UPLOAD_STATUS.UPLOADING ||
      uploadStatus.value === UPLOAD_STATUS.ANALYZING,
  )

  function applyTheme(nextTheme: Theme): void {
    theme.value = nextTheme
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', nextTheme)
    }
  }

  function initTheme(): void {
    if (typeof window === 'undefined') return
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === THEMES.LIGHT || stored === THEMES.DARK) {
      applyTheme(stored)
      return
    }
    const attribute = document.documentElement.getAttribute('data-theme')
    applyTheme(attribute === THEMES.LIGHT ? THEMES.LIGHT : THEMES.DARK)
  }

  function toggleTheme(): void {
    const nextTheme: Theme = theme.value === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK
    applyTheme(nextTheme)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    }
  }

  async function loadProjects(): Promise<void> {
    libraryStatus.value = LIBRARY_STATUS.LOADING
    libraryError.value = null
    try {
      const nextProjects = await fetchProjects(apiBase)
      projects.value = nextProjects
      libraryStatus.value = nextProjects.length === 0 ? LIBRARY_STATUS.EMPTY : LIBRARY_STATUS.READY
    } catch (error) {
      libraryError.value = toApiError(error)
      libraryStatus.value = LIBRARY_STATUS.ERROR
    }
  }

  async function fetchActiveProject(projectId: string): Promise<void> {
    activeStatus.value = LOAD_STATUS.LOADING
    activeError.value = null
    try {
      const project = await fetchProject(apiBase, projectId)
      if (activeProjectId.value !== projectId) return
      activeProject.value = project
      activeStatus.value = LOAD_STATUS.READY
      syncSelectedNote()
    } catch (error) {
      if (activeProjectId.value !== projectId) return
      activeProject.value = null
      selectedNoteId.value = null
      activeError.value = toApiError(error)
      activeStatus.value = LOAD_STATUS.ERROR
    }
  }

  function selectNote(noteId: string | null): void {
    if (noteId === null) {
      selectedNoteId.value = null
      return
    }
    const hasNote = activeProject.value?.notes.some((note) => note.id === noteId) ?? false
    selectedNoteId.value = hasNote ? noteId : null
  }

  function syncSelectedNote(): void {
    if (!selectedNoteId.value) return
    const hasNote = activeProject.value?.notes.some((note) => note.id === selectedNoteId.value)
    if (!hasNote) selectedNoteId.value = null
  }

  function openProject(projectId: string): void {
    view.value = VIEWS.EDITOR
    activeProjectId.value = projectId
    activeProject.value = null
    selectedNoteId.value = null
    void fetchActiveProject(projectId)
  }

  function retryActiveProject(): void {
    if (activeProjectId.value) {
      void fetchActiveProject(activeProjectId.value)
    }
  }

  async function renameProject(projectId: string, title: string): Promise<Project> {
    const updated = await updateProjectTitle(apiBase, projectId, title)
    if (projects.value.some((project) => project.id === projectId)) {
      const summary = projectToSummary(updated)
      projects.value = sortByUpdatedAt(
        projects.value.map((project) => (project.id === projectId ? summary : project)),
      )
    }
    if (activeProjectId.value === projectId) {
      activeProject.value = updated
      syncSelectedNote()
    }
    return updated
  }

  function clearActiveProject(): void {
    activeProjectId.value = null
    activeProject.value = null
    activeStatus.value = LOAD_STATUS.IDLE
    activeError.value = null
    selectedNoteId.value = null
  }

  async function deleteProject(projectId: string): Promise<void> {
    await deleteProjectRequest(apiBase, projectId)
    projects.value = projects.value.filter((project) => project.id !== projectId)
    libraryError.value = null
    libraryStatus.value = projects.value.length === 0 ? LIBRARY_STATUS.EMPTY : LIBRARY_STATUS.READY
    if (activeProjectId.value === projectId) {
      clearActiveProject()
      view.value = VIEWS.LIBRARY
    }
  }

  function goToLibrary(): void {
    view.value = VIEWS.LIBRARY
    clearActiveProject()
    void loadProjects()
  }

  async function uploadFile(file: File): Promise<void> {
    lastUploadFile.value = file
    uploadFileName.value = file.name
    uploadError.value = null
    uploadProgress.value = 0

    const validationError = validateAudioUpload(file)
    if (validationError) {
      uploadError.value = validationError
      uploadStatus.value = UPLOAD_STATUS.FAILED
      return
    }

    uploadStatus.value = UPLOAD_STATUS.UPLOADING
    try {
      const project = await createProject(apiBase, file, {
        onProgress: (percent) => {
          uploadProgress.value = percent
          if (percent >= 100 && uploadStatus.value === UPLOAD_STATUS.UPLOADING) {
            uploadStatus.value = UPLOAD_STATUS.ANALYZING
          }
        },
      })
      uploadStatus.value = UPLOAD_STATUS.IDLE
      uploadProgress.value = 100
      activeProjectId.value = project.id
      activeProject.value = project
      activeStatus.value = LOAD_STATUS.READY
      activeError.value = null
      selectedNoteId.value = null
      view.value = VIEWS.EDITOR
      void loadProjects()
    } catch (error) {
      uploadError.value = toApiError(error)
      uploadStatus.value = UPLOAD_STATUS.FAILED
    }
  }

  function retryUpload(): void {
    if (lastUploadFile.value) {
      void uploadFile(lastUploadFile.value)
    }
  }

  return {
    view,
    theme,
    projects,
    libraryStatus,
    libraryError,
    activeProjectId,
    activeProject,
    activeStatus,
    activeError,
    selectedNoteId,
    selectedNote,
    uploadStatus,
    uploadProgress,
    uploadFileName,
    uploadError,
    isUploading,
    initTheme,
    toggleTheme,
    loadProjects,
    openProject,
    selectNote,
    retryActiveProject,
    renameProject,
    deleteProject,
    goToLibrary,
    uploadFile,
    retryUpload,
  }
})
