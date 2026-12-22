import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiRequestError } from '~/lib/api'
import {
  ERROR_CODES,
  HTTP_STATUS,
  NETWORK_ERROR_STATUS,
  STUDIO_INSPECTOR_DOCK_QUERY,
  THEME_STORAGE_KEY,
  THEMES,
  type Theme,
} from '~/lib/constants'
import {
  createPracticeProject,
  deletePracticeProject,
  fetchPracticeProject,
  fetchPracticeProjects,
  renamePracticeProject,
  replacePracticeSourceAudio,
  replacePracticeTab,
  updatePracticeAlignment,
  type CreatePracticeProjectInput,
  type ReplacePracticeTabInput,
} from '~/lib/practice-api'
import type {
  PracticeAlignment,
  PracticeProject,
  PracticeProjectSummary,
  PracticeRational,
} from '~/lib/practice-schemas'
import { rationalToNumber } from '~/lib/practice-rational'
import {
  alignmentsEqual,
  cloneAlignment,
  createProvisionalAlignment,
  nudgeTempoScale,
  offsetAlignment,
  pinAlignment,
  projectWithAlignment,
  resetAlignmentCandidate,
  type AlignmentMutationResult,
} from '~/lib/sync-alignment'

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

export type PendingLeaveAction =
  | { type: 'library' }
  | { type: 'open-project'; projectId: string }

export type ReplacementKind = 'audio' | 'tab'

const DIRTY_ALIGNMENT_REPLACEMENT_MESSAGE =
  'Save or discard unsaved Sync Map edits before replacing project files.'

function toApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error
  return new ApiRequestError(
    NETWORK_ERROR_STATUS,
    ERROR_CODES.INTERNAL_ERROR,
    'Something went wrong. Please try again.',
  )
}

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

  const alignmentDraft = ref<PracticeAlignment | null>(null)
  const alignmentEditError = ref<string | null>(null)
  const alignmentSaveError = ref<ApiRequestError | null>(null)
  const isSavingAlignment = ref(false)
  const isSyncMode = ref(false)
  const isResetAlignmentConfirmOpen = ref(false)
  const pendingLeaveAction = ref<PendingLeaveAction | null>(null)
  const activeReplacementKind = ref<ReplacementKind | null>(null)
  const pendingReplacementKind = ref<ReplacementKind | null>(null)
  const isReplacingFile = ref(false)
  const sourceAudioGeneration = ref(0)

  const isAlignmentDirty = computed(() => {
    const saved = activeProject.value?.alignment
    const draft = alignmentDraft.value
    if (!saved || !draft) return false
    return !alignmentsEqual(saved, draft)
  })

  const displayedProject = computed<PracticeProject | null>(() => {
    const project = activeProject.value
    if (!project) return null
    if (!alignmentDraft.value) return project
    return projectWithAlignment(project, alignmentDraft.value)
  })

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
    isStudioInspectorOpen.value = window.matchMedia(STUDIO_INSPECTOR_DOCK_QUERY).matches
  }

  function setStudioInspectorOpen(isOpen: boolean): void {
    isStudioInspectorOpen.value = isOpen
  }

  function initializeAlignmentSession(project: PracticeProject | null): void {
    alignmentDraft.value = project ? cloneAlignment(project.alignment) : null
    alignmentEditError.value = null
    alignmentSaveError.value = null
    isSavingAlignment.value = false
    isSyncMode.value = false
    isResetAlignmentConfirmOpen.value = false
    activeReplacementKind.value = null
    pendingReplacementKind.value = null
    isReplacingFile.value = false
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
      initializeAlignmentSession(project)
      activeStatus.value = PROJECT_STATUS.READY
    } catch (error) {
      if (activeProjectId.value !== projectId) return
      activeProject.value = null
      initializeAlignmentSession(null)
      activeError.value = toApiError(error)
      activeStatus.value = PROJECT_STATUS.ERROR
    }
  }

  function performOpenProject(projectId: string): void {
    ensureStudioInspectorDefault()
    view.value = VIEWS.PROJECT
    activeProjectId.value = projectId
    activeProject.value = null
    initializeAlignmentSession(null)
    void fetchActiveProject(projectId)
  }

  function openProject(projectId: string): void {
    if (view.value === VIEWS.PROJECT && activeProjectId.value === projectId) return
    if (view.value === VIEWS.PROJECT && isAlignmentDirty.value) {
      pendingLeaveAction.value = { type: 'open-project', projectId }
      return
    }
    performOpenProject(projectId)
  }

  function retryActiveProject(): void {
    if (activeProjectId.value) {
      void fetchActiveProject(activeProjectId.value)
    }
  }

  function performGoToLibrary(): void {
    initializeAlignmentSession(null)
    view.value = VIEWS.LIBRARY
    activeProjectId.value = null
    activeProject.value = null
    activeStatus.value = PROJECT_STATUS.IDLE
    activeError.value = null
    void loadProjects()
  }

  function goToLibrary(): void {
    if (view.value === VIEWS.PROJECT && isAlignmentDirty.value) {
      pendingLeaveAction.value = { type: 'library' }
      return
    }
    performGoToLibrary()
  }

  function cancelPendingLeave(): void {
    pendingLeaveAction.value = null
  }

  function confirmPendingLeave(): void {
    const action = pendingLeaveAction.value
    pendingLeaveAction.value = null
    if (!action) return
    if (action.type === 'library') performGoToLibrary()
    else performOpenProject(action.projectId)
  }

  function currentAlignmentDraft(): PracticeAlignment | null {
    if (!alignmentDraft.value && activeProject.value) {
      alignmentDraft.value = cloneAlignment(activeProject.value.alignment)
    }
    return alignmentDraft.value
  }

  function applyAlignmentMutation(result: AlignmentMutationResult): boolean {
    if (!result.ok) {
      alignmentEditError.value = result.error
      return false
    }
    alignmentDraft.value = result.alignment
    alignmentEditError.value = null
    return true
  }

  function pinAlignmentAt(beat: number, sourceSeconds: number): boolean {
    const project = activeProject.value
    const draft = currentAlignmentDraft()
    if (!project || !draft) return false
    return applyAlignmentMutation(pinAlignment(project, draft, beat, sourceSeconds))
  }

  function pinMeasureOne(sourceSeconds: number): boolean {
    const measure = activeProject.value?.importedTab.measures[0]
    const beat = measure ? rationalToNumber(measure.startBeat) : 0
    return pinAlignmentAt(beat, sourceSeconds)
  }

  function pinSelectedBeat(scoreBeat: number, sourceSeconds: number): boolean {
    return pinAlignmentAt(scoreBeat, sourceSeconds)
  }

  function nudgeAlignmentOffset(deltaSeconds: number): boolean {
    const project = activeProject.value
    const draft = currentAlignmentDraft()
    if (!project || !draft) return false
    return applyAlignmentMutation(offsetAlignment(project, draft, deltaSeconds))
  }

  function nudgeAlignmentTempoScale(factor: PracticeRational): boolean {
    const project = activeProject.value
    const draft = currentAlignmentDraft()
    if (!project || !draft) return false
    return applyAlignmentMutation(nudgeTempoScale(project, draft, factor))
  }

  function requestResetAlignment(): void {
    if (!activeProject.value || !currentAlignmentDraft()) return
    isResetAlignmentConfirmOpen.value = true
  }

  function cancelResetAlignment(): void {
    isResetAlignmentConfirmOpen.value = false
  }

  function confirmResetAlignment(): void {
    const draft = currentAlignmentDraft()
    if (!draft) return
    alignmentDraft.value = resetAlignmentCandidate(draft)
    alignmentEditError.value = null
    isResetAlignmentConfirmOpen.value = false
  }

  function setSyncMode(isActive: boolean): void {
    isSyncMode.value = isActive
  }

  function toggleSyncMode(): void {
    isSyncMode.value = !isSyncMode.value
  }

  async function saveAlignment(): Promise<boolean> {
    const project = activeProject.value
    const draft = alignmentDraft.value
    if (!project || !draft || !isAlignmentDirty.value || isSavingAlignment.value) return false
    const projectId = project.id
    const expectedAnchorRevision = project.alignment.anchorRevision
    const candidate = cloneAlignment(draft)
    isSavingAlignment.value = true
    alignmentSaveError.value = null
    try {
      const updated = await updatePracticeAlignment(apiBase, projectId, {
        expectedAnchorRevision,
        alignment: candidate,
      })
      if (activeProjectId.value !== projectId || activeProject.value?.id !== projectId) {
        return false
      }
      activeProject.value = updated
      alignmentDraft.value = cloneAlignment(updated.alignment)
      alignmentEditError.value = null
      alignmentSaveError.value = null
      const summary = projects.value.find((item) => item.id === projectId)
      if (summary) summary.updatedAt = updated.updatedAt
      return true
    } catch (error) {
      if (activeProject.value?.id === projectId) {
        alignmentSaveError.value = toApiError(error)
      }
      return false
    } finally {
      isSavingAlignment.value = false
    }
  }

  async function reloadActiveAlignment(): Promise<void> {
    const project = activeProject.value
    if (!project) return
    const projectId = project.id
    alignmentEditError.value = null
    try {
      const fresh = await fetchPracticeProject(apiBase, projectId)
      if (activeProjectId.value !== projectId) return
      activeProject.value = fresh
      alignmentDraft.value = cloneAlignment(fresh.alignment)
      alignmentSaveError.value = null
      isResetAlignmentConfirmOpen.value = false
    } catch (error) {
      alignmentSaveError.value = toApiError(error)
    }
  }

  async function renameProject(projectId: string, name: string): Promise<void> {
    const updated = await renamePracticeProject(apiBase, projectId, name)
    if (activeProjectId.value === updated.id) {
      activeProject.value = updated
      if (!alignmentDraft.value) alignmentDraft.value = cloneAlignment(updated.alignment)
    }
    await loadProjects()
  }

  async function deleteProject(projectId: string): Promise<void> {
    await deletePracticeProject(apiBase, projectId)
    if (activeProjectId.value === projectId) {
      initializeAlignmentSession(null)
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

  function requestFileReplacement(kind: ReplacementKind): void {
    if (isReplacingFile.value) return
    if (isAlignmentDirty.value) {
      pendingReplacementKind.value = kind
      return
    }
    activeReplacementKind.value = kind
  }

  function cancelPendingReplacement(): void {
    pendingReplacementKind.value = null
  }

  function discardAlignmentChanges(): void {
    if (!activeProject.value) return
    alignmentDraft.value = cloneAlignment(activeProject.value.alignment)
    alignmentEditError.value = null
    alignmentSaveError.value = null
  }

  function confirmDiscardPendingReplacement(): void {
    const kind = pendingReplacementKind.value
    pendingReplacementKind.value = null
    discardAlignmentChanges()
    if (kind) activeReplacementKind.value = kind
  }

  async function confirmSavePendingReplacement(): Promise<boolean> {
    const kind = pendingReplacementKind.value
    if (!kind || isSavingAlignment.value) return false
    const isSaved = await saveAlignment()
    pendingReplacementKind.value = null
    if (isSaved) activeReplacementKind.value = kind
    return isSaved
  }

  function cancelActiveReplacement(): void {
    if (isReplacingFile.value) return
    activeReplacementKind.value = null
  }

  function requireCleanAlignmentForReplacement(): PracticeProject {
    const project = activeProject.value
    if (!project) {
      throw new ApiRequestError(
        NETWORK_ERROR_STATUS,
        ERROR_CODES.INTERNAL_ERROR,
        'Open a project before replacing files.',
      )
    }
    if (isAlignmentDirty.value) {
      throw new ApiRequestError(
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.ALIGNMENT_CONFLICT,
        DIRTY_ALIGNMENT_REPLACEMENT_MESSAGE,
      )
    }
    return project
  }

  async function replaceSourceAudio(audio: File): Promise<PracticeProject> {
    const project = requireCleanAlignmentForReplacement()
    const projectId = project.id
    isReplacingFile.value = true
    try {
      const updated = await replacePracticeSourceAudio(apiBase, projectId, {
        audio,
        expectedAnchorRevision: project.alignment.anchorRevision,
      })
      sourceAudioGeneration.value += 1
      if (activeProjectId.value === projectId) {
        activeProject.value = updated
        alignmentDraft.value = cloneAlignment(updated.alignment)
        alignmentEditError.value = null
        alignmentSaveError.value = null
        if (activeReplacementKind.value === 'audio') activeReplacementKind.value = null
      }
      await loadProjects()
      return updated
    } finally {
      isReplacingFile.value = false
    }
  }

  async function replaceImportedTab(
    input: Omit<ReplacePracticeTabInput, 'expectedAnchorRevision'>,
  ): Promise<PracticeProject> {
    const project = requireCleanAlignmentForReplacement()
    const projectId = project.id
    isReplacingFile.value = true
    try {
      const updated = await replacePracticeTab(apiBase, projectId, {
        ...input,
        expectedAnchorRevision: project.alignment.anchorRevision,
      })
      if (activeProjectId.value === projectId) {
        activeProject.value = updated
        alignmentDraft.value = cloneAlignment(updated.alignment)
        alignmentEditError.value = null
        alignmentSaveError.value = null
        if (activeReplacementKind.value === 'tab') activeReplacementKind.value = null
      }
      await loadProjects()
      return updated
    } finally {
      isReplacingFile.value = false
    }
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
    alignmentDraft,
    alignmentEditError,
    alignmentSaveError,
    isSavingAlignment,
    isSyncMode,
    isResetAlignmentConfirmOpen,
    pendingLeaveAction,
    activeReplacementKind,
    pendingReplacementKind,
    isReplacingFile,
    sourceAudioGeneration,
    isAlignmentDirty,
    displayedProject,
    initTheme,
    toggleTheme,
    ensureStudioInspectorDefault,
    setStudioInspectorOpen,
    loadProjects,
    openProject,
    retryActiveProject,
    goToLibrary,
    cancelPendingLeave,
    confirmPendingLeave,
    initializeAlignmentSession,
    pinAlignmentAt,
    pinMeasureOne,
    pinSelectedBeat,
    nudgeAlignmentOffset,
    nudgeAlignmentTempoScale,
    requestResetAlignment,
    cancelResetAlignment,
    confirmResetAlignment,
    setSyncMode,
    toggleSyncMode,
    saveAlignment,
    reloadActiveAlignment,
    renameProject,
    deleteProject,
    createProject,
    requestFileReplacement,
    cancelPendingReplacement,
    discardAlignmentChanges,
    confirmDiscardPendingReplacement,
    confirmSavePendingReplacement,
    cancelActiveReplacement,
    replaceSourceAudio,
    replaceImportedTab,
    createProvisionalAlignment,
  }
})
