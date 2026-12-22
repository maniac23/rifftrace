export const NORMALIZED_SAMPLE_RATE = 44100

export class WavFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WavFormatError'
  }
}

export interface DecodedMonoPcm16 {
  samples: Float32Array
  sampleRate: number
  durationSeconds: number
}

export interface WaveformPeaks {
  samplesPerBucket: number
  maximum: Float32Array
}

const WAV_HEADER_BYTES = 12
const CHUNK_HEADER_BYTES = 8
const PCM_FORMAT = 1
const MONO_CHANNELS = 1
const SIXTEEN_BIT_DEPTH = 16
const INT16_MAX = 32767
const INT16_MIN = -32768
const PEAK_BUCKET_COUNT = 1000

/**
 * Parses the backend's normalized source WAV directly into one mono Float32Array.
 * The returned samples array is the only retained copy of the audio; callers may
 * transfer its ArrayBuffer to an AudioWorklet without making another copy.
 */
export function decodeNormalizedMonoWav(buffer: ArrayBuffer): DecodedMonoPcm16 {
  if (buffer.byteLength < WAV_HEADER_BYTES + CHUNK_HEADER_BYTES) {
    throw new WavFormatError('The source WAV is truncated.')
  }

  const view = new DataView(buffer)
  const riff = readFourCc(view, 0)
  const wave = readFourCc(view, 8)
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new WavFormatError('The source file is not a RIFF/WAVE audio file.')
  }

  let offset = WAV_HEADER_BYTES
  let audioFormat = 0
  let channels = 0
  let sampleRate = 0
  let bitDepth = 0
  let dataOffset = -1
  let dataLength = 0

  while (offset + CHUNK_HEADER_BYTES <= buffer.byteLength) {
    const chunkId = readFourCc(view, offset)
    const chunkSize = view.getUint32(offset + 4, true)
    const bodyStart = offset + CHUNK_HEADER_BYTES
    const bodyEnd = Math.min(bodyStart + chunkSize, buffer.byteLength)

    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || bodyStart + 16 > buffer.byteLength) {
        throw new WavFormatError('The source WAV format chunk is invalid.')
      }
      audioFormat = view.getUint16(bodyStart, true)
      channels = view.getUint16(bodyStart + 2, true)
      sampleRate = view.getUint32(bodyStart + 4, true)
      bitDepth = view.getUint16(bodyStart + 14, true)
    } else if (chunkId === 'data') {
      dataOffset = bodyStart
      dataLength = bodyEnd - bodyStart
    }

    offset = bodyStart + chunkSize + (chunkSize % 2)
  }

  if (audioFormat !== PCM_FORMAT) {
    throw new WavFormatError('The source WAV must contain uncompressed PCM audio.')
  }
  if (channels !== MONO_CHANNELS) {
    throw new WavFormatError('The source WAV must be mono.')
  }
  if (sampleRate !== NORMALIZED_SAMPLE_RATE) {
    throw new WavFormatError('The source WAV must be sampled at 44.1 kHz.')
  }
  if (bitDepth !== SIXTEEN_BIT_DEPTH) {
    throw new WavFormatError('The source WAV must contain 16-bit PCM.')
  }
  if (dataOffset < 0) {
    throw new WavFormatError('The source WAV has no audio data chunk.')
  }

  const frameCount = Math.floor(dataLength / 2)
  const samples = new Float32Array(frameCount)
  for (let index = 0; index < frameCount; index += 1) {
    const sample = view.getInt16(dataOffset + index * 2, true)
    samples[index] = sample < 0 ? sample / -INT16_MIN : sample / INT16_MAX
  }

  return {
    samples,
    sampleRate,
    durationSeconds: frameCount / sampleRate,
  }
}

export function computeWaveformPeaks(
  samples: Float32Array,
  samplesPerBucket = Math.max(1, Math.ceil(samples.length / PEAK_BUCKET_COUNT)),
): WaveformPeaks {
  const bucketCount = Math.max(1, Math.ceil(samples.length / samplesPerBucket))
  const maximum = new Float32Array(bucketCount)
  for (let index = 0; index < samples.length; index += 1) {
    const bucket = Math.floor(index / samplesPerBucket)
    const magnitude = Math.abs(samples[index]!)
    if (magnitude > (maximum[bucket] ?? 0)) maximum[bucket] = magnitude
  }
  return { samplesPerBucket, maximum }
}

function readFourCc(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  )
}
