import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  analyzeProject as analyzeProjectRequest,
  ApiRequestError,
  createNote,
  createProject,
  deleteNote as deleteNoteRequest,
  deleteProject as deleteProjectRequest,
  downloadProjectExport as downloadProjectExportRequest,
  fetchProject,
  fetchProjects,
  quantizeProject as quantizeProjectRequest,
  restoreProject as restoreProjectRequest,
  updateNote as updateNoteRequest,
  updateProjectSettings,
  updateProjectTitle,
  updateProjectTuning,
  type AnalysisSettingsUpdate,
  type AnalyzeProjectInput,
  type NoteCreateInput,
  type NoteUpdateInput,
  type ProjectExportDownload,
  type TuningChangeInput,
} from '~/lib/api'
import type { ProjectExportFormat } from '~/lib/exports'
import {
  ERROR_CODES,
  HTTP_STATUS,
  NETWORK_ERROR_STATUS,
  THEME_STORAGE_KEY,
  THEMES,
  type Theme,
} from '~/lib/constants'
import { projectToSummary } from '~/lib/project'
import type {
  Project,
  ProjectSummary,
  QuantizationSettings,
  TimeSignature,
} from '~/lib/schemas'
import type { LoopRegion } from '~/lib/transport'
import { validateAudioUpload } from '~/lib/upload'
import { useTransportStore } from '~/stores/transport'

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

const UPLOAD_PROGRESS_COMPLETE_PERCENT = 100
const HISTORY_LIMIT = 50
const HISTORY_COALESCE_WINDOW_MS = 1000
const INVALID_RESTORE_MESSAGE = 'The restored project did not match the open project.'
const HISTORY_PROJECT_MISMATCH_MESSAGE = 'The Undo History does not match the open project.'
const INVALID_MUTATION_RESPONSE_MESSAGE = 'The server returned an invalid project response.'

interface TransportSnapshot {
  loopRegion: LoopRegion | null
  isLooping: boolean
  currentTimeMs: number
}

interface ProjectSnapshot {
  project: Project
  selectedNoteId: string | null
  transport: TransportSnapshot
}

interface HistoryEntry extends ProjectSnapshot {
  coalesceKey: string | null
  recordedAt: number
}

