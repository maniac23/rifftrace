import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  applyQuantize,
  countFlags,
  getCandidates,
  openPitchForString,
  overlapPartners,
  previewQuantize,
  recalculateProject,
} from '~/lib/fretboard'
import { beatsToSeconds, clamp, secondsToBeats, formatBeat, measureDurationBeats } from '~/lib/music'
import {
  buildDemoProject,
  buildMockProjects,
  buildUploadedProject,
  tuningById,
} from '~/data/mock'
import type {
  ExportFormat,
  LibraryState,
  Note,
  Project,
  ScenarioId,
  TimeSignature,
  ToastItem,
  Tuning,
  UploadState,
} from '~/types/project'

type Theme = 'dark' | 'light'
type View = 'library' | 'editor'

interface ToastInput {
  title: string
  message?: string
  tone?: ToastItem['tone']
  action?: ToastItem['action']
}

interface EditSnapshot {
  id: string
  label: string
  project: Project
  selectedNoteId: string | null
  playheadSeconds: number
  loopStartBeat: number
  loopEndBeat: number
}

const HISTORY_LIMIT = 40
const WORKSPACE_STORAGE_KEY = 'rifftrace-workspace-v1'

function isStoredProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false
  const project = value as Partial<Project>
  return (
    typeof project.id === 'string' &&
    typeof project.title === 'string' &&
    typeof project.artist === 'string' &&
    typeof project.audioFile === 'string' &&
    typeof project.audioFormat === 'string' &&
    typeof project.key === 'string' &&
    typeof project.updatedLabel === 'string' &&
    typeof project.durationSeconds === 'number' &&
    typeof project.tempo === 'number' &&
    typeof project.waveformSeed === 'number' &&
    !!project.timeSignature &&
    !!project.tuning &&
    Array.isArray(project.tuning.openPitches) &&
    !!project.quantization &&
    !!project.analysis &&
    Array.isArray(project.measures) &&
    Array.isArray(project.notes)
  )
}

function loadStoredProjects(): Project[] | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const stored = (parsed as { projects?: unknown }).projects
    if (!Array.isArray(stored) || !stored.every(isStoredProject)) return null
    return stored
  } catch {
    return null
  }
}

function maxUserNoteIndex(projects: Project[]): number {
  let highest = 0
  for (const project of projects) {
    for (const note of project.notes) {
      const match = /^n-user-(\d+)$/.exec(note.id)
      if (match) highest = Math.max(highest, Number(match[1]))
    }
  }
  return highest
}

const EXPORT_LABELS: Record<ExportFormat, { label: string; ext: string; description: string }> = {
  midi: { label: 'MIDI', ext: '.mid', description: 'Notes and timing for your DAW' },
  musicxml: { label: 'MusicXML', ext: '.musicxml', description: 'Interchange tablature with notation apps' },
  ascii: { label: 'ASCII tablature', ext: '.txt', description: 'Plain-text six-line tablature' },
  json: { label: 'Project JSON', ext: '.json', description: 'Full RiffTrace project data' },
  pdf: { label: 'PDF', ext: '.pdf', description: 'Print-ready tablature via print view' },
  gp7: { label: 'Guitar Pro 7', ext: '.gp', description: 'Editable tab with positions and tuning' },
}

