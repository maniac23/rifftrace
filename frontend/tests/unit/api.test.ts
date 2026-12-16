import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, fetchProject, fetchProjects } from '../../app/lib/api'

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
})
