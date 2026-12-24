export const PROJECT_TITLE_MAX_LENGTH = 80

export type TitleValidation = { ok: true; value: string } | { ok: false; message: string }

export function validateProjectTitle(rawTitle: string): TitleValidation {
  const value = rawTitle.trim()
  if (value.length === 0) {
    return { ok: false, message: 'Enter a practice project name.' }
  }
  if (value.length > PROJECT_TITLE_MAX_LENGTH) {
    return { ok: false, message: `Practice project name must be ${PROJECT_TITLE_MAX_LENGTH} characters or fewer.` }
  }
  return { ok: true, value }
}
