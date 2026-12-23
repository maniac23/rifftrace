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