export const useStudioStore = defineStore('studio', () => {
  // ── Core data ─────────────────────────────────────────────────────────────
  const storedProjects = loadStoredProjects()
  const projects = ref<Project[]>(storedProjects ?? buildMockProjects())
  const view = ref<View>('library')
  const activeProjectId = ref<string | null>(null)
  const selectedNoteId = ref<string | null>(null)
  const scenario = ref<ScenarioId>('default')
  const libraryState = ref<LibraryState>('ready')
  const uploadState = ref<UploadState>('idle')
  const uploadProgress = ref(0)
  const uploadFileName = ref('')
  const theme = ref<Theme>('dark')
  const inspectorOpen = ref(false)
  /** Desktop (xl+) docked Inspector visibility; tablet/mobile use inspectorOpen drawer instead. */
  const inspectorCollapsed = ref(false)
  const prototypeBarCollapsed = ref(false)
  /** Prototype-only editor chrome comparison: current settings panel vs docs Command Bar. */
  const commandBarPrototype = ref<'panel' | 'command'>('panel')
  const styleguideOpen = ref(false)
  const exportFormat = ref<ExportFormat | null>(null)

  // ── Edit history ──────────────────────────────────────────────────────────
  const history = ref<EditSnapshot[]>([])
  const future = ref<EditSnapshot[]>([])
  let historyCoalesceKey: string | null = null
  let historyCoalesceAt = 0
  let historySeq = 0

  // ── Transport state ───────────────────────────────────────────────────────
  const isPlaying = ref(false)
  const playheadSeconds = ref(0)
  const loopEnabled = ref(false)
  const loopStartBeat = ref(4)
  const loopEndBeat = ref(12)

  // ── Toasts ────────────────────────────────────────────────────────────────
  const toasts = ref<ToastItem[]>([])
  const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()

  // ── Timers ────────────────────────────────────────────────────────────────
  let playTimer: ReturnType<typeof setInterval> | null = null
  let lastTick = 0
  let uploadTicker: ReturnType<typeof setInterval> | null = null
  let uploadAnalyzeTimer: ReturnType<typeof setTimeout> | null = null
  let exportTimer: ReturnType<typeof setTimeout> | null = null
  let newNoteCounter = maxUserNoteIndex(projects.value)

  watch(
    projects,
    (value) => {
      if (typeof window === 'undefined') return
      try {
        window.localStorage.setItem(
          WORKSPACE_STORAGE_KEY,
          JSON.stringify({ version: 1, projects: value }),
        )
      } catch {
        // Prototype: ignore storage failures (e.g. quota or private mode restrictions).
      }
    },
    { deep: true },
  )

  // ── Computed ──────────────────────────────────────────────────────────────
  const activeProject = computed<Project | null>(
    () => projects.value.find((project) => project.id === activeProjectId.value) ?? null,
  )

  const libraryProjects = computed<Project[]>(() => {
    if (libraryState.value === 'ready') return projects.value
    return []
  })

  const selectedNote = computed<Note | null>(() => {
    const project = activeProject.value
    if (!project || !selectedNoteId.value) return null
    return project.notes.find((note) => note.id === selectedNoteId.value) ?? null
  })

  const flags = computed(() => countFlags(activeProject.value?.notes ?? []))
  const flaggedNotes = computed(() =>
    (activeProject.value?.notes ?? []).filter((note) => note.flags.length > 0),
  )
  const omittedNotes = computed(() =>
    (activeProject.value?.notes ?? []).filter((note) => note.position == null),
  )

  const currentBeat = computed(() => {
    const project = activeProject.value
    if (!project) return 0
    return secondsToBeats(playheadSeconds.value, project.tempo)
  })

  const totalBeats = computed(() => {
    const project = activeProject.value
    if (!project) return 0
    return secondsToBeats(project.durationSeconds, project.tempo)
  })

  const progressPercent = computed(() => {
    const project = activeProject.value
    if (!project || project.durationSeconds <= 0) return 0
    return clamp(playheadSeconds.value / project.durationSeconds, 0, 1) * 100
  })

  const loopRegion = computed(() => {
    const project = activeProject.value
    if (!project) return null
    const duration = project.durationSeconds || 1
    return {
      startPercent: clamp(beatsToSeconds(loopStartBeat.value, project.tempo) / duration, 0, 1) * 100,
      endPercent: clamp(beatsToSeconds(loopEndBeat.value, project.tempo) / duration, 0, 1) * 100,
    }
  })

  const canUndo = computed(() => history.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)
  const undoLabel = computed(() => history.value[history.value.length - 1]?.label ?? null)
  const redoLabel = computed(() => future.value[future.value.length - 1]?.label ?? null)

  // ── Theme ─────────────────────────────────────────────────────────────────
  function applyTheme(next: Theme): void {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = next
  }

  function initTheme(): void {
    let stored: string | null = null
    try {
      stored = localStorage.getItem('rifftrace-theme')
    } catch {
      stored = null
    }
    theme.value = stored === 'light' ? 'light' : 'dark'
    applyTheme(theme.value)
  }

  function setTheme(next: Theme): void {
    theme.value = next
    applyTheme(next)
    try {
      localStorage.setItem('rifftrace-theme', next)
    } catch {
      // Prototype: ignore storage failures (e.g. private mode restrictions).
    }
  }

  function toggleTheme(): void {
    setTheme(theme.value === 'dark' ? 'light' : 'dark')
  }

  // ── Toasts ────────────────────────────────────────────────────────────────
  function removeToast(id: string): void {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
    const timer = toastTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      toastTimers.delete(id)
    }
  }

  function clearActionToasts(): void {
    for (const toast of [...toasts.value]) {
      if (toast.action) removeToast(toast.id)
    }
  }

  function showToast(input: ToastInput): void {
    if (input.action) clearActionToasts()
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    toasts.value.push({
      id,
      title: input.title,
      message: input.message,
      tone: input.tone ?? 'neutral',
      action: input.action,
    })
    if (toasts.value.length > 3) {
      const oldest = toasts.value[0]
      if (oldest) removeToast(oldest.id)
    }
    const timer = setTimeout(() => removeToast(id), input.action ? 6500 : 4600)
    toastTimers.set(id, timer)
  }

  function runToastAction(id: string): void {
    const toast = toasts.value.find((item) => item.id === id)
    const action = toast?.action
    removeToast(id)
    action?.run()
  }

  // ── Edit history ──────────────────────────────────────────────────────────
  function cloneData<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
  }

  function nextSnapshotId(): string {
    historySeq += 1
    return `history-${historySeq}`
  }

  function clearHistory(): void {
    clearActionToasts()
    history.value = []
    future.value = []
    historyCoalesceKey = null
    historyCoalesceAt = 0
  }

  function recordEdit(label: string, coalesceKey?: string): string | null {
    const project = activeProject.value
    if (!project) return null
    clearActionToasts()
    const now = Date.now()
    if (
      coalesceKey &&
      historyCoalesceKey === coalesceKey &&
      now - historyCoalesceAt < 700 &&
      history.value.length > 0
    ) {
      historyCoalesceAt = now
      future.value = []
      return history.value[history.value.length - 1]?.id ?? null
    }
    const id = nextSnapshotId()
    history.value.push({
      id,
      label,
      project: cloneData(project),
      selectedNoteId: selectedNoteId.value,
      playheadSeconds: playheadSeconds.value,
      loopStartBeat: loopStartBeat.value,
      loopEndBeat: loopEndBeat.value,
    })
    if (history.value.length > HISTORY_LIMIT) history.value.shift()
    future.value = []
    historyCoalesceKey = coalesceKey ?? null
    historyCoalesceAt = now
    return id
  }

  function makeUndoAction(snapshotId: string | null): NonNullable<ToastItem['action']> | undefined {
    if (!snapshotId) return undefined
    return {
      label: 'Undo',
      snapshotId,
      run: () => {
        undoSnapshot(snapshotId)
      },
    }
  }

  function restoreSnapshot(snapshot: EditSnapshot): void {
    const restored = cloneData(snapshot.project)
    const at = projects.value.findIndex((project) => project.id === restored.id)
    if (at >= 0) projects.value.splice(at, 1, restored)
    else projects.value.push(restored)
    activeProjectId.value = restored.id
    view.value = 'editor'
    selectedNoteId.value = restored.notes.some((note) => note.id === snapshot.selectedNoteId)
      ? snapshot.selectedNoteId
      : chooseDefaultNote(restored)
    loopStartBeat.value = snapshot.loopStartBeat
    loopEndBeat.value = snapshot.loopEndBeat
    playheadSeconds.value = clamp(snapshot.playheadSeconds, 0, restored.durationSeconds)
    if (isPlaying.value) lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function undo(): void {
    const entry = history.value.pop()
    const current = activeProject.value
    if (!entry || !current) return
    clearActionToasts()
    future.value.push({
      id: entry.id,
      label: entry.label,
      project: cloneData(current),
      selectedNoteId: selectedNoteId.value,
      playheadSeconds: playheadSeconds.value,
      loopStartBeat: loopStartBeat.value,
      loopEndBeat: loopEndBeat.value,
    })
    restoreSnapshot(entry)
    historyCoalesceKey = null
    historyCoalesceAt = 0
    showToast({ title: `Undid: ${entry.label}`, tone: 'neutral' })
  }

  function undoSnapshot(snapshotId: string): boolean {
    const latest = history.value[history.value.length - 1]
    if (!latest || latest.id !== snapshotId) {
      clearActionToasts()
      showToast({
        title: 'That change is no longer the latest',
        message: 'Newer edits replaced it. Use Undo in the Command Bar for the current edit.',
        tone: 'neutral',
      })
      return false
    }
    undo()
    return true
  }

  function redo(): void {
    const entry = future.value.pop()
    const current = activeProject.value
    if (!entry || !current) return
    clearActionToasts()
    history.value.push({
      id: nextSnapshotId(),
      label: entry.label,
      project: cloneData(current),
      selectedNoteId: selectedNoteId.value,
      playheadSeconds: playheadSeconds.value,
      loopStartBeat: loopStartBeat.value,
      loopEndBeat: loopEndBeat.value,
    })
    restoreSnapshot(entry)
    historyCoalesceKey = null
    historyCoalesceAt = 0
    showToast({ title: `Redid: ${entry.label}`, tone: 'neutral' })
  }

  // ── Playback (simulated) ──────────────────────────────────────────────────
  function stopTicker(): void {
    if (playTimer) {
      clearInterval(playTimer)
      playTimer = null
    }
    isPlaying.value = false
  }

  function tick(): void {
    const project = activeProject.value
    if (!project) {
      stopTicker()
      return
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = Math.min(0.25, Math.max(0, (now - lastTick) / 1000))
    lastTick = now
    let next = playheadSeconds.value + dt
    if (loopEnabled.value) {
      const start = beatsToSeconds(loopStartBeat.value, project.tempo)
      const end = beatsToSeconds(loopEndBeat.value, project.tempo)
      if (end > start && next >= end) {
        next = start + ((next - start) % (end - start))
      }
    } else if (next >= project.durationSeconds) {
      playheadSeconds.value = project.durationSeconds
      stopTicker()
      return
    }
    playheadSeconds.value = clamp(next, 0, project.durationSeconds)
  }

  function startTicker(): void {
    stopTicker()
    lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now()
    isPlaying.value = true
    playTimer = setInterval(tick, 40)
  }

  function togglePlay(): void {
    const project = activeProject.value
    if (!project) return
    if (isPlaying.value) {
      stopTicker()
      return
    }
    if (playheadSeconds.value >= project.durationSeconds - 0.02) {
      playheadSeconds.value = loopEnabled.value
        ? beatsToSeconds(loopStartBeat.value, project.tempo)
        : 0
    }
    startTicker()
  }

  function stopPlayback(): void {
    stopTicker()
    playheadSeconds.value = 0
  }

  function seekToSeconds(seconds: number): void {
    const project = activeProject.value
    if (!project) return
    playheadSeconds.value = clamp(seconds, 0, project.durationSeconds)
    if (isPlaying.value) lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function seekToBeat(beat: number): void {
    const project = activeProject.value
    if (!project) return
    seekToSeconds(beatsToSeconds(Math.max(0, beat), project.tempo))
  }

  function nudgePlayhead(deltaSeconds: number): void {
    seekToSeconds(playheadSeconds.value + deltaSeconds)
  }

  function toggleLoop(): void {
    loopEnabled.value = !loopEnabled.value
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  function chooseDefaultNote(project: Project): string | null {
    const flagged = [...project.notes]
      .filter((note) => note.flags.length > 0)
      .sort((a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id))
    if (flagged.length > 0) return flagged[0]?.id ?? null
    const sorted = [...project.notes].sort(
      (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
    )
    return sorted[0]?.id ?? null
  }

  function seekToNote(project: Project, noteId: string | null): void {
    if (!noteId) return
    const note = project.notes.find((item) => item.id === noteId)
    if (!note) return
    playheadSeconds.value = clamp(
      beatsToSeconds(note.startBeat, project.tempo),
      0,
      project.durationSeconds,
    )
    if (isPlaying.value) lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function selectNote(noteId: string | null, options: { seek?: boolean } = {}): void {
    selectedNoteId.value = noteId
    if (!noteId || options.seek === false) return
    const project = activeProject.value
    if (project) seekToNote(project, noteId)
  }

  function selectAdjacentFlag(direction: 1 | -1): void {
    const flagged = [...flaggedNotes.value].sort(
      (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
    )
    const first = flagged[0]
    if (!first) return
    const currentIndex = flagged.findIndex((note) => note.id === selectedNoteId.value)
    let target = first
    if (currentIndex >= 0) {
      const index = (currentIndex + direction + flagged.length) % flagged.length
      target = flagged[index] ?? first
    } else if (direction < 0) {
      target = flagged[flagged.length - 1] ?? first
    }
    selectNote(target.id, { seek: true })
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  function openProject(projectId: string): void {
    const project = projects.value.find((item) => item.id === projectId)
    if (!project) return
    stopTicker()
    clearHistory()
    activeProjectId.value = projectId
    view.value = 'editor'
    scenario.value = 'default'
    selectedNoteId.value = chooseDefaultNote(project)
    playheadSeconds.value = 0
    loopEnabled.value = false
    inspectorOpen.value = false
    inspectorCollapsed.value = false
    seekToNote(project, selectedNoteId.value)
  }

  function goToLibrary(): void {
    stopTicker()
    clearHistory()
    view.value = 'library'
    inspectorOpen.value = false
    inspectorCollapsed.value = false
  }

  function setLibraryState(state: LibraryState): void {
    libraryState.value = state
  }

  // ── Mock states & scenarios ───────────────────────────────────────────────
  function setScenario(next: ScenarioId): void {
    const project = activeProject.value
    if (!project) return
    const existingId = project.id
    const demoIds = ['neon-tide', 'glasshouse', 'low-tide']
    const index = demoIds.indexOf(existingId)
    stopTicker()
    let rebuilt: Project
    if (index >= 0) {
      rebuilt = buildDemoProject(next, index)
    } else {
      const meta = {
        id: project.id,
        title: project.title,
        artist: project.artist,
        audioFile: project.audioFile,
        audioFormat: project.audioFormat,
        durationSeconds: project.durationSeconds,
        tempo: project.tempo,
        timeSignature: project.timeSignature,
        tuning: project.tuning,
        quantization: project.quantization,
        analysis: project.analysis,
        key: project.key,
        updatedLabel: project.updatedLabel,
        waveformSeed: project.waveformSeed,
      }
      rebuilt = buildDemoProject(next, 0)
      rebuilt.id = meta.id
      rebuilt.title = meta.title
      rebuilt.artist = meta.artist
      rebuilt.audioFile = meta.audioFile
      rebuilt.audioFormat = meta.audioFormat
      rebuilt.tempo = meta.tempo
      rebuilt.timeSignature = { ...meta.timeSignature }
      rebuilt.tuning = cloneData(meta.tuning)
      rebuilt.quantization = { ...meta.quantization }
      rebuilt.analysis = { ...meta.analysis }
      rebuilt.key = meta.key
      rebuilt.updatedLabel = meta.updatedLabel
      rebuilt.waveformSeed = meta.waveformSeed
      recalculateProject(rebuilt)
    }
    const at = projects.value.findIndex((item) => item.id === existingId)
    if (at >= 0) projects.value.splice(at, 1, rebuilt)
    activeProjectId.value = rebuilt.id
    scenario.value = next
    clearHistory()
    selectedNoteId.value = chooseDefaultNote(rebuilt)
    playheadSeconds.value = 0
    loopEnabled.value = false
    seekToNote(rebuilt, selectedNoteId.value)
  }

  // ── Tuning / tempo / meter / quantize ─────────────────────────────────────
  function snapshotPositions(project: Project): string[] {
    return project.notes.map((note) =>
      note.position ? `${note.position.string}:${note.position.fret}:${note.position.locked}` : 'none',
    )
  }

  function changeTuning(tuning: Tuning): void {
    const project = activeProject.value
    if (!project) return
    const before = snapshotPositions(project)
    const beforeOmitted = project.notes.filter((note) => !note.position).length
    const snapshotId = recordEdit('tuning change')
    project.tuning = cloneData(tuning)
    recalculateProject(project)
    const after = snapshotPositions(project)
    let changed = 0
    project.notes.forEach((_, index) => {
      if (before[index] !== after[index]) changed += 1
    })
    const omittedNow = project.notes.filter((note) => !note.position).length
    const outNote = omittedNow > beforeOmitted ? `, ${omittedNow - beforeOmitted} now out of range` : ''
    showToast({
      title: `Tuning set to ${tuning.name}`,
      message: `${changed} ${changed === 1 ? 'position' : 'positions'} updated${outNote}. ${project.notes.length} notes kept.`,
      tone: 'success',
      action: makeUndoAction(snapshotId),
    })
  }

  function setTempo(bpm: number): void {
    const project = activeProject.value
    if (!project) return
    const nextTempo = Math.round(clamp(bpm, 40, 240))
    if (nextTempo === project.tempo) return
    recordEdit('tempo change', 'tempo')
    const beat = secondsToBeats(playheadSeconds.value, project.tempo)
    project.tempo = nextTempo
    playheadSeconds.value = clamp(beatsToSeconds(beat, project.tempo), 0, project.durationSeconds)
    if (isPlaying.value) lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function setTimeSignature(timeSignature: TimeSignature): void {
    const project = activeProject.value
    if (!project) return
    if (
      project.timeSignature.numerator === timeSignature.numerator &&
      project.timeSignature.denominator === timeSignature.denominator
    ) {
      return
    }
    const snapshotId = recordEdit('time signature change')
    project.timeSignature = { ...timeSignature }
    recalculateProject(project)
    if (loopEndBeat.value > 0) {
      const mlen = measureDurationBeats(timeSignature.numerator, timeSignature.denominator)
      loopStartBeat.value = 0
      loopEndBeat.value = Math.min(loopEndBeat.value, mlen * 2)
    }
    showToast({
      title: `Time signature set to ${timeSignature.numerator}/${timeSignature.denominator}`,
      message: `${project.measures.length} measures rebuilt. Beat timing is unchanged.`,
      tone: 'neutral',
      action: makeUndoAction(snapshotId),
    })
  }

  function quantizationPreview(grid: '1/8' | '1/16') {
    const project = activeProject.value
    if (!project) return { movedStarts: 0, movedDurations: 0, affectedNotes: 0 }
    return previewQuantize(project.notes, grid)
  }

  function applyQuantization(grid: '1/8' | '1/16') {
    const project = activeProject.value
    if (!project) return null
    const snapshotId = recordEdit('quantize timing')
    const counts = applyQuantize(project, grid)
    const affected = counts.affectedNotes
    showToast({
      title: `Quantized to ${grid} grid`,
      message:
        affected === 0
          ? 'Every note was already on this grid. The grid preference is now saved.'
          : `${counts.movedStarts} ${counts.movedStarts === 1 ? 'start' : 'starts'} and ${counts.movedDurations} ${counts.movedDurations === 1 ? 'duration' : 'durations'} snapped across ${affected} ${affected === 1 ? 'note' : 'notes'}.`,
      tone: 'success',
      action: makeUndoAction(snapshotId),
    })
    return counts
  }

  function disableQuantization(): void {
    const project = activeProject.value
    if (!project || !project.quantization.enabled) return
    const snapshotId = recordEdit('turn off quantization')
    project.quantization.enabled = false
    showToast({
      title: 'Quantization off',
      message: 'Existing note timing is unchanged.',
      tone: 'neutral',
      action: makeUndoAction(snapshotId),
    })
  }

  function setAnalysisSetting<K extends keyof Project['analysis']>(
    key: K,
    value: Project['analysis'][K],
  ): void {
    const project = activeProject.value
    if (!project) return
    if (project.analysis[key] === value) return
    recordEdit(`change ${key}`, `analysis:${key}`)
    project.analysis[key] = value
    if (key === 'confidenceThreshold' || key === 'preferOpenStrings') {
      recalculateProject(project)
    }
  }

  // ── Note editing ──────────────────────────────────────────────────────────
  function findNote(noteId: string): Note | null {
    return activeProject.value?.notes.find((note) => note.id === noteId) ?? null
  }

  function stepPitch(noteId: string, delta: number): void {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note) return
    const next = clamp(note.pitch + delta, 24, 108)
    if (next === note.pitch) return
    recordEdit('pitch change', `pitch:${noteId}`)
    note.pitch = next
    note.editedByUser = true
    // Pitch edits invalidate position and re-derive it on the next pass.
    note.position = null
    recalculateProject(project)
  }

  function setNotePosition(noteId: string, string: number, fret: number): void {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note) return
    if (!Number.isInteger(string) || string < 1 || string > 6) return
    const safeFret = Math.round(clamp(fret, 0, 24))
    const open = openPitchForString(project.tuning, string)
    if (open == null) return
    if (
      note.position &&
      note.position.string === string &&
      note.position.fret === safeFret &&
      note.position.locked
    ) {
      return
    }
    recordEdit('fret position change', `position:${noteId}`)
    note.position = { string, fret: safeFret, locked: true }
    note.pitch = open + safeFret
    note.editedByUser = true
    recalculateProject(project)
  }

  function setPositionLock(noteId: string, locked: boolean): void {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note || !note.position) return
    if (locked === note.position.locked) return
    recordEdit(locked ? 'lock position' : 'unlock position')
    note.editedByUser = true
    if (locked) {
      note.position = { ...note.position, locked: true }
      recalculateProject(project)
    } else {
      note.position = null
      recalculateProject(project)
    }
  }

  function autoPlaceNote(noteId: string): void {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note) return
    recordEdit('auto-place note')
    note.position = null
    recalculateProject(project)
  }

  function confirmNote(noteId: string): void {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note || note.reviewStatus === 'confirmed') return
    if (!note.flags.includes('low-confidence')) return
    const snapshotId = recordEdit('confirm note')
    note.reviewStatus = 'confirmed'
    recalculateProject(project)
    const remainingFlags = countFlags(project.notes).total
    if (selectedNoteId.value === noteId) {
      const remaining = [...project.notes]
        .filter((item) => item.flags.length > 0 && item.id !== noteId)
        .sort(
          (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
        )
      const next =
        remaining.find((item) => item.startBeat >= note.startBeat) ?? remaining[0] ?? null
      if (next) selectNote(next.id, { seek: true })
    }
    showToast({
      title: 'Note confirmed',
      message:
        remainingFlags > 0
          ? `${remainingFlags} ${remainingFlags === 1 ? 'flag' : 'flags'} left to review.`
          : 'Every flag is resolved. The transcription is ready to export.',
      tone: 'success',
      action: makeUndoAction(snapshotId),
    })
  }

  function deleteNote(noteId: string): void {
    const project = activeProject.value
    if (!project) return
    const index = project.notes.findIndex((note) => note.id === noteId)
    if (index < 0) return
    const snapshotId = recordEdit('delete note')
    project.notes.splice(index, 1)
    recalculateProject(project)
    if (selectedNoteId.value === noteId) {
      selectedNoteId.value = chooseDefaultNote(project)
      seekToNote(project, selectedNoteId.value)
    }
    showToast({
      title: 'Note removed',
      message: `${project.notes.length} ${project.notes.length === 1 ? 'note remains' : 'notes remain'} in the transcription.`,
      tone: 'neutral',
      action: makeUndoAction(snapshotId),
    })
  }

  function addNote(): void {
    const project = activeProject.value
    if (!project) return
    const snapshotId = recordEdit('add note')
    newNoteCounter += 1
    const grid = project.quantization.enabled ? (project.quantization.grid === '1/8' ? 0.5 : 0.25) : 0.25
    const startBeat = Math.max(0, Math.round(currentBeat.value / grid) * grid)
    const note: Note = {
      id: `n-user-${String(newNoteCounter).padStart(2, '0')}`,
      pitch: 64, // E4, a safe mid-range default for most tunings
      startBeat,
      durationBeats: 0.5,
      velocity: 96,
      confidence: 1,
      source: 'user',
      position: null,
      flags: [],
    }
    project.notes.push(note)
    recalculateProject(project)
    selectedNoteId.value = note.id
    showToast({
      title: `Note added at beat ${formatBeat(startBeat)}`,
      message: 'Selected in the Inspector and shown in the notes list. Adjust it or remove it if needed.',
      tone: 'success',
      action: makeUndoAction(snapshotId),
    })
  }

  function renameProject(projectId: string, rawTitle: string): boolean {
    const project = projects.value.find((item) => item.id === projectId)
    const title = rawTitle.trim().replace(/\s+/g, ' ')
    if (!project || !title || title.length > 80) return false
    if (project.title === title) return true
    project.title = title
    project.updatedLabel = 'Just now'
    clearActionToasts()
    showToast({
      title: 'Project renamed',
      message: `"${title}" will use this title in the library and exports.`,
      tone: 'success',
    })
    return true
  }

  function deleteProject(projectId: string): void {
    const index = projects.value.findIndex((item) => item.id === projectId)
    const removed = projects.value[index]
    if (index < 0 || !removed) return
    projects.value.splice(index, 1)
    if (activeProjectId.value === projectId) {
      stopTicker()
      activeProjectId.value = null
      selectedNoteId.value = null
      view.value = 'library'
      inspectorOpen.value = false
    }
    const restoreIndex = Math.min(index, projects.value.length)
    const remaining = projects.value.length
    const undoDelete = () => {
      if (projects.value.some((item) => item.id === removed.id)) return
      projects.value.splice(restoreIndex, 0, removed)
      libraryState.value = 'ready'
      showToast({
        title: 'Project restored',
        message: `"${removed.title}" is back in the library.`,
        tone: 'success',
      })
    }
    showToast({
      title: 'Project deleted',
      message: `"${removed.title}" was removed. ${remaining} ${remaining === 1 ? 'project remains' : 'projects remain'} in this browser.`,
      tone: 'neutral',
      action: { label: 'Undo', run: undoDelete },
    })
  }

  function restoreDemoProjects(): void {
    clearHistory()
    const demo = buildMockProjects()
    projects.value = demo
    libraryState.value = 'ready'
    showToast({
      title: 'Demo projects restored',
      message: `${demo.length} demo projects are ready to explore.`,
      tone: 'success',
    })
  }

  function getOverlapPartners(noteId: string): Note[] {
    const project = activeProject.value
    if (!project) return []
    const note = project.notes.find((item) => item.id === noteId)
    return note ? overlapPartners(project, note) : []
  }

  function getCandidatesForNote(noteId: string) {
    const project = activeProject.value
    const note = findNote(noteId)
    if (!project || !note) return []
    return getCandidates(note.pitch, project.tuning)
  }

  // ── Upload simulation ─────────────────────────────────────────────────────
  function clearUploadTimers(): void {
    if (uploadTicker) {
      clearInterval(uploadTicker)
      uploadTicker = null
    }
    if (uploadAnalyzeTimer) {
      clearTimeout(uploadAnalyzeTimer)
      uploadAnalyzeTimer = null
    }
  }

  function finishUpload(fileName: string): void {
    const project = buildUploadedProject(fileName || 'untitled.wav', projects.value.length)
    projects.value.unshift(project)
    libraryState.value = 'ready'
    uploadState.value = 'idle'
    uploadProgress.value = 0
    uploadFileName.value = ''
    showToast({
      title: 'Analysis complete',
      message: `"${project.title}" is ready — ${project.notes.length} notes detected. Open it to review.`,
      tone: 'success',
    })
  }

  function simulateUpload(fileName: string): void {
    clearUploadTimers()
    uploadFileName.value = fileName
    uploadState.value = 'uploading'
    uploadProgress.value = 0
    uploadTicker = setInterval(() => {
      const next = Math.min(100, uploadProgress.value + 6 + ((uploadProgress.value % 4) * 2))
      uploadProgress.value = Math.round(next)
      if (uploadProgress.value >= 100) {
        if (uploadTicker) {
          clearInterval(uploadTicker)
          uploadTicker = null
        }
        uploadState.value = 'analyzing'
        uploadAnalyzeTimer = setTimeout(() => {
          uploadAnalyzeTimer = null
          finishUpload(uploadFileName.value)
        }, 1150)
      }
    }, 150)
  }

  function retryUpload(): void {
    simulateUpload(uploadFileName.value || 'neon-tide-hook.wav')
  }

  function cancelUpload(): void {
    clearUploadTimers()
    uploadState.value = 'idle'
    uploadProgress.value = 0
    uploadFileName.value = ''
  }

  /** Prototype bar: force a visible upload state without running timers. */
  function forceUploadState(state: 'idle' | 'uploading' | 'analyzing' | 'failed'): void {
    clearUploadTimers()
    if (state === 'idle') {
      uploadState.value = 'idle'
      uploadProgress.value = 0
      uploadFileName.value = ''
      return
    }
    uploadFileName.value = 'neon-tide-take-4.wav'
    if (state === 'uploading') {
      uploadProgress.value = 64
    } else if (state === 'analyzing') {
      uploadProgress.value = 100
    } else if (state === 'failed') {
      uploadProgress.value = 38
    }
    uploadState.value = state
  }

  // ── Export mock ───────────────────────────────────────────────────────────
  function exportFileName(format: ExportFormat): string {
    const project = activeProject.value
    const base = (project?.title ?? 'rifftrace-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    return `${base || 'rifftrace-project'}${EXPORT_LABELS[format].ext}`
  }

  function mockExport(format: ExportFormat): void {
    const project = activeProject.value
    if (!project || exportFormat.value) return
    exportFormat.value = format
    if (exportTimer) clearTimeout(exportTimer)
    exportTimer = setTimeout(() => {
      exportTimer = null
      const meta = EXPORT_LABELS[format]
      exportFormat.value = null
      showToast({
        title: `${meta.label} export prepared`,
        message: `${exportFileName(format)} · simulated download — no file written in this prototype.`,
        tone: 'success',
      })
    }, 720)
  }

  function closeStyleguide(): void {
    styleguideOpen.value = false
  }

  return {
    // state
    projects,
    view,
    activeProjectId,
    selectedNoteId,
    scenario,
    libraryState,
    uploadState,
    uploadProgress,
    uploadFileName,
    theme,
    inspectorOpen,
    inspectorCollapsed,
    prototypeBarCollapsed,
    commandBarPrototype,
    styleguideOpen,
    exportFormat,
    isPlaying,
    playheadSeconds,
    loopEnabled,
    loopStartBeat,
    loopEndBeat,
    toasts,
    // computed
    activeProject,
    libraryProjects,
    selectedNote,
    flags,
    flaggedNotes,
    omittedNotes,
    currentBeat,
    totalBeats,
    progressPercent,
    loopRegion,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    // theme
    initTheme,
    setTheme,
    toggleTheme,
    // toasts
    showToast,
    removeToast,
    runToastAction,
    // history
    undo,
    redo,
    clearHistory,
    // playback
    togglePlay,
    stopPlayback,
    seekToSeconds,
    seekToBeat,
    nudgePlayhead,
    toggleLoop,
    // selection/navigation
    selectNote,
    selectAdjacentFlag,
    openProject,
    goToLibrary,
    setLibraryState,
    setScenario,
    renameProject,
    deleteProject,
    restoreDemoProjects,
    // settings
    changeTuning,
    setTempo,
    setTimeSignature,
    quantizationPreview,
    applyQuantization,
    disableQuantization,
    setAnalysisSetting,
    // notes
    stepPitch,
    setNotePosition,
    setPositionLock,
    autoPlaceNote,
    confirmNote,
    deleteNote,
    addNote,
    getOverlapPartners,
    getCandidatesForNote,
    // upload
    simulateUpload,
    retryUpload,
    cancelUpload,
    forceUploadState,
    // export
    mockExport,
    exportFileName,
    closeStyleguide,
    EXPORT_LABELS,
  }
})
