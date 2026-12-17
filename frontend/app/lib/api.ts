import type { AnalysisThresholds } from '~/lib/analysis'
import { ERROR_CODES, HTTP_STATUS, NETWORK_ERROR_STATUS } from '~/lib/constants'
import { fallbackExportFilename, type ProjectExportFormat } from '~/lib/exports'
import {
  errorEnvelopeSchema,
  projectListSchema,
  projectSchema,
  type AudioMetadata,
  type Note,
  type Position,
  type Project,
  type ProjectSummary,
  type QuantizationSettings,
  type Tempo,
  type TimeSignature,
  type Tuning,
} from '~/lib/schemas'
import type { BuiltinTuningId } from '~/lib/tunings'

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

export function formatApiError(error: ApiRequestError, meta?: string): string {
  const details = error.details?.length ? ` ${error.details.join(' ')}` : ''
  return `${error.message}${details}${meta ? ` (${meta})` : ''}`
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
const INVALID_PROJECT_MESSAGE = 'The server returned an invalid project response.'
const INVALID_PROJECT_LIST_MESSAGE = 'The server returned an invalid project list response.'

async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new ApiRequestError(
      NETWORK_ERROR_STATUS,
      ERROR_CODES.INTERNAL_ERROR,
      NETWORK_ERROR_MESSAGE,
    )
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
      INVALID_PROJECT_MESSAGE,
    )
  }
  return parsed.data
}

async function readProjectResponse(response: Response): Promise<Project> {
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  return parseProject(await readJson(response, INVALID_PROJECT_MESSAGE))
}

export async function fetchProjects(baseUrl: string): Promise<ProjectSummary[]> {
  const response = await request(`${baseUrl}/api/projects`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, INVALID_PROJECT_LIST_MESSAGE)
  const parsed = projectListSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_PROJECT_LIST_MESSAGE,
    )
  }
  return parsed.data
}

export async function fetchProject(baseUrl: string, projectId: string): Promise<Project> {
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    headers: { Accept: 'application/json' },
  })
  return readProjectResponse(response)
}

export function projectAudioUrl(baseUrl: string, projectId: string): string {
  return `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/audio`
}

export type AnalysisSettingsUpdate = AnalysisThresholds

export type AnalyzeProjectInput = {
  analysis?: AnalysisSettingsUpdate
  tempo?: Pick<Tempo, 'bpm'> & { source: 'manual' }
}

export type ProjectSettingsUpdate = {
  title?: string
  tempo?: Pick<Tempo, 'bpm'> & { source: 'manual' }
  timeSignature?: TimeSignature
  quantization?: QuantizationSettings
  analysis?: AnalysisSettingsUpdate
}

export async function updateProjectSettings(
  baseUrl: string,
  projectId: string,
  updates: ProjectSettingsUpdate,
): Promise<Project> {
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  })
  return readProjectResponse(response)
}

export async function quantizeProject(
  baseUrl: string,
  projectId: string,
  quantization: QuantizationSettings,
): Promise<Project> {
  const response = await request(
    `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/quantize`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(quantization),
    },
  )
  return readProjectResponse(response)
}

