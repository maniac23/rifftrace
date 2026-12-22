import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES } from '~/lib/constants'
import type { PracticeAlignment, PracticeProject } from '~/lib/practice-schemas'
import { createProvisionalAlignment } from '~/lib/sync-alignment'
import { usePracticeStore, VIEWS } from '~/stores/practice'

const apiMocks = vi.hoisted(() => ({
  createPracticeProject: vi.fn(),
  deletePracticeProject: vi.fn(),
  fetchPracticeProject: vi.fn(),
  fetchPracticeProjects: vi.fn(),
  renamePracticeProject: vi.fn(),
  updatePracticeAlignment: vi.fn(),
}))

vi.mock('~/lib/practice-api', () => apiMocks)

const r = (numerator: number, denominator = 1) => ({ numerator, denominator })

function makeProject(
  id = 'project-1',
  alignment: PracticeAlignment = createProvisionalAlignment(),
  updatedAt = '2026-01-01T00:00:00Z',
): PracticeProject {
  return {
    schemaVersion: 2,
    id,
    name: 'Timing Study',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt,
    sourceAudio: {
      originalFilename: 'riff.wav',
      format: 'wav',
      mimeType: 'audio/wav',
      durationSec: 12,
      sampleRate: 44100,
      channels: 1,
      bitDepth: 16,
      storedFile: 'source.wav',
      sizeBytes: 882044,
      originalSizeBytes: 882044,
    },
    importedTab: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      title: 'Timing Study',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      writtenTempoMap: [
        { beat: r(0), bpm: r(120) },
        { beat: r(4), bpm: r(90) },
      ],
      timeSignatureMap: [{ beat: r(0), numerator: 4, denominator: 4 }],
      measures: [
        {
          index: 0,
          startBeat: r(0),
          durationBeats: r(4),
          timeSignature: { numerator: 4, denominator: 4 },
        },
        {
          index: 1,
          startBeat: r(4),
          durationBeats: r(4),
          timeSignature: { numerator: 4, denominator: 4 },
        },
      ],
      tracks: [],
      activeTrackId: 'track-1',
    },
    importReport: {
      sourceFormat: 'midi',
      parser: 'fixture',
      parserVersion: '1.0.0',
      originalFilename: 'riff.mid',
      sourceSha256: 'abc123',
      unrolledMeasureCount: 2,
      sourceMeasureCount: 2,
      repeatExpansionCount: 0,
      repeatFallback: false,
      encoding: null,
      warnings: [],
      losses: [],
      excludedNotes: [],
      tuningId: null,
      activeTrackId: 'track-1',
      mappingMode: 'derived',
    },
    alignment,
    manifest: {
      schemaVersion: 2,
      createdAt: '2026-01-01T00:00:00Z',
      files: {},
      revisions: { alignment: 0 },
    },
  } as PracticeProject
}

function loadProject(store: ReturnType<typeof usePracticeStore>, project: PracticeProject): void {
  store.$patch({
    view: VIEWS.PROJECT,
    activeProjectId: project.id,
    activeProject: project,
  })
  store.initializeAlignmentSession(project)
}

