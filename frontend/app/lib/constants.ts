export const ERROR_CODES = {
  INVALID_AUDIO: 'INVALID_AUDIO',
  AUDIO_TOO_LARGE: 'AUDIO_TOO_LARGE',
  AUDIO_TOO_LONG: 'AUDIO_TOO_LONG',
  PROJECT_NOT_FOUND: 'PROJECT_NOT_FOUND',
  NOTE_NOT_FOUND: 'NOTE_NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  ANALYSIS_FAILED: 'ANALYSIS_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const

export const NETWORK_ERROR_STATUS = 0

export const HTTP_STATUS = {
  BAD_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNPROCESSABLE_ENTITY: 422,
  INTERNAL_SERVER_ERROR: 500,
} as const

export const THEMES = {
  DARK: 'dark',
  LIGHT: 'light',
} as const

export type Theme = (typeof THEMES)[keyof typeof THEMES]

export const THEME_STORAGE_KEY = 'rifftrace-theme'

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024

export const SUPPORTED_AUDIO_EXTENSIONS = new Set(['wav', 'mp3', 'm4a', 'ogg', 'flac'])
