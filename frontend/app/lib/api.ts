import { ERROR_CODES, HTTP_STATUS } from '~/lib/constants'
import {
  errorEnvelopeSchema,
  projectListSchema,
  projectSchema,
  type Project,
  type ProjectSummary,
} from '~/lib/schemas'

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details: string[] | undefined

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

function parseErrorResponse(status: number, bodyText: string): ApiRequestError {
  try {
    const parsed: unknown = JSON.parse(bodyText)
    const envelope = errorEnvelopeSchema.safeParse(parsed)
    if (envelope.success) {
      const { code, message, details } = envelope.data.error
      return new ApiRequestError(status, code, message, details)
    }
  } catch {
    // Fall through to a generic error when the response is not JSON.
  }
  return new ApiRequestError(
    status,
    ERROR_CODES.INTERNAL_ERROR,
    bodyText.trim() || 'The server returned an unexpected response.',
  )
}

const NETWORK_ERROR_MESSAGE =
  'Could not reach the RiffTrace server. Check that it is running and try again.'

async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new ApiRequestError(0, ERROR_CODES.INTERNAL_ERROR, NETWORK_ERROR_MESSAGE)
  }
}

async function readJson(response: Response, invalidMessage: string): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      invalidMessage,
    )
  }
}

function parseProject(payload: unknown): Project {
  const parsed = projectSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      'The server returned an invalid project response.',
    )
  }
  return parsed.data
}

export async function fetchProjects(baseUrl: string): Promise<ProjectSummary[]> {
  const response = await request(`${baseUrl}/api/projects`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, 'The server returned an invalid project list response.')
  const parsed = projectListSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      'The server returned an invalid project list response.',
    )
  }
  return parsed.data
}

export async function fetchProject(baseUrl: string, projectId: string): Promise<Project> {
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  return parseProject(await readJson(response, 'The server returned an invalid project response.'))
}

export async function updateProjectTitle(
  baseUrl: string,
  projectId: string,
  title: string,
): Promise<Project> {
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: title.trim() }),
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  return parseProject(await readJson(response, 'The server returned an invalid project response.'))
}

export async function deleteProject(baseUrl: string, projectId: string): Promise<void> {
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
}

export interface CreateProjectCallbacks {
  onProgress?: (percent: number) => void
}

export function createProject(
  baseUrl: string,
  file: File,
  callbacks: CreateProjectCallbacks = {},
): Promise<Project> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${baseUrl}/api/projects`)
    xhr.responseType = 'text'
    xhr.setRequestHeader('Accept', 'application/json')

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      const percent = Math.min(100, Math.round((event.loaded / event.total) * 100))
      callbacks.onProgress?.(percent)
    }
    xhr.upload.onload = () => callbacks.onProgress?.(100)
    xhr.onerror = () => {
      reject(new ApiRequestError(0, ERROR_CODES.INTERNAL_ERROR, NETWORK_ERROR_MESSAGE))
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(parseProject(JSON.parse(xhr.responseText) as unknown))
        } catch (error) {
          reject(
            error instanceof ApiRequestError
              ? error
              : new ApiRequestError(
                  HTTP_STATUS.INTERNAL_SERVER_ERROR,
                  ERROR_CODES.INTERNAL_ERROR,
                  'The server returned an invalid project response.',
                ),
          )
        }
        return
      }
      reject(parseErrorResponse(xhr.status, xhr.responseText))
    }

    const formData = new FormData()
    formData.append('audio', file, file.name)
    xhr.send(formData)
  })
}
