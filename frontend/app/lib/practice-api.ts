import { ERROR_CODES, HTTP_STATUS, NETWORK_ERROR_STATUS } from '~/lib/constants'
import { ApiRequestError, formatApiError } from '~/lib/api'
import { errorEnvelopeSchema } from '~/lib/schemas'
import {
  practiceGuitarProDraftSchema,
  practiceGuitarProPreviewSchema,
  practicePreviewResponseSchema,
  practiceProjectListSchema,
  practiceProjectSchema,
  type PracticeAlignment,
  type PracticeGuitarProDraft,
  type PracticeGuitarProPreview,
  type PracticeImportReport,
  type PracticePreviewResponse,
  type PracticeProject,
  type PracticeProjectSummary,
} from '~/lib/practice-schemas'

const NETWORK_ERROR_MESSAGE =
  'Could not reach the RiffTrace server. Check that it is running and try again.'
const INVALID_PROJECT_MESSAGE = 'The server returned an invalid project response.'
const INVALID_PROJECT_LIST_MESSAGE = 'The server returned an invalid project list response.'
const INVALID_PREVIEW_MESSAGE = 'The server returned an invalid MIDI preview response.'
const INVALID_GP_PREVIEW_MESSAGE = 'The server returned an invalid Guitar Pro review response.'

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

async function readPracticeProjectResponse(response: Response): Promise<PracticeProject> {
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, INVALID_PROJECT_MESSAGE)
  const parsed = practiceProjectSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_PROJECT_MESSAGE,
    )
  }
  return parsed.data
}

export async function fetchPracticeProjects(baseUrl: string): Promise<PracticeProjectSummary[]> {
  const response = await request(`${baseUrl}/api/v2/projects`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, INVALID_PROJECT_LIST_MESSAGE)
  const parsed = practiceProjectListSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_PROJECT_LIST_MESSAGE,
    )
  }
  return parsed.data
}

export async function fetchPracticeProject(
  baseUrl: string,
  projectId: string,
): Promise<PracticeProject> {
  const response = await request(`${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}`, {
    headers: { Accept: 'application/json' },
  })
  return readPracticeProjectResponse(response)
}

export async function renamePracticeProject(
  baseUrl: string,
  projectId: string,
  name: string,
): Promise<PracticeProject> {
  const response = await request(`${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim() }),
  })
  return readPracticeProjectResponse(response)
}

export interface UpdatePracticeAlignmentInput {
  expectedAnchorRevision: number
  alignment: PracticeAlignment
}

export async function updatePracticeAlignment(
  baseUrl: string,
  projectId: string,
  input: UpdatePracticeAlignmentInput,
): Promise<PracticeProject> {
  const response = await request(
    `${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}/alignment`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedAnchorRevision: input.expectedAnchorRevision,
        alignment: input.alignment,
      }),
    },
  )
  return readPracticeProjectResponse(response)
}

export async function deletePracticeProject(baseUrl: string, projectId: string): Promise<void> {
  const response = await request(`${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
}

export interface MidiPreviewInput {
  tab: File
  tuningId?: string
  excludedNoteIds?: string[]
  activeTrackId?: string
}

export async function previewMidi(
  baseUrl: string,
  input: MidiPreviewInput,
): Promise<PracticePreviewResponse> {
  const form = new FormData()
  form.append('tab', input.tab, input.tab.name)
  if (input.tuningId) form.append('tuningId', input.tuningId)
  if (input.activeTrackId) form.append('activeTrackId', input.activeTrackId)
  if (input.excludedNoteIds && input.excludedNoteIds.length > 0) {
    form.append('excludedNoteIds', JSON.stringify(input.excludedNoteIds))
  }
  const response = await request(`${baseUrl}/api/v2/midi/preview`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, INVALID_PREVIEW_MESSAGE)
  const parsed = practicePreviewResponseSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_PREVIEW_MESSAGE,
    )
  }
  return parsed.data
}

export interface GuitarProPreviewInput {
  tab: File
  draft: PracticeGuitarProDraft
  activeTrackId?: string
  encoding?: string
}

