export const API_TOKEN_META_NAME = 'rifftrace-api-token'
export const API_TOKEN_HEADER = 'X-RiffTrace-Token'

export function readApiToken(): string | null {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return null
  const meta = document.querySelector<HTMLMetaElement>(
    `meta[name="${API_TOKEN_META_NAME}"]`,
  )
  const token = meta?.content?.trim()
  return token ? token : null
}

function isSameOrigin(url: string): boolean {
  if (typeof window === 'undefined' || !window.location) return false
  try {
    return new URL(url, window.location.href).origin === window.location.origin
  } catch {
    return false
  }
}

export function apiRequestHeaders(url: string, headers?: HeadersInit): Headers {
  const result = new Headers(headers)
  const token = readApiToken()
  if (token && isSameOrigin(url)) result.set(API_TOKEN_HEADER, token)
  return result
}

export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url
  const token = readApiToken()
  if (!token || !isSameOrigin(url)) {
    return init === undefined ? fetch(input) : fetch(input, init)
  }
  return fetch(input, { ...init, headers: apiRequestHeaders(url, init?.headers) })
}