export async function analyzeProject(
  baseUrl: string,
  projectId: string,
  input: AnalyzeProjectInput = {},
): Promise<Project> {
  const response = await request(
    `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/analyze`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return readProjectResponse(response)
}

export async function updateProjectTitle(
  baseUrl: string,
  projectId: string,
  title: string,
): Promise<Project> {
  return updateProjectSettings(baseUrl, projectId, { title: title.trim() })
}

function sameAudioMetadata(left: AudioMetadata, right: AudioMetadata): boolean {
  const leftEntries = Object.entries(left).sort(([first], [second]) => first.localeCompare(second))
  const rightEntries = Object.entries(right).sort(([first], [second]) =>
    first.localeCompare(second),
  )
  return JSON.stringify(leftEntries) === JSON.stringify(rightEntries)
}

function sameImmutableProjectFields(restored: Project, source: Project): boolean {
  return (
    restored.id === source.id &&
    restored.createdAt === source.createdAt &&
    sameAudioMetadata(restored.audio, source.audio)
  )
}

export async function restoreProject(
  baseUrl: string,
  projectId: string,
  project: Project,
): Promise<Project> {
  if (project.id !== projectId) {
    throw new ApiRequestError(
      HTTP_STATUS.UNPROCESSABLE_ENTITY,
      ERROR_CODES.VALIDATION_ERROR,
      'The project snapshot does not match the open project.',
    )
  }
  const response = await request(`${baseUrl}/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  })
  const restored = await readProjectResponse(response)
  if (!sameImmutableProjectFields(restored, project)) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_PROJECT_MESSAGE,
    )
  }
  return restored
}

export type TuningChangeInput =
  | { tuningId: BuiltinTuningId }
  | { tuning: Tuning }

export async function updateProjectTuning(
  baseUrl: string,
  projectId: string,
  input: TuningChangeInput,
): Promise<Project> {
  const response = await request(
    `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/tuning`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return readProjectResponse(response)
}

export type NotePositionInput = Pick<Position, 'string' | 'fret'> & { locked?: boolean }

type NoteContent = Pick<Note, 'pitch' | 'startBeat' | 'durationBeats' | 'velocity'>

export type NoteCreateInput = Pick<NoteContent, 'pitch'> &
  Partial<Omit<NoteContent, 'pitch'>> & {
    position?: NotePositionInput
  }

export type NoteUpdateInput = Partial<NoteContent> & {
  position?: NotePositionInput
  reviewStatus?: Note['reviewStatus']
}

function noteUrl(baseUrl: string, projectId: string, noteId?: string): string {
  const base = `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/notes`
  return noteId === undefined ? base : `${base}/${encodeURIComponent(noteId)}`
}

export async function createNote(
  baseUrl: string,
  projectId: string,
  input: NoteCreateInput,
): Promise<Project> {
  const response = await request(noteUrl(baseUrl, projectId), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return readProjectResponse(response)
}

export async function updateNote(
  baseUrl: string,
  projectId: string,
  noteId: string,
  input: NoteUpdateInput,
): Promise<Project> {
  const response = await request(noteUrl(baseUrl, projectId, noteId), {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return readProjectResponse(response)
}

export async function deleteNote(
  baseUrl: string,
  projectId: string,
  noteId: string,
): Promise<Project> {
  const response = await request(noteUrl(baseUrl, projectId, noteId), {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  return readProjectResponse(response)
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

export interface ProjectExportDownload {
  blob: Blob
  filename: string
}

function parseAttachmentFilename(header: string | null): string | null {
  if (!header) return null
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim())
    } catch {
      // Fall through to the plain filename parameter when decoding fails.
    }
  }
  const quotedMatch = /filename="((?:\\.|[^"])*)"/i.exec(header)
  if (quotedMatch?.[1]) {
    return quotedMatch[1].replace(/\\(.)/g, '$1').trim()
  }
  const plainMatch = /filename=([^;]+)/i.exec(header)
  return plainMatch?.[1]?.trim().replace(/^"|"$/g, '') || null
}

export async function downloadProjectExport(
  baseUrl: string,
  projectId: string,
  format: ProjectExportFormat,
): Promise<ProjectExportDownload> {
  const response = await request(
    `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/export?format=${format}`,
    {
      headers: {
        Accept: format === 'json' ? 'application/json' : 'audio/midi',
      },
    },
  )
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      'The server returned an invalid export response.',
    )
  }
  const filename =
    parseAttachmentFilename(response.headers.get('Content-Disposition')) ??
    fallbackExportFilename(format)
  return { blob, filename }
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
      reject(
        new ApiRequestError(NETWORK_ERROR_STATUS, ERROR_CODES.INTERNAL_ERROR, NETWORK_ERROR_MESSAGE),
      )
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
