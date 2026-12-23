import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeProject,
  ApiRequestError,
  createNote,
  deleteNote,
  deleteProject,
  downloadProjectExport,
  fetchProject,
  fetchProjects,
  restoreProject,
  updateNote,
  updateProjectSettings,
  updateProjectTitle,
  updateProjectTuning,
} from '../../app/lib/api'
import { validateProjectTitle } from '../../app/lib/project'
import type { Project } from '../../app/lib/schemas'

const project: Project = {
  id: 'proj_1',
  title: 'Tight riff',
  createdAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:05:00.000Z',
  audio: {
    originalFilename: 'take.wav',
    mimeType: 'audio/wav',
    durationSec: 2.5,
    sampleRate: 44100,
    channels: 1,
    storedFile: 'source.wav',
  },
  tempo: { bpm: 120, source: 'detected', confidence: 0.8 },
  timeSignature: { numerator: 4, denominator: 4 },
  tuning: {
    id: 'standard',
    name: 'Standard E',
    strings: [
      { string: 6, openPitch: 40 },
      { string: 5, openPitch: 45 },
      { string: 4, openPitch: 50 },
      { string: 3, openPitch: 55 },
      { string: 2, openPitch: 59 },
      { string: 1, openPitch: 64 },
    ],
  },
  quantization: { enabled: true, grid: '1/16' },
  analysis: {
    onsetThreshold: 0.5,
    frameThreshold: 0.5,
    minimumNoteLengthMs: 80,
    lowConfidenceThreshold: 0.6,
    modelVersion: 'basic-pitch-0.4.0',
  },
  measures: [],
  notes: [],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('typed API client', () => {
  it('surfaces the canonical error envelope from JSON endpoints', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    await expect(fetchProject('http://api.test', 'proj_missing')).rejects.toMatchObject({
      status: 404,
      code: 'PROJECT_NOT_FOUND',
      message: 'Project not found.',
    })
  })

  it('rejects malformed project responses instead of trusting them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([{ title: 'Missing fields' }]), { status: 200 })),
    )

    await expect(fetchProjects('http://api.test')).rejects.toBeInstanceOf(ApiRequestError)
  })

  it('turns network failures into an actionable request error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    await expect(fetchProjects('http://api.test')).rejects.toMatchObject({
      status: 0,
      code: 'INTERNAL_ERROR',
      message: 'Could not reach the RiffTrace server. Check that it is running and try again.',
    })
  })

  it('sends a PATCH with the trimmed title and returns the updated project', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ...project, title: 'Renamed riff' }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const updated = await updateProjectTitle('http://api.test', 'proj_1', '  Renamed riff  ')

    expect(updated.title).toBe('Renamed riff')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: 'Renamed riff' }),
      }),
    )
  })

  it('PUTs a complete project snapshot for validated restore', async () => {
    const restoredProject = {
      ...project,
      title: 'Restored riff',
      updatedAt: '2026-12-16T10:10:00.000Z',
    }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(restoredProject), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const restored = await restoreProject('http://api.test', 'proj_1', project)

    expect(restored).toEqual(restoredProject)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(project),
      }),
    )
  })

  it('rejects restore responses that change immutable project fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ...project,
            audio: { ...project.audio, originalFilename: 'other.wav' },
          }),
          { status: 200 },
        ),
      ),
    )

    await expect(
      restoreProject('http://api.test', 'proj_1', project),
    ).rejects.toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'The server returned an invalid project response.',
    })
  })

  it('refuses to restore a snapshot for a different project id', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      restoreProject('http://api.test', 'proj_2', project),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('PATCHes analysis thresholds without sending a transcription payload', async () => {
    const analysis = {
      onsetThreshold: 0.45,
      frameThreshold: 0.25,
      minimumNoteLengthMs: 100,
      lowConfidenceThreshold: 0.75,
    }
    const updatedAnalysis = { ...project.analysis, ...analysis }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ...project, analysis: updatedAnalysis }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const updated = await updateProjectSettings('http://api.test', 'proj_1', { analysis })

    expect(updated.analysis).toEqual(updatedAnalysis)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ analysis }),
      }),
    )
  })

  it('POSTs confirmed analysis re-runs with optional threshold and tempo overrides', async () => {
    const analysis = {
      onsetThreshold: 0.4,
      frameThreshold: 0.2,
      minimumNoteLengthMs: 90,
      lowConfidenceThreshold: 0.8,
    }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(project), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await analyzeProject('http://api.test', 'proj_1', {
      analysis,
      tempo: { bpm: 104, source: 'manual' },
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1/analyze',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ analysis, tempo: { bpm: 104, source: 'manual' } }),
      }),
    )
  })

  it('PATCHes manual tempo and time signature settings and returns the updated project', async () => {
    const manualTempo = { bpm: 96, source: 'manual', confidence: null }
    const timeSignature: Project['timeSignature'] = { numerator: 3, denominator: 4 }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...project, tempo: manualTempo }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...project, timeSignature }), { status: 200 }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const tempoUpdated = await updateProjectSettings('http://api.test', 'proj_1', {
      tempo: { bpm: 96, source: 'manual' },
    })
    expect(tempoUpdated.tempo).toEqual(manualTempo)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tempo: { bpm: 96, source: 'manual' } }),
      }),
    )

    const meterUpdated = await updateProjectSettings('http://api.test', 'proj_1', {
      timeSignature,
    })
    expect(meterUpdated.timeSignature).toEqual(timeSignature)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ timeSignature }),
      }),
    )
  })

  it('surfaces PATCH validation and missing-project envelopes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid project settings.',
              details: ['title: must be 1-80 trimmed characters.'],
            },
          }),
          { status: 422 },
        ),
      ),
    )

    await expect(updateProjectTitle('http://api.test', 'proj_1', '')).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Invalid project settings.',
      details: ['title: must be 1-80 trimmed characters.'],
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
          }),
          { status: 404 },
        ),
      ),
    )

    await expect(updateProjectTitle('http://api.test', 'proj_missing', 'New')).rejects.toMatchObject(
      { status: 404, code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
    )
  })

  it('switches tuning with a POST and returns the updated project', async () => {
    const dropD = {
      id: 'drop-d',
      name: 'Drop D',
      strings: [
        { string: 6, openPitch: 38 },
        { string: 5, openPitch: 45 },
        { string: 4, openPitch: 50 },
        { string: 3, openPitch: 55 },
        { string: 2, openPitch: 59 },
        { string: 1, openPitch: 64 },
      ],
    }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ...project, tuning: dropD }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const updated = await updateProjectTuning('http://api.test', 'proj_1', { tuningId: 'drop-d' })

    expect(updated.tuning).toEqual(dropD)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://api.test/api/projects/proj_1/tuning',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tuningId: 'drop-d' }),
      }),
    )

    const custom = {
      id: 'custom',
      name: 'My Tuning',
      strings: [
        { string: 6, openPitch: 36 },
        { string: 5, openPitch: 45 },
        { string: 4, openPitch: 50 },
        { string: 3, openPitch: 55 },
        { string: 2, openPitch: 59 },
        { string: 1, openPitch: 64 },
      ],
    }
    await updateProjectTuning('http://api.test', 'proj_1', { tuning: custom })
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://api.test/api/projects/proj_1/tuning',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ tuning: custom }),
      }),
    )
  })

  it('surfaces tuning validation details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid project settings.',
              details: ['tuning.name: must be 1-80 trimmed characters.'],
            },
          }),
          { status: 422 },
        ),
      ),
    )

    await expect(
      updateProjectTuning('http://api.test', 'proj_1', { tuningId: 'standard' }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Invalid project settings.',
      details: ['tuning.name: must be 1-80 trimmed characters.'],
    })
  })

  it('deletes a project with DELETE and accepts an empty 204 response', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteProject('http://api.test', 'proj_1')).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('surfaces delete errors from the canonical envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
          }),
          { status: 404 },
        ),
      ),
    )

    await expect(deleteProject('http://api.test', 'proj_missing')).rejects.toMatchObject({
      status: 404,
      code: 'PROJECT_NOT_FOUND',
      message: 'Project not found.',
    })
  })

  it('creates, updates, and deletes notes with typed project responses', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(project), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      createNote('http://api.test', 'proj_1', {
        pitch: 64,
        startBeat: 0,
        durationBeats: 1,
        position: { string: 2, fret: 5 },
      }),
    ).resolves.toMatchObject({ id: 'proj_1' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://api.test/api/projects/proj_1/notes',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          pitch: 64,
          startBeat: 0,
          durationBeats: 1,
          position: { string: 2, fret: 5 },
        }),
      }),
    )

    await expect(
      updateNote('http://api.test', 'proj_1', 'note/1', {
        pitch: 62,
        position: { string: 3, fret: 7, locked: false },
      }),
    ).resolves.toMatchObject({ id: 'proj_1' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://api.test/api/projects/proj_1/notes/note%2F1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          pitch: 62,
          position: { string: 3, fret: 7, locked: false },
        }),
      }),
    )

    await expect(deleteNote('http://api.test', 'proj_1', 'note/1')).resolves.toMatchObject({
      id: 'proj_1',
    })
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'http://api.test/api/projects/proj_1/notes/note%2F1',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('surfaces note validation details and missing-note envelopes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid project settings.',
              details: ['position.fret: Input should be less than or equal to 24'],
            },
          }),
          { status: 422 },
        ),
      ),
    )

    await expect(
      updateNote('http://api.test', 'proj_1', 'note_1', {
        position: { string: 1, fret: 25 },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      details: ['position.fret: Input should be less than or equal to 24'],
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { code: 'NOTE_NOT_FOUND', message: 'Note not found.' } }),
          { status: 404 },
        ),
      ),
    )

    await expect(deleteNote('http://api.test', 'proj_1', 'note_missing')).rejects.toMatchObject({
      status: 404,
      code: 'NOTE_NOT_FOUND',
      message: 'Note not found.',
    })
  })
})

