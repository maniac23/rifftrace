import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_TOKEN_HEADER, apiFetch, apiRequestHeaders, readApiToken } from '~/lib/local-api'

const ORIGIN = 'http://127.0.0.1:4321'

function stubTokenDocument(token: string | null): void {
  vi.stubGlobal('document', {
    querySelector: vi.fn(() => (token === null ? null : { content: token })),
  })
}

function stubBrowserWindow(): void {
  vi.stubGlobal('window', {
    location: { href: `${ORIGIN}/`, origin: ORIGIN },
  })
}

describe('local API bootstrap token', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the per-launch token from the served bootstrap meta tag', () => {
    stubTokenDocument(' launch-token ')
    stubBrowserWindow()
    expect(readApiToken()).toBe('launch-token')
    expect(apiRequestHeaders(`${ORIGIN}/api/health`).get(API_TOKEN_HEADER)).toBe('launch-token')
  })

  it('does not send a token to cross-origin URLs', () => {
    stubTokenDocument('launch-token')
    stubBrowserWindow()
    expect(apiRequestHeaders('http://evil.test/api/health').has(API_TOKEN_HEADER)).toBe(false)
    expect(apiRequestHeaders(`${ORIGIN}/api/health`).get(API_TOKEN_HEADER)).toBe('launch-token')
  })

  it('adds the token header while preserving caller headers in apiFetch', async () => {
    stubTokenDocument('launch-token')
    stubBrowserWindow()
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)

    await apiFetch('/api/v2/projects', { headers: { Accept: 'application/json' } })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/v2/projects')
    const headers = new Headers(init.headers)
    expect(headers.get(API_TOKEN_HEADER)).toBe('launch-token')
    expect(headers.get('Accept')).toBe('application/json')
  })

  it('keeps the original fetch arguments when no bootstrap token is present', async () => {
    stubTokenDocument(null)
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const init: RequestInit = { method: 'POST' }

    await apiFetch('/api/v2/projects', init)

    expect(fetchMock).toHaveBeenCalledWith('/api/v2/projects', init)
  })
})