export const useStudioStore = defineStore('studio', () => {
  const config = useRuntimeConfig()
  const apiBase = String(config.public.apiBase).replace(/\/$/, '')
  const transport = useTransportStore()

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

  const uploadStatus = ref<UploadStatus>(UPLOAD_STATUS.IDLE)
  const uploadProgress = ref(0)
  const uploadFileName = ref('')
  const uploadError = ref<ApiRequestError | null>(null)
  const lastUploadFile = ref<File | null>(null)

  const undoStack = ref<HistoryEntry[]>([])
  const redoStack = ref<HistoryEntry[]>([])
  const isRestoring = ref(false)
  const historyError = ref<ApiRequestError | null>(null)
  let restoreSequence = 0

  const canUndo = computed(
    () =>
      !isRestoring.value &&
      activeStatus.value === LOAD_STATUS.READY &&
      activeProject.value !== null &&
      undoStack.value.length > 0,
  )
  const canRedo = computed(
    () =>
      !isRestoring.value &&
      activeStatus.value === LOAD_STATUS.READY &&
      activeProject.value !== null &&
      redoStack.value.length > 0,
  )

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

  function hasActiveNote(noteId: string | null): boolean {
    return (
      noteId !== null &&
      (activeProject.value?.notes.some((note) => note.id === noteId) ?? false)
    )
  }

  function selectNote(noteId: string | null): void {
    selectedNoteId.value = hasActiveNote(noteId) ? noteId : null
  }

  function syncSelectedNote(): void {
    if (!hasActiveNote(selectedNoteId.value)) selectedNoteId.value = null
  }

  function openProject(projectId: string): void {
    clearHistory()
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

  function applyUpdatedProject(updated: Project): void {
    if (projects.value.some((project) => project.id === updated.id)) {
      const summary = projectToSummary(updated)
      projects.value = sortByUpdatedAt(
        projects.value.map((project) => (project.id === updated.id ? summary : project)),
      )
    }
    if (activeProjectId.value === updated.id) {
      activeProject.value = updated
      syncSelectedNote()
    }
  }

  function cloneProject(project: Project): Project {
    return JSON.parse(JSON.stringify(project)) as Project
  }

  function captureSnapshot(projectId: string): ProjectSnapshot | null {
    const project = activeProject.value
    if (!project || project.id !== projectId) return null
    return {
      project: cloneProject(project),
      selectedNoteId: selectedNoteId.value,
      transport: {
        loopRegion: transport.loopRegion ? { ...transport.loopRegion } : null,
        isLooping: transport.isLooping,
        currentTimeMs: transport.currentTimeMs,
      },
    }
  }

  function restoreTransportSnapshot(snapshot: TransportSnapshot): void {
    if (snapshot.loopRegion) {
      transport.setLoopRegion(snapshot.loopRegion.startMs, snapshot.loopRegion.endMs)
      transport.setLooping(snapshot.isLooping)
    } else {
      transport.clearLoopRegion()
    }
    transport.seekToMs(snapshot.currentTimeMs)
  }

  function pushHistoryEntry(stack: HistoryEntry[], entry: HistoryEntry): void {
    stack.push(entry)
    if (stack.length > HISTORY_LIMIT) {
      stack.splice(0, stack.length - HISTORY_LIMIT)
    }
  }

  function recordHistorySnapshot(
    before: ProjectSnapshot | null,
    coalesceKey: string | null,
  ): void {
    if (!before || activeProjectId.value !== before.project.id) return
    const now = Date.now()
    const lastEntry = undoStack.value[undoStack.value.length - 1]
    if (
      coalesceKey !== null &&
      lastEntry &&
      lastEntry.coalesceKey === coalesceKey &&
      now - lastEntry.recordedAt <= HISTORY_COALESCE_WINDOW_MS
    ) {
      lastEntry.recordedAt = now
    } else {
      pushHistoryEntry(undoStack.value, { ...before, coalesceKey, recordedAt: now })
    }
    redoStack.value = []
    historyError.value = null
  }

  function clearHistory(): void {
    restoreSequence += 1
    undoStack.value = []
    redoStack.value = []
    historyError.value = null
    isRestoring.value = false
  }

  function clearHistoryError(): void {
    historyError.value = null
  }

  function requireActiveProjectId(): string {
    const projectId = activeProject.value?.id ?? activeProjectId.value
    if (!projectId) throw new Error('Open a project before editing notes.')
    return projectId
  }

  function finalizeProjectMutation(
    projectId: string,
    before: ProjectSnapshot | null,
    updated: Project,
    coalesceKey: string | null,
  ): void {
    if (updated.id !== projectId) {
      throw new ApiRequestError(
        HTTP_STATUS.INTERNAL_SERVER_ERROR,
        ERROR_CODES.INTERNAL_ERROR,
        INVALID_MUTATION_RESPONSE_MESSAGE,
      )
    }
    if (activeProjectId.value === projectId) {
      recordHistorySnapshot(before, coalesceKey)
    }
    applyUpdatedProject(updated)
  }

  async function applyProjectMutation<T extends Project>(
    mutate: (projectId: string) => Promise<T>,
    coalesceKey: string | null,
  ): Promise<T> {
    const projectId = requireActiveProjectId()
    const before = captureSnapshot(projectId)
    const updated = await mutate(projectId)
    finalizeProjectMutation(projectId, before, updated, coalesceKey)
    return updated
  }

  async function renameProject(projectId: string, title: string): Promise<Project> {
    const before =
      activeProjectId.value === projectId ? captureSnapshot(projectId) : null
    const updated = await updateProjectTitle(apiBase, projectId, title)
    finalizeProjectMutation(projectId, before, updated, 'title')
    return updated
  }

  async function changeTuning(input: TuningChangeInput): Promise<Project> {
    return applyProjectMutation(
      (projectId) => updateProjectTuning(apiBase, projectId, input),
      'tuning',
    )
  }

  async function changeTempo(bpm: number): Promise<Project> {
    return applyProjectMutation(
      (projectId) =>
        updateProjectSettings(apiBase, projectId, {
          tempo: { bpm, source: 'manual' },
        }),
      'tempo',
    )
  }

  async function changeTimeSignature(timeSignature: TimeSignature): Promise<Project> {
    return applyProjectMutation(
      (projectId) => updateProjectSettings(apiBase, projectId, { timeSignature }),
      'time-signature',
    )
  }

  async function changeQuantization(quantization: QuantizationSettings): Promise<Project> {
    return applyProjectMutation(
      (projectId) => updateProjectSettings(apiBase, projectId, { quantization }),
      'quantization-settings',
    )
  }

  async function quantizeProject(quantization: QuantizationSettings): Promise<Project> {
    return applyProjectMutation(
      (projectId) => quantizeProjectRequest(apiBase, projectId, quantization),
      'quantization-action',
    )
  }

  async function updateAnalysisSettings(analysis: AnalysisSettingsUpdate): Promise<Project> {
    return applyProjectMutation(
      (projectId) => updateProjectSettings(apiBase, projectId, { analysis }),
      'analysis-settings',
    )
  }

  async function rerunAnalysis(input: AnalyzeProjectInput = {}): Promise<Project> {
    return applyProjectMutation(
      (projectId) => analyzeProjectRequest(apiBase, projectId, input),
      'analysis-rerun',
    )
  }

  async function addNote(input: NoteCreateInput): Promise<void> {
    const projectId = requireActiveProjectId()
    const before = captureSnapshot(projectId)
    const previousIds = new Set(activeProject.value?.notes.map((note) => note.id) ?? [])
    const updated = await createNote(apiBase, projectId, input)
    finalizeProjectMutation(projectId, before, updated, null)
    if (activeProjectId.value !== projectId) return
    const created = updated.notes.find((note) => !previousIds.has(note.id))
    if (created) selectedNoteId.value = created.id
  }

  async function updateNote(noteId: string, input: NoteUpdateInput): Promise<void> {
    await applyProjectMutation(
      (projectId) => updateNoteRequest(apiBase, projectId, noteId, input),
      `note:${noteId}`,
    )
  }

  async function deleteNote(noteId: string): Promise<void> {
    await applyProjectMutation(
      (projectId) => deleteNoteRequest(apiBase, projectId, noteId),
      `delete-note:${noteId}`,
    )
  }

  async function restoreFromHistory(direction: 'undo' | 'redo'): Promise<void> {
    if (isRestoring.value) return
    const currentProject = activeProject.value
    if (!currentProject) return
    const sourceStack = direction === 'undo' ? undoStack.value : redoStack.value
    const destinationStack = direction === 'undo' ? redoStack.value : undoStack.value
    const target = sourceStack[sourceStack.length - 1]
    if (!target) return
    if (
      target.project.id !== currentProject.id ||
      target.project.id !== activeProjectId.value
    ) {
      historyError.value = new ApiRequestError(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        ERROR_CODES.VALIDATION_ERROR,
        HISTORY_PROJECT_MISMATCH_MESSAGE,
      )
      throw historyError.value
    }
    const currentSnapshot = captureSnapshot(currentProject.id)
    if (!currentSnapshot) return

    const requestProjectId = currentProject.id
    const token = ++restoreSequence
    isRestoring.value = true
    historyError.value = null
    try {
      const restored = await restoreProjectRequest(
        apiBase,
        requestProjectId,
        target.project,
      )
      if (
        token !== restoreSequence ||
        activeProjectId.value !== requestProjectId ||
        activeProject.value?.id !== requestProjectId
      ) {
        return
      }
      if (restored.id !== requestProjectId) {
        throw new ApiRequestError(
          HTTP_STATUS.INTERNAL_SERVER_ERROR,
          ERROR_CODES.INTERNAL_ERROR,
          INVALID_RESTORE_MESSAGE,
        )
      }
      sourceStack.pop()
      pushHistoryEntry(destinationStack, {
        ...currentSnapshot,
        coalesceKey: null,
        recordedAt: Date.now(),
      })
      const lastUndo = undoStack.value[undoStack.value.length - 1]
      if (lastUndo) lastUndo.coalesceKey = null
      applyUpdatedProject(restored)
      selectedNoteId.value = hasActiveNote(target.selectedNoteId)
        ? target.selectedNoteId
        : null
      restoreTransportSnapshot(target.transport)
    } catch (error) {
      const apiError = toApiError(error)
      if (
        token !== restoreSequence ||
        activeProjectId.value !== requestProjectId ||
        activeProject.value?.id !== requestProjectId
      ) {
        return
      }
      historyError.value = apiError
      throw apiError
    } finally {
      if (token === restoreSequence) isRestoring.value = false
    }
  }

  async function undo(): Promise<void> {
    await restoreFromHistory('undo')
  }

  async function redo(): Promise<void> {
    await restoreFromHistory('redo')
  }

  function clearActiveProject(): void {
    clearHistory()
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
          if (
            percent >= UPLOAD_PROGRESS_COMPLETE_PERCENT &&
            uploadStatus.value === UPLOAD_STATUS.UPLOADING
          ) {
            uploadStatus.value = UPLOAD_STATUS.ANALYZING
          }
        },
      })
      uploadStatus.value = UPLOAD_STATUS.IDLE
      uploadProgress.value = UPLOAD_PROGRESS_COMPLETE_PERCENT
      clearHistory()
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

  async function exportProject(format: ProjectExportFormat): Promise<ProjectExportDownload> {
    const projectId = requireActiveProjectId()
    return downloadProjectExportRequest(apiBase, projectId, format)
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
    uploadStatus,
    uploadProgress,
    uploadFileName,
    uploadError,
    isUploading,
    undoStack,
    redoStack,
    isRestoring,
    historyError,
    canUndo,
    canRedo,
    initTheme,
    toggleTheme,
    loadProjects,
    openProject,
    selectNote,
    retryActiveProject,
    renameProject,
    changeTuning,
    changeTempo,
    changeTimeSignature,
    changeQuantization,
    quantizeProject,
    updateAnalysisSettings,
    rerunAnalysis,
    addNote,
    updateNote,
    deleteNote,
    undo,
    redo,
    clearHistoryError,
    deleteProject,
    goToLibrary,
    uploadFile,
    retryUpload,
    exportProject,
  }
})
