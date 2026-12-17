import { midiToNoteName } from '~/lib/format'
import type { Tuning, TuningString } from '~/lib/schemas'

export const BUILTIN_TUNINGS = [
  { id: 'standard', name: 'Standard E' },
  { id: 'drop-d', name: 'Drop D' },
  { id: 'half-step-down', name: 'Half-step down' },
  { id: 'dadgad', name: 'DADGAD' },
  { id: 'open-g', name: 'Open G' },
] as const satisfies readonly { id: string; name: string }[]

export type BuiltinTuningId = (typeof BUILTIN_TUNINGS)[number]['id']

export const CUSTOM_TUNING_ID = 'custom'
export const CUSTOM_TUNING_DEFAULT_NAME = 'Custom tuning'
export const CUSTOM_TUNING_NAME_MAX_LENGTH = 80
export const CUSTOM_TUNING_STRING_NUMBERS = [6, 5, 4, 3, 2, 1] as const
export const OPEN_PITCH_MIN = 0
export const OPEN_PITCH_MAX = 127

const INTEGER_PATTERN = /^[+-]?\d+$/

export interface CustomTuningDraft {
  name: string
  openPitches: Record<number, string>
}

export interface CustomTuningFieldErrors {
  name?: string
  openPitches: Partial<Record<number, string>>
}

export type CustomTuningValidation =
  | { ok: true; tuning: Tuning }
  | { ok: false; errors: CustomTuningFieldErrors }

export function isBuiltinTuningId(value: string): value is BuiltinTuningId {
  return BUILTIN_TUNINGS.some((tuning) => tuning.id === value)
}

export function parseOpenPitchInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (!INTEGER_PATTERN.test(trimmed)) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < OPEN_PITCH_MIN || value > OPEN_PITCH_MAX) return null
  return value
}

export function formatOpenPitchPreview(raw: string): string {
  const pitch = parseOpenPitchInput(raw)
  return pitch === null ? '—' : midiToNoteName(pitch)
}

export function validateCustomTuning(draft: CustomTuningDraft): CustomTuningValidation {
  const errors: CustomTuningFieldErrors = { openPitches: {} }
  const trimmedName = draft.name.trim()
  if (trimmedName.length === 0) {
    errors.name = 'Enter a tuning name.'
  } else if (trimmedName.length > CUSTOM_TUNING_NAME_MAX_LENGTH) {
    errors.name = `Tuning name must be ${CUSTOM_TUNING_NAME_MAX_LENGTH} characters or fewer.`
  }

  const strings: TuningString[] = []
  for (const stringNumber of CUSTOM_TUNING_STRING_NUMBERS) {
    const openPitch = parseOpenPitchInput(draft.openPitches[stringNumber] ?? '')
    if (openPitch === null) {
      errors.openPitches[stringNumber] = `Enter a whole number from ${OPEN_PITCH_MIN} to ${OPEN_PITCH_MAX}.`
      continue
    }
    strings.push({ string: stringNumber, openPitch })
  }

  if (errors.name || Object.keys(errors.openPitches).length > 0) {
    return { ok: false, errors }
  }

  return { ok: true, tuning: { id: CUSTOM_TUNING_ID, name: trimmedName, strings } }
}

export function draftFromTuning(tuning: Tuning): CustomTuningDraft {
  const openPitches: Record<number, string> = {}
  for (const stringNumber of CUSTOM_TUNING_STRING_NUMBERS) {
    const entry = tuning.strings.find((candidate) => candidate.string === stringNumber)
    openPitches[stringNumber] = entry ? String(entry.openPitch) : ''
  }
  return {
    name: tuning.id === CUSTOM_TUNING_ID ? tuning.name : CUSTOM_TUNING_DEFAULT_NAME,
    openPitches,
  }
}

export function emptyCustomTuningDraft(): CustomTuningDraft {
  return {
    name: CUSTOM_TUNING_DEFAULT_NAME,
    openPitches: Object.fromEntries(CUSTOM_TUNING_STRING_NUMBERS.map((number) => [number, ''])),
  }
}
