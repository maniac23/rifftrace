import type { Project, ProjectSummary } from '~/lib/schemas'

export const PROJECT_TITLE_MAX_LENGTH = 80

export type TitleValidation = { ok: true; value: string } | { ok: false; message: string }

export function validateProjectTitle(rawTitle: string): TitleValidation {
  const value = rawTitle.trim()
  if (value.length === 0) {
    return { ok: false, message: 'Enter a project title.' }
  }
  if (value.length > PROJECT_TITLE_MAX_LENGTH) {
    return { ok: false, message: `Title must be ${PROJECT_TITLE_MAX_LENGTH} characters or fewer.` }
  }
  return { ok: true, value }
}

export function projectToSummary(project: Project): ProjectSummary {
  const filename = project.audio.originalFilename
  const extensionIndex = filename.lastIndexOf('.')
  const format = extensionIndex >= 0 ? filename.slice(extensionIndex + 1).toLowerCase() : 'audio'
  return {
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    originalFilename: filename,
    format,
    durationSec: project.audio.durationSec,
    tempoBpm: project.tempo.bpm,
    tuningName: project.tuning.name,
    noteCount: project.notes.length,
  }
}