describe('practice store Sync alignment session', () => {
  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'http://api.test' } }))
    setActivePinia(createPinia())
    vi.clearAllMocks()
    apiMocks.fetchPracticeProjects.mockResolvedValue([])
  })

  it('pins provisional alignment, applies offset and tempo nudges, marks dirty, and saves complete candidate', async () => {
    const project = makeProject()
    const store = usePracticeStore()
    store.projects = [
      {
        id: project.id,
        name: project.name,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        audioDurationSec: 12,
        audioOriginalFilename: 'riff.wav',
        tabFormat: 'midi',
        tabTitle: 'Timing Study',
        measureCount: 2,
        noteCount: 0,
        tuningName: 'Standard E',
      },
    ]
    loadProject(store, project)
    expect(store.isAlignmentDirty).toBe(false)
    expect(store.displayedProject?.alignment).toEqual(createProvisionalAlignment())

    expect(store.pinMeasureOne(0.2)).toBe(true)
    expect(store.pinAlignmentAt(4, 1.5)).toBe(true)
    expect(store.nudgeAlignmentOffset(0.01)).toBe(true)
    expect(store.nudgeAlignmentTempoScale(r(101, 100))).toBe(true)
    const expected: PracticeAlignment = {
      anchorRevision: 4,
      tempoScale: r(101, 100),
      anchors: [{ scoreBeat: r(4), sourceSeconds: 1.51, id: null }],
    }
    expect(store.alignmentDraft).toEqual(expected)
    expect(store.isAlignmentDirty).toBe(true)
    expect(store.displayedProject?.alignment).toEqual(expected)

    const savedProject = makeProject('project-1', expected, '2026-01-02T00:00:00Z')
    apiMocks.updatePracticeAlignment.mockResolvedValue(savedProject)
    await expect(store.saveAlignment()).resolves.toBe(true)
    expect(apiMocks.updatePracticeAlignment).toHaveBeenCalledWith('http://api.test', 'project-1', {
      expectedAnchorRevision: 0,
      alignment: expected,
    })
    expect(store.isAlignmentDirty).toBe(false)
    expect(store.activeProject?.updatedAt).toBe('2026-01-02T00:00:00Z')
    expect(store.projects[0]?.updatedAt).toBe('2026-01-02T00:00:00Z')
    expect(store.alignmentSaveError).toBeNull()
  })

  it('keeps the dirty candidate after a stale conflict and reloads the saved alignment on recovery', async () => {
    const saved = createProvisionalAlignment(3)
    const project = makeProject('project-1', saved)
    const store = usePracticeStore()
    loadProject(store, project)
    expect(store.pinSelectedBeat(4, 2.5)).toBe(true)
    const candidate = store.alignmentDraft
    expect(store.isAlignmentDirty).toBe(true)

    const conflict = new ApiRequestError(
      409,
      ERROR_CODES.ALIGNMENT_CONFLICT,
      'The Sync Map changed elsewhere. Reload the project and try again.',
    )
    apiMocks.updatePracticeAlignment.mockRejectedValue(conflict)
    await expect(store.saveAlignment()).resolves.toBe(false)
    expect(store.isAlignmentDirty).toBe(true)
    expect(store.alignmentDraft).toEqual(candidate)
    expect(store.alignmentSaveError?.code).toBe(ERROR_CODES.ALIGNMENT_CONFLICT)
    expect(apiMocks.updatePracticeAlignment).toHaveBeenCalledWith('http://api.test', 'project-1', {
      expectedAnchorRevision: 3,
      alignment: candidate,
    })

    const fresh = makeProject(
      'project-1',
      {
        anchorRevision: 4,
        tempoScale: r(1),
        anchors: [{ scoreBeat: r(4), sourceSeconds: 2.7, id: null }],
      },
      '2026-01-03T00:00:00Z',
    )
    apiMocks.fetchPracticeProject.mockResolvedValue(fresh)
    await store.reloadActiveAlignment()
    expect(store.activeProject?.alignment).toEqual(fresh.alignment)
    expect(store.alignmentDraft).toEqual(fresh.alignment)
    expect(store.isAlignmentDirty).toBe(false)
    expect(store.alignmentSaveError).toBeNull()
  })

  it('retains the previous valid draft and reports structured invalid edits', () => {
    const project = makeProject()
    const store = usePracticeStore()
    loadProject(store, project)
    expect(store.nudgeAlignmentOffset(0.1)).toBe(false)
    expect(store.alignmentEditError).toContain('manual anchor')
    expect(store.alignmentDraft).toEqual(createProvisionalAlignment())
    expect(store.isAlignmentDirty).toBe(false)

    expect(store.pinSelectedBeat(4, 99)).toBe(false)
    expect(store.alignmentEditError).toContain('Source Audio duration')
    expect(store.alignmentDraft).toEqual(createProvisionalAlignment())

    expect(store.pinSelectedBeat(4, 2)).toBe(true)
    const valid = store.alignmentDraft
    expect(store.alignmentEditError).toBeNull()
    expect(store.nudgeAlignmentTempoScale(r(0))).toBe(false)
    expect(store.alignmentDraft).toEqual(valid)
    expect(store.alignmentEditError).not.toBeNull()
  })

  it('requires confirmation before leaving dirty alignment and confirms reset increments the candidate revision', async () => {
    const project = makeProject()
    const store = usePracticeStore()
    loadProject(store, project)
    expect(store.pinSelectedBeat(4, 2)).toBe(true)
    expect(store.pinSelectedBeat(4, 2.5)).toBe(true)

    store.goToLibrary()
    expect(store.view).toBe(VIEWS.PROJECT)
    expect(store.pendingLeaveAction).toEqual({ type: 'library' })
    store.cancelPendingLeave()
    expect(store.pendingLeaveAction).toBeNull()
    expect(store.view).toBe(VIEWS.PROJECT)

    store.openProject('project-2')
    expect(store.pendingLeaveAction).toEqual({ type: 'open-project', projectId: 'project-2' })
    store.cancelPendingLeave()

    store.requestResetAlignment()
    expect(store.isResetAlignmentConfirmOpen).toBe(true)
    store.confirmResetAlignment()
    expect(store.isResetAlignmentConfirmOpen).toBe(false)
    expect(store.alignmentDraft).toEqual({
      anchorRevision: 3,
      tempoScale: r(1),
      anchors: [],
    })
    expect(store.isAlignmentDirty).toBe(true)

    const saved = makeProject('project-1', store.alignmentDraft!, '2026-01-04T00:00:00Z')
    apiMocks.updatePracticeAlignment.mockResolvedValue(saved)
    await expect(store.saveAlignment()).resolves.toBe(true)
    expect(store.isAlignmentDirty).toBe(false)

    const other = makeProject('project-2')
    apiMocks.fetchPracticeProject.mockResolvedValue(other)
    expect(store.pinSelectedBeat(4, 2)).toBe(true)
    store.goToLibrary()
    expect(store.pendingLeaveAction).toEqual({ type: 'library' })
    store.confirmPendingLeave()
    expect(store.view).toBe(VIEWS.LIBRARY)
    expect(store.activeProject).toBeNull()
    expect(store.alignmentDraft).toBeNull()
    expect(store.isAlignmentDirty).toBe(false)
  })

  it('restores session defaults when loading another project', async () => {
    const project = makeProject()
    const store = usePracticeStore()
    const other = makeProject(
      'project-2',
      {
        anchorRevision: 5,
        tempoScale: r(3, 2),
        anchors: [{ scoreBeat: r(4), sourceSeconds: 2.25, id: 'anchor-1' }],
      },
    )
    apiMocks.fetchPracticeProject.mockResolvedValue(other)
    loadProject(store, project)
    store.pinSelectedBeat(4, 1)
    store.setSyncMode(true)
    store.openProject('project-2')
    expect(store.pendingLeaveAction).toEqual({ type: 'open-project', projectId: 'project-2' })
    store.confirmPendingLeave()
    await Promise.resolve()
    await Promise.resolve()
    expect(store.activeProjectId).toBe('project-2')
    expect(store.alignmentDraft).toEqual(other.alignment)
    expect(store.isSyncMode).toBe(false)
    expect(store.alignmentEditError).toBeNull()
    expect(store.alignmentSaveError).toBeNull()
    expect(store.isAlignmentDirty).toBe(false)
  })
})