describe('project exports', () => {
  it('downloads a MIDI export as a blob using the server attachment filename', async () => {
    const fetchMock = vi.fn(async () =>
      new Response('MThd', {
        status: 200,
        headers: {
          'Content-Type': 'audio/midi',
          'Content-Disposition': 'attachment; filename="E minor riff.mid"',
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const download = await downloadProjectExport('http://api.test', 'proj_1', 'mid')

    expect(download.filename).toBe('E minor riff.mid')
    expect(await download.blob.text()).toBe('MThd')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/projects/proj_1/export?format=mid',
      expect.objectContaining({
        headers: { Accept: 'audio/midi' },
      }),
    )
  })

  it('downloads MusicXML and ASCII tablature with their media types', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('format=musicxml')) {
        return new Response('<score-partwise version="4.0" />', {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.recordare.musicxml+xml',
            'Content-Disposition': 'attachment; filename="E minor riff.musicxml"',
          },
        })
      }
      return new Response('Title: E minor riff\n', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="E minor riff.txt"',
        },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const musicxml = await downloadProjectExport('http://api.test', 'proj_1', 'musicxml')
    expect(musicxml.filename).toBe('E minor riff.musicxml')
    expect(await musicxml.blob.text()).toContain('score-partwise')
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://api.test/api/projects/proj_1/export?format=musicxml',
      expect.objectContaining({
        headers: { Accept: 'application/vnd.recordare.musicxml+xml' },
      }),
    )

    const ascii = await downloadProjectExport('http://api.test', 'proj_1', 'ascii')
    expect(ascii.filename).toBe('E minor riff.txt')
    expect(await ascii.blob.text()).toContain('Title: E minor riff')
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://api.test/api/projects/proj_1/export?format=ascii',
      expect.objectContaining({
        headers: { Accept: 'text/plain' },
      }),
    )
  })

  it('surfaces the canonical error envelope from export endpoints', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid project settings.',
              details: ['format: must be one of mid, musicxml, ascii, json.'],
            },
          }),
          { status: 422 },
        ),
      ),
    )

    await expect(
      downloadProjectExport('http://api.test', 'proj_1', 'json'),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Invalid project settings.',
      details: ['format: must be one of mid, musicxml, ascii, json.'],
    })
  })

  it('falls back to a safe filename when the attachment header is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    )

    const json = await downloadProjectExport('http://api.test', 'proj_1', 'json')
    expect(json.filename).toBe('project.json')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Title: tab\n', { status: 200 })),
    )
    const ascii = await downloadProjectExport('http://api.test', 'proj_1', 'ascii')
    expect(ascii.filename).toBe('project.txt')
  })
})

describe('project title validation', () => {
  it('trims input and accepts titles of 1 to 80 characters', () => {
    expect(validateProjectTitle('  My riff  ')).toEqual({ ok: true, value: 'My riff' })
    expect(validateProjectTitle('x'.repeat(80))).toEqual({ ok: true, value: 'x'.repeat(80) })
    expect(validateProjectTitle(`  ${'x'.repeat(80)}  `)).toEqual({
      ok: true,
      value: 'x'.repeat(80),
    })
  })

  it('rejects empty and overlong trimmed titles with clear messages', () => {
    expect(validateProjectTitle('   ')).toEqual({
      ok: false,
      message: 'Enter a project title.',
    })
    expect(validateProjectTitle('x'.repeat(81))).toEqual({
      ok: false,
      message: 'Title must be 80 characters or fewer.',
    })
  })
})
