import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiRequestError, createProject, fetchProject, fetchProjects } from '~/lib/api'
import type { Project, ProjectSummary } from '~/lib/schemas'

type Theme = 'dark' | 'light'
type View = 'library' | 'editor'
type LibraryStatus = 'loading' | 'ready' | 'empty' | 'error'
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'
type UploadStatus = 'idle' | 'uploading' | 'analyzing' | 'failed'

const THEME_STORAGE_KEY = 'rifftrace-theme'

function toApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error
  return new ApiRequestError(
    0,
    'INTERNAL_ERROR',
    error instanceof Error ? error.message : 'An unexpected error occurred.',
  )
}

export const useStudioStore = defineStore('studio', () => {
  const config = useRuntimeConfig()
  const apiBase = String(config.public.apiBase).replace(/\/$/, '')

  const view = ref<View>('library')
  const theme = ref<Theme>('dark')

  const projects = ref<ProjectSummary[]>([])
  const libraryStatus = ref<LibraryStatus>('loading')
  const libraryError = ref<ApiRequestError | null>(null)

  const activeProjectId = ref<string | null>(null)
  const activeProject = ref<Project | null>(null)
  const activeStatus = ref<LoadStatus>('idle')
  const activeError = ref<ApiRequestError | null>(null)

  const uploadStatus = ref<UploadStatus>('idle')
  const uploadProgress = ref(0)
  const uploadFileName = ref('')
  const uploadError = ref<ApiRequestError | null>(null)
  const lastUploadFile = ref<File | null>(null)

  const isUploading = computed(
    () => uploadStatus.value === 'uploading' || uploadStatus.value === 'analyzing',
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
    if (stored === 'light' || stored === 'dark') {
      applyTheme(stored)
      return
    }
    const attribute = document.documentElement.getAttribute('data-theme')
    applyTheme(attribute === 'light' ? 'light' : 'dark')
  }

  function toggleTheme(): void {
    const nextTheme: Theme = theme.value === 'dark' ? 'light' : 'dark'
    applyTheme(nextTheme)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    }
  }

  async function loadProjects(): Promise<void> {
    libraryStatus.value = 'loading'
    libraryError.value = null
    try {
      const nextProjects = await fetchProjects(apiBase)
      projects.value = nextProjects
      libraryStatus.value = nextProjects.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      libraryError.value = toApiError(error)
      libraryStatus.value = 'error'
    }
  }

  async function fetchActiveProject(projectId: string): Promise<void> {
    activeStatus.value = 'loading'
    activeError.value = null
    try {
      const project = await fetchProject(apiBase, projectId)
      if (activeProjectId.value !== projectId) return
      activeProject.value = project
      activeStatus.value = 'ready'
    } catch (error) {
      if (activeProjectId.value !== projectId) return
      activeProject.value = null
      activeError.value = toApiError(error)
      activeStatus.value = 'error'
    }
  }

  function openProject(projectId: string): void {
    view.value = 'editor'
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
    view.value = 'library'
    activeProjectId.value = null
    activeProject.value = null
    activeStatus.value = 'idle'
    activeError.value = null
    void loadProjects()
  }

  async function uploadFile(file: File): Promise<void> {
    lastUploadFile.value = file
    uploadFileName.value = file.name
    uploadError.value = null
    uploadProgress.value = 0
    uploadStatus.value = 'uploading'

    try {
      const project = await createProject(apiBase, file, {
        onProgress: (percent) => {
          uploadProgress.value = percent
          if (percent >= 100 && uploadStatus.value === 'uploading') {
            uploadStatus.value = 'analyzing'
          }
        },
      })
      uploadStatus.value = 'idle'
      uploadProgress.value = 100
      activeProjectId.value = project.id
      activeProject.value = project
      activeStatus.value = 'ready'
      activeError.value = null
      view.value = 'editor'
      void loadProjects()
    } catch (error) {
      uploadError.value = toApiError(error)
      uploadStatus.value = 'failed'
    }
  }

  function retryUpload(): void {
    if (lastUploadFile.value) {
      void uploadFile(lastUploadFile.value)
    }
  }

  function clearUploadFeedback(): void {
    if (isUploading.value) return
    uploadStatus.value = 'idle'
    uploadProgress.value = 0
    uploadFileName.value = ''
    uploadError.value = null
    lastUploadFile.value = null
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
    uploadStatus,
    uploadProgress,
    uploadFileName,
    uploadError,
    isUploading,
    initTheme,
    toggleTheme,
    loadProjects,
    openProject,
    retryActiveProject,
    goToLibrary,
    uploadFile,
    retryUpload,
    clearUploadFeedback,
  }
})
