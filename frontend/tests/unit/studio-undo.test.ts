import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../app/lib/schemas'
import { useStudioStore } from '../../app/stores/studio'
import { useTransportStore } from '../../app/stores/transport'
import {
  DADGAD_TUNING,
  makeNote,
  makeProject,
  STANDARD_TUNING,
} from '../fixtures/projects'

interface MockBackendBehavior {
  putFailure: Response | null
  putTransform: ((project: Project) => Project | Response) | null
  putDeferred?: (() => Promise<void>) | null
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: string[],
): Response {
  return json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    status,
  )
}

function createMockBackend(
  initialProjects: Project[],
  behavior: MockBackendBehavior = { putFailure: null, putTransform: null },
) {
  const projects = new Map(
    initialProjects.map((project) => [project.id, structuredClone(project)]),
  )
  let tick = 0

  function nextUpdatedAt(base: string): string {
    tick += 1
    return new Date(Date.parse(base) + tick * 1000).toISOString()
  }

  function resolveTarget(url: string): { id: string; rest: string } | null {
    const match = /^http:\/\/api\.test\/api\/projects\/([^/?]+)(\/.*)?$/.exec(url)
    if (!match) return null
    return {
      id: decodeURIComponent(match[1]!),
      rest: match[2] ?? '',
    }
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body =
      typeof init?.body === 'string' && init.body.length > 0
        ? (JSON.parse(init.body) as unknown)
        : undefined

    if (url === 'http://api.test/api/projects' && method === 'GET') {
      return json([])
    }

    const target = resolveTarget(url)
    if (!target) return errorResponse(404, 'PROJECT_NOT_FOUND', 'Project not found.')
    const project = projects.get(target.id)
    if (!project) return errorResponse(404, 'PROJECT_NOT_FOUND', 'Project not found.')

    function saveUpdated(next: Project): Response {
      const stamped = { ...next, updatedAt: nextUpdatedAt(project!.updatedAt) }
      projects.set(target!.id, stamped)
      return json(stamped)
    }

    if (target.rest === '' && method === 'GET') return json(project)
    if (target.rest === '' && method === 'PATCH') {
      const patch = body as Record<string, unknown>
      const next: Project = {
        ...project,
        ...(typeof patch.title === 'string' ? { title: patch.title } : {}),
        ...(patch.tempo
          ? {
              tempo: {
                ...(patch.tempo as Project['tempo']),
                confidence:
                  (patch.tempo as Project['tempo']).source === 'manual'
                    ? null
                    : (patch.tempo as Project['tempo']).confidence ?? project.tempo.confidence,
              },
            }
          : {}),
        ...(patch.timeSignature
          ? { timeSignature: patch.timeSignature as Project['timeSignature'] }
          : {}),
        ...(patch.quantization
          ? { quantization: patch.quantization as Project['quantization'] }
          : {}),
        ...(patch.analysis
          ? {
              analysis: {
                ...project.analysis,
                ...(patch.analysis as Partial<Project['analysis']>),
              },
            }
          : {}),
      }
      return saveUpdated(next)
    }
    if (target.rest === '' && method === 'PUT') {
      if (behavior.putFailure) return behavior.putFailure
      if (behavior.putDeferred) await behavior.putDeferred()
      const restored = body as Project
      if (behavior.putTransform) {
        const transformed = behavior.putTransform(restored)
        if (transformed instanceof Response) return transformed
        return saveUpdated(transformed)
      }
      return saveUpdated(restored)
    }
    if (target.rest === '/tuning' && method === 'POST') {
      const input = body as { tuningId?: string; tuning?: Project['tuning'] }
      const tuning =
        input.tuning ??
        (input.tuningId === 'dadgad' ? DADGAD_TUNING : STANDARD_TUNING)
      return saveUpdated({ ...project, tuning })
    }
    if (target.rest === '/quantize' && method === 'POST') {
      return saveUpdated({
        ...project,
        quantization: body as Project['quantization'],
      })
    }
    if (target.rest === '/analyze' && method === 'POST') {
      return saveUpdated({
        ...project,
        notes: [
          makeNote({
            id: 'note_analyzed',
            pitch: 67,
            source: 'detected',
            editedByUser: false,
            reviewStatus: 'unreviewed',
          }),
        ],
      })
    }
    if (target.rest === '/notes' && method === 'POST') {
      const input = body as { pitch: number }
      return saveUpdated({
        ...project,
        notes: [
          ...project.notes,
          makeNote({
            id: `note_new_${tick + 1}`,
            pitch: input.pitch,
            source: 'user',
            editedByUser: true,
          }),
        ],
      })
    }
    const noteMatch = /^\/notes\/([^/]+)$/.exec(target.rest)
    if (noteMatch && method === 'PATCH') {
      const noteId = decodeURIComponent(noteMatch[1]!)
      const patch = body as Record<string, unknown>
      return saveUpdated({
        ...project,
        notes: project.notes.map((note) =>
          note.id === noteId
            ? ({ ...note, ...patch, editedByUser: true } as typeof note)
            : note,
        ),
      })
    }
    if (noteMatch && method === 'DELETE') {
      const noteId = decodeURIComponent(noteMatch[1]!)
      return saveUpdated({
        ...project,
        notes: project.notes.filter((note) => note.id !== noteId),
      })
    }
    return errorResponse(404, 'PROJECT_NOT_FOUND', 'Project not found.')
  })

  return {
    fetchMock,
    behavior,
    getProject: (id: string) => projects.get(id),
  }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

