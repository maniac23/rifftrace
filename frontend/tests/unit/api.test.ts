import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiRequestError,
  deleteProject,
  fetchProject,
  fetchProjects,
  updateProjectTitle,
} from '../../app/lib/api'
import { validateProjectTitle } from '../../app/lib/project'

const project = {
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
