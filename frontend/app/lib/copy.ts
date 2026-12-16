export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.ogg,.flac'
export const AUDIO_FORMATS = 'WAV, MP3, M4A, OGG, FLAC'
export const AUDIO_LIMITS = 'up to 60 seconds and 25 MB'
export const AUDIO_FORMAT_SUMMARY = `${AUDIO_FORMATS} · ${AUDIO_LIMITS}`
export const UPLOAD_HELPER = 'Drop a riff or choose an audio file to create a project.'

export const AUDIO_ERROR_MESSAGES = {
  INVALID_AUDIO: 'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
  AUDIO_TOO_LARGE: 'Audio files must be 25 MB or smaller.',
} as const
