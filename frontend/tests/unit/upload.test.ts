import { describe, expect, it } from 'vitest'
import { MAX_AUDIO_BYTES } from '../../app/lib/constants'
import { validateAudioUpload } from '../../app/lib/upload'

describe('client-side audio upload validation', () => {
  it('accepts supported non-empty files within the size limit', () => {
    const file = new File([new Uint8Array(1024)], 'riff.wav', { type: 'audio/wav' })

    expect(validateAudioUpload(file)).toBeNull()
  })

  it('rejects unsupported and empty files before upload', () => {
    const unsupported = new File(['not audio'], 'notes.txt', { type: 'text/plain' })
    const empty = new File([], 'empty.wav', { type: 'audio/wav' })

    expect(validateAudioUpload(unsupported)).toMatchObject({
      status: 400,
      code: 'INVALID_AUDIO',
      message: 'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
    })
    expect(validateAudioUpload(empty)).toMatchObject({
      status: 400,
      code: 'INVALID_AUDIO',
    })
  })

  it('rejects oversized files before upload', () => {
    const oversized = new File([new Uint8Array(MAX_AUDIO_BYTES + 1)], 'huge.wav', {
      type: 'audio/wav',
    })

    expect(validateAudioUpload(oversized)).toMatchObject({
      status: 413,
      code: 'AUDIO_TOO_LARGE',
      message: 'Audio files must be 25 MB or smaller.',
    })
  })
})
