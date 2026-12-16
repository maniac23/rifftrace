import { ApiRequestError } from '~/lib/api'
import { AUDIO_ERROR_MESSAGES } from '~/lib/copy'
import {
  ERROR_CODES,
  HTTP_STATUS,
  MAX_AUDIO_BYTES,
  SUPPORTED_AUDIO_EXTENSIONS,
} from '~/lib/constants'

export function validateAudioUpload(file: File): ApiRequestError | null {
  const lowerName = file.name.toLowerCase()
  const dotIndex = lowerName.lastIndexOf('.')
  const extension = dotIndex > 0 ? lowerName.slice(dotIndex + 1) : ''
  if (!SUPPORTED_AUDIO_EXTENSIONS.has(extension) || file.size === 0) {
    return new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.INVALID_AUDIO,
      AUDIO_ERROR_MESSAGES.INVALID_AUDIO,
    )
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return new ApiRequestError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.AUDIO_TOO_LARGE,
      AUDIO_ERROR_MESSAGES.AUDIO_TOO_LARGE,
    )
  }
  return null
}