export async function previewGuitarPro(
  baseUrl: string,
  input: GuitarProPreviewInput,
): Promise<PracticeGuitarProPreview> {
  const draft = practiceGuitarProDraftSchema.parse(input.draft)
  const form = new FormData()
  form.append('tab', input.tab, input.tab.name)
  form.append('draft', JSON.stringify(draft))
  if (input.activeTrackId) form.append('activeTrackId', input.activeTrackId)
  if (input.encoding) form.append('encoding', input.encoding)
  const response = await request(`${baseUrl}/api/v2/guitar-pro/preview`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
  })
  if (!response.ok) {
    throw parseErrorResponse(response.status, await response.text())
  }
  const payload = await readJson(response, INVALID_GP_PREVIEW_MESSAGE)
  const parsed = practiceGuitarProPreviewSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiRequestError(
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      INVALID_GP_PREVIEW_MESSAGE,
    )
  }
  return parsed.data
}

interface TabCommitFields {
  tab: File
  tuningId?: string
  excludedNoteIds: string[]
  tabSha256: string
  activeTrackId?: string
  draft?: PracticeGuitarProDraft
  report?: PracticeImportReport
  encoding?: string
}

export interface CreatePracticeProjectInput extends TabCommitFields {
  name: string
  audio: File
}

function appendTabCommitFields(form: FormData, input: TabCommitFields): void {
  form.append('tab', input.tab, input.tab.name)
  if (input.tuningId) form.append('tuningId', input.tuningId)
  if (input.activeTrackId) form.append('activeTrackId', input.activeTrackId)
  if (input.draft) {
    const draft = practiceGuitarProDraftSchema.parse(input.draft)
    form.append('draft', JSON.stringify(draft))
  }
  if (input.report) form.append('report', JSON.stringify(input.report))
  if (input.encoding) form.append('encoding', input.encoding)
  form.append('confirmed', 'true')
  form.append('excludedNoteIds', JSON.stringify(input.excludedNoteIds))
  form.append('tabSha256', input.tabSha256)
}

export async function createPracticeProject(
  baseUrl: string,
  input: CreatePracticeProjectInput,
): Promise<PracticeProject> {
  const form = new FormData()
  form.append('name', input.name.trim())
  form.append('audio', input.audio, input.audio.name)
  appendTabCommitFields(form, input)
  const response = await request(`${baseUrl}/api/v2/projects`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
  })
  return readPracticeProjectResponse(response)
}

export interface ReplacePracticeSourceAudioInput {
  audio: File
  expectedAnchorRevision?: number
}

export interface ReplacePracticeTabInput extends TabCommitFields {
  expectedAnchorRevision?: number
}

export async function replacePracticeSourceAudio(
  baseUrl: string,
  projectId: string,
  input: ReplacePracticeSourceAudioInput,
): Promise<PracticeProject> {
  const form = new FormData()
  form.append('audio', input.audio, input.audio.name)
  form.append('confirmed', 'true')
  if (input.expectedAnchorRevision !== undefined) {
    form.append('expectedAnchorRevision', String(input.expectedAnchorRevision))
  }
  const response = await request(
    `${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}/source-audio`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json' },
      body: form,
    },
  )
  return readPracticeProjectResponse(response)
}

export async function replacePracticeTab(
  baseUrl: string,
  projectId: string,
  input: ReplacePracticeTabInput,
): Promise<PracticeProject> {
  const form = new FormData()
  appendTabCommitFields(form, input)
  if (input.expectedAnchorRevision !== undefined) {
    form.append('expectedAnchorRevision', String(input.expectedAnchorRevision))
  }
  const response = await request(
    `${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}/tab`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json' },
      body: form,
    },
  )
  return readPracticeProjectResponse(response)
}

export function practiceAudioUrl(baseUrl: string, projectId: string): string {
  return `${baseUrl}/api/v2/projects/${encodeURIComponent(projectId)}/audio`
}

export { formatApiError }
