import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES, HTTP_STATUS } from '~/lib/constants'
import type { PracticePreviewNote, PracticeProjectSummary } from '~/lib/practice-schemas'

export const PRACTICE_MAX_AUDIO_MB = 20
export const PRACTICE_MAX_AUDIO_BYTES = PRACTICE_MAX_AUDIO_MB * 1024 * 1024
export const PRACTICE_MAX_AUDIO_SECONDS = 60
export const PRACTICE_SUPPORTED_AUDIO_EXTENSIONS = new Set(['wav', 'mp3', 'm4a', 'ogg', 'flac'])
export const PRACTICE_AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.ogg,.flac'
export const PRACTICE_MIDI_ACCEPT = '.mid,.midi,audio/midi,audio/x-midi'
export const PRACTICE_AUDIO_FORMATS = 'WAV, MP3, M4A, OGG, FLAC'
export const PRACTICE_AUDIO_LIMITS = `up to ${PRACTICE_MAX_AUDIO_SECONDS} seconds and ${PRACTICE_MAX_AUDIO_MB} MB`
export const PRACTICE_AUDIO_FORMAT_SUMMARY = `${PRACTICE_AUDIO_FORMATS} · ${PRACTICE_AUDIO_LIMITS}`
export const PRACTICE_AUDIO_ERROR_MESSAGES = {
  INVALID_AUDIO: 'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
  AUDIO_TOO_LARGE: `Audio files must be ${PRACTICE_MAX_AUDIO_MB} MB or smaller.`,
} as const

export function validatePracticeAudioUpload(file: File): ApiRequestError | null {
  const lowerName = file.name.toLowerCase()
  const dotIndex = lowerName.lastIndexOf('.')
  const extension = dotIndex > 0 ? lowerName.slice(dotIndex + 1) : ''
  if (!PRACTICE_SUPPORTED_AUDIO_EXTENSIONS.has(extension) || file.size === 0) {
    return new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.INVALID_AUDIO,
      PRACTICE_AUDIO_ERROR_MESSAGES.INVALID_AUDIO,
    )
  }
  if (file.size > PRACTICE_MAX_AUDIO_BYTES) {
    return new ApiRequestError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.AUDIO_TOO_LARGE,
      PRACTICE_AUDIO_ERROR_MESSAGES.AUDIO_TOO_LARGE,
    )
  }
  return null
}

export function validateMidiFile(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  if (!lowerName.endsWith('.mid') && !lowerName.endsWith('.midi')) {
    return 'Choose a Standard MIDI File (.mid or .midi).'
  }
  if (file.size === 0) return 'The MIDI file is empty.'
  return null
}

export function formatRational(value: { numerator: number; denominator: number }): string {
  if (value.denominator === 1) return String(value.numerator)
  return `${value.numerator}/${value.denominator}`
}

export function formatRationalNumber(value: { numerator: number; denominator: number }): string {
  if (value.denominator === 0) return '—'
  return (value.numerator / value.denominator).toFixed(2).replace(/\.?0+$/, '')
}

export function formatPracticeNotePosition(note: PracticePreviewNote): string {
  if (!note.position) return 'Unmapped'
  return `String ${note.position.string} · Fret ${note.position.fret}`
}

export function matchesPracticeProjectSearch(
  summary: PracticeProjectSummary,
  query: string,
): boolean {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return [
    summary.name,
    summary.audioOriginalFilename,
    summary.tabTitle,
    summary.tabFormat,
    summary.tuningName,
  ].some((value) => value.toLowerCase().includes(normalized))
}

export function formatMeasureCount(count: number): string {
  return `${count} ${count === 1 ? 'measure' : 'measures'}`
}

export function formatNoteCount(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`
}