function setupStore(
  initialProjects: Project[] = [makeProject()],
  behavior?: MockBackendBehavior,
) {
  const backend = createMockBackend(initialProjects, behavior)
  vi.stubGlobal('fetch', backend.fetchMock)
  setActivePinia(createPinia())
  const store = useStudioStore()
  return { store, backend }
}

async function openProjectAndWait(
  store: ReturnType<typeof useStudioStore>,
  projectId: string,
): Promise<void> {
  store.openProject(projectId)
  await settle()
}

beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { apiBase: 'http://api.test' },
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('studio Undo History', () => {
  it('restores an edit through PUT on undo and reapplies it on redo', async () => {
    const { store, backend } = setupStore([makeProject()])
    await openProjectAndWait(store, 'proj_fixture')
    store.selectNote('note_1')

    await store.updateNote('note_1', { pitch: 67 })
    expect(store.activeProject?.notes[0]?.pitch).toBe(67)
    expect(store.activeProject?.notes[0]?.editedByUser).toBe(true)
    expect(store.canUndo).toBe(true)
    expect(store.canRedo).toBe(false)

    await store.undo()
    expect(store.activeProject?.notes[0]?.pitch).toBe(64)
    expect(store.activeProject?.notes[0]?.editedByUser).toBe(false)
    expect(store.selectedNoteId).toBe('note_1')
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(true)

    const putCall = backend.fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PUT',
    )
    expect(putCall?.[0]).toBe('http://api.test/api/projects/proj_fixture')
    const putBody = JSON.parse(
      String((putCall?.[1] as RequestInit).body),
    ) as Project
    expect(putBody.id).toBe('proj_fixture')
    expect(putBody.notes[0]?.pitch).toBe(64)

    await store.redo()
    expect(store.activeProject?.notes[0]?.pitch).toBe(67)
    expect(store.selectedNoteId).toBe('note_1')
    expect(store.canUndo).toBe(true)
    expect(store.canRedo).toBe(false)
  })

  it('coalesces rapid edits with the same key and starts a new entry after the window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'))
    const { store } = setupStore([
      makeProject({ tempo: { bpm: 120, source: 'manual', confidence: null } }),
    ])
    await openProjectAndWait(store, 'proj_fixture')

    await store.changeTempo(100)
    vi.setSystemTime(new Date('2026-12-17T00:00:00.200Z'))
    await store.changeTempo(110)
    vi.setSystemTime(new Date('2026-12-17T00:00:00.400Z'))
    await store.changeTempo(130)
    expect(store.undoStack).toHaveLength(1)

    vi.setSystemTime(new Date('2026-12-17T00:00:02.000Z'))
    await store.changeTempo(90)
    expect(store.undoStack).toHaveLength(2)

    await store.undo()
    expect(store.activeProject?.tempo.bpm).toBe(130)
    await store.undo()
    expect(store.activeProject?.tempo.bpm).toBe(120)
    expect(store.canUndo).toBe(false)
  })

  it('does not coalesce different edit kinds within the window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'))
    const { store } = setupStore([makeProject()])
    await openProjectAndWait(store, 'proj_fixture')

    await store.changeTempo(100)
    await store.changeTimeSignature({ numerator: 3, denominator: 4 })
    expect(store.undoStack).toHaveLength(2)

    await store.undo()
    expect(store.activeProject?.timeSignature).toEqual({ numerator: 4, denominator: 4 })
    expect(store.activeProject?.tempo.bpm).toBe(100)
    await store.undo()
    expect(store.activeProject?.tempo.bpm).toBe(120)
  })

  it('bounds Undo History and drops the oldest snapshots', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'))
    const { store } = setupStore([
      makeProject({ tempo: { bpm: 120, source: 'manual', confidence: null } }),
    ])
    await openProjectAndWait(store, 'proj_fixture')

    for (let step = 1; step <= 55; step += 1) {
      vi.setSystemTime(new Date(Date.parse('2026-12-17T00:00:00.000Z') + step * 2000))
      await store.changeTempo(step)
    }
    expect(store.undoStack).toHaveLength(50)

    for (let index = 0; index < 50; index += 1) await store.undo()
    expect(store.canUndo).toBe(false)
    expect(store.activeProject?.tempo.bpm).toBe(5)
  })

  it('clears Undo History on Project switch and on a fresh session reload', async () => {
    const projectA = makeProject({
      id: 'proj_a',
      notes: [makeNote({ id: 'note_a' })],
    })
    const projectB = makeProject({
      id: 'proj_b',
      title: 'Other riff',
      notes: [makeNote({ id: 'note_b' })],
    })
    const { store, backend } = setupStore([projectA, projectB])

    await openProjectAndWait(store, 'proj_a')
    await store.changeTempo(90)
    expect(store.canUndo).toBe(true)

    await openProjectAndWait(store, 'proj_b')
    expect(store.activeProject?.id).toBe('proj_b')
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(false)

    await store.changeTempo(80)
    expect(store.canUndo).toBe(true)
    await openProjectAndWait(store, 'proj_a')
    expect(store.canUndo).toBe(false)

    await store.changeTempo(70)
    expect(store.canUndo).toBe(true)
    vi.stubGlobal('fetch', backend.fetchMock)
    setActivePinia(createPinia())
    const reloadedStore = useStudioStore()
    await openProjectAndWait(reloadedStore, 'proj_a')
    expect(reloadedStore.activeProject?.tempo.bpm).toBe(70)
    expect(reloadedStore.canUndo).toBe(false)
    expect(reloadedStore.canRedo).toBe(false)
  })

  it('records note adds, review edits, and deletes with selection snapshots', async () => {
    const { store } = setupStore([makeProject()])
    await openProjectAndWait(store, 'proj_fixture')
    store.selectNote('note_1')

    await store.updateNote('note_1', { reviewStatus: 'confirmed' })
    expect(store.activeProject?.notes[0]?.reviewStatus).toBe('confirmed')
    await store.undo()
    expect(store.activeProject?.notes[0]?.reviewStatus).toBe('unreviewed')

    await store.addNote({ pitch: 62 })
    const addedId = store.activeProject?.notes[1]?.id
    expect(addedId).toBeTruthy()
    expect(store.selectedNoteId).toBe(addedId)
    await store.undo()
    expect(store.activeProject?.notes).toHaveLength(1)
    expect(store.selectedNoteId).toBe('note_1')
    await store.redo()
    expect(store.activeProject?.notes).toHaveLength(2)
    expect(store.selectedNoteId).toBe(addedId)

    store.selectNote('note_1')
    await store.deleteNote('note_1')
    expect(store.activeProject?.notes).toHaveLength(1)
    expect(store.selectedNoteId).toBeNull()
    await store.undo()
    expect(store.activeProject?.notes).toHaveLength(2)
    expect(store.selectedNoteId).toBe('note_1')
  })

  it('records tuning, tempo, meter, quantization, analysis, and title changes', async () => {
    const { store } = setupStore([makeProject()])
    await openProjectAndWait(store, 'proj_fixture')

    await store.renameProject('proj_fixture', 'Renamed')
    await store.changeTuning({ tuningId: 'dadgad' })
    await store.changeTempo(96)
    await store.changeTimeSignature({ numerator: 3, denominator: 4 })
    await store.changeQuantization({ enabled: false, grid: '1/8' })
    await store.quantizeProject({ enabled: true, grid: '1/16' })
    await store.updateAnalysisSettings({
      onsetThreshold: 0.5,
      frameThreshold: 0.3,
      minimumNoteLengthMs: 125,
      lowConfidenceThreshold: 0.7,
    })
    await store.rerunAnalysis()

    expect(store.undoStack).toHaveLength(8)
    await store.undo()
    expect(store.activeProject?.notes[0]?.id).toBe('note_1')
    await store.undo()
    expect(store.activeProject?.analysis.lowConfidenceThreshold).toBe(0.5)
    await store.undo()
    expect(store.activeProject?.quantization).toEqual({ enabled: false, grid: '1/8' })
    await store.undo()
    expect(store.activeProject?.timeSignature).toEqual({ numerator: 3, denominator: 4 })
    await store.undo()
    expect(store.activeProject?.tempo.bpm).toBe(96)
    await store.undo()
    expect(store.activeProject?.tuning.id).toBe('dadgad')
    await store.undo()
    expect(store.activeProject?.tuning.id).toBe('standard')
    await store.undo()
    expect(store.activeProject?.title).toBe('Fixture riff')
  })

  it('keeps the visible Project unchanged when the server rejects or mismatches a restore', async () => {
    const behavior: MockBackendBehavior = {
      putFailure: errorResponse(
        422,
        'VALIDATION_ERROR',
        'Invalid project settings.',
        ['notes.0.position: locked position sounds MIDI pitch 64 but note pitch is 63.'],
      ),
      putTransform: null,
    }
    const { store, backend } = setupStore([makeProject()], behavior)
    await openProjectAndWait(store, 'proj_fixture')
    await store.updateNote('note_1', { pitch: 67 })
    const currentProject = JSON.parse(JSON.stringify(store.activeProject)) as Project

    await expect(store.undo()).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Invalid project settings.',
      details: ['notes.0.position: locked position sounds MIDI pitch 64 but note pitch is 63.'],
    })
    expect(store.activeProject).toEqual(currentProject)
    expect(store.canUndo).toBe(true)
    expect(store.canRedo).toBe(false)
    expect(store.isRestoring).toBe(false)
    expect(store.historyError?.code).toBe('VALIDATION_ERROR')
    expect(backend.getProject('proj_fixture')?.notes[0]?.pitch).toBe(67)

    store.clearHistoryError()
    expect(store.historyError).toBeNull()
    behavior.putFailure = null
    behavior.putTransform = (project) => ({
      ...project,
      audio: { ...project.audio, originalFilename: 'different.wav' },
    })
    await expect(store.undo()).rejects.toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'The server returned an invalid project response.',
    })
    expect(store.activeProject).toEqual(currentProject)
    expect(store.canUndo).toBe(true)

    behavior.putTransform = null
    await store.undo()
    expect(store.activeProject?.notes[0]?.pitch).toBe(64)
    expect(store.canUndo).toBe(false)
  })

  it('restores selection, loop region, and playhead with snapshots', async () => {
    const { store } = setupStore([makeProject()])
    await openProjectAndWait(store, 'proj_fixture')
    const transport = useTransportStore()
    transport.setLoopRegion(1000, 2000)
    transport.setLooping(true)
    transport.seekToMs(1500)

    await store.changeTempo(100)
    transport.setLoopRegion(2000, 3000)
    transport.seekToMs(2500)

    await store.undo()
    expect(transport.loopRegion).toEqual({ startMs: 1000, endMs: 2000 })
    expect(transport.isLooping).toBe(true)
    expect(transport.currentTimeMs).toBe(1500)

    await store.redo()
    expect(transport.loopRegion).toEqual({ startMs: 2000, endMs: 3000 })
    expect(transport.isLooping).toBe(true)
    expect(transport.currentTimeMs).toBe(2500)
  })

  it('ignores stale in-flight restores after switching projects', async () => {
    const gates: Array<() => void> = []
    const behavior: MockBackendBehavior = {
      putFailure: null,
      putTransform: (project) =>
        project.id === 'proj_a'
          ? errorResponse(
              422,
              'VALIDATION_ERROR',
              'Invalid project settings.',
              ['stale restore failed.'],
            )
          : project,
      putDeferred: () =>
        new Promise<void>((resolve) => {
          gates.push(resolve)
        }),
    }
    const projectA = makeProject({
      id: 'proj_a',
      tempo: { bpm: 120, source: 'manual', confidence: null },
      notes: [makeNote({ id: 'note_a' })],
    })
    const projectB = makeProject({
      id: 'proj_b',
      title: 'Other riff',
      tempo: { bpm: 120, source: 'manual', confidence: null },
      notes: [makeNote({ id: 'note_b' })],
    })
    const { store } = setupStore([projectA, projectB], behavior)

    await openProjectAndWait(store, 'proj_a')
    await store.changeTempo(90)
    const undoA = store.undo()
    expect(store.isRestoring).toBe(true)
    expect(gates).toHaveLength(1)

    await openProjectAndWait(store, 'proj_b')
    expect(store.activeProject?.id).toBe('proj_b')
    expect(store.isRestoring).toBe(false)
    expect(store.historyError).toBeNull()

    await store.changeTempo(80)
    const undoB = store.undo()
    expect(gates).toHaveLength(2)
    expect(store.isRestoring).toBe(true)

    gates[0]!()
    await undoA
    expect(store.isRestoring).toBe(true)
    expect(store.historyError).toBeNull()
    expect(store.activeProject?.id).toBe('proj_b')

    gates[1]!()
    await undoB
    expect(store.isRestoring).toBe(false)
    expect(store.historyError).toBeNull()
    expect(store.activeProject?.id).toBe('proj_b')
    expect(store.activeProject?.tempo.bpm).toBe(120)
  })
})
