import { describe, expect, it } from 'vitest'
import {
  NORMALIZED_SAMPLE_RATE,
  WavFormatError,
  computeWaveformPeaks,
  decodeNormalizedMonoWav,
} from '~/lib/audio/pcm-wav'

function writeFourCc(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index))
  }
}

function makeWav(options: {
  format?: number
  channels?: number
  sampleRate?: number
  bitDepth?: number
  samples?: number[]
  omitData?: boolean
  includeOddJunkChunk?: boolean
} = {}): ArrayBuffer {
  const samples = options.samples ?? [-32768, 0, 16384, 32767]
  const fmtSize = 16
  const dataSize = samples.length * 2
  const junkSize = options.includeOddJunkChunk ? 3 : 0
  const junkTotal = junkSize > 0 ? 8 + junkSize + (junkSize % 2) : 0
  const totalSize = 12 + 8 + fmtSize + junkTotal + (options.omitData ? 0 : 8 + dataSize)
  const buffer = new ArrayBuffer(totalSize)
  const view = new DataView(buffer)
  writeFourCc(view, 0, 'RIFF')
  view.setUint32(4, totalSize - 8, true)
  writeFourCc(view, 8, 'WAVE')

  let offset = 12
  writeFourCc(view, offset, 'fmt ')
  view.setUint32(offset + 4, fmtSize, true)
  view.setUint16(offset + 8, options.format ?? 1, true)
  view.setUint16(offset + 10, options.channels ?? 1, true)
  view.setUint32(offset + 12, options.sampleRate ?? NORMALIZED_SAMPLE_RATE, true)
  view.setUint32(offset + 16, (options.sampleRate ?? NORMALIZED_SAMPLE_RATE) * 2, true)
  view.setUint16(offset + 20, 2, true)
  view.setUint16(offset + 22, options.bitDepth ?? 16, true)
  offset += 8 + fmtSize

  if (junkSize > 0) {
    writeFourCc(view, offset, 'JUNK')
    view.setUint32(offset + 4, junkSize, true)
    offset += 8 + junkSize + (junkSize % 2)
  }

  if (!options.omitData) {
    writeFourCc(view, offset, 'data')
    view.setUint32(offset + 4, dataSize, true)
    offset += 8
    for (const sample of samples) {
      view.setInt16(offset, sample, true)
      offset += 2
    }
  }
  return buffer
}

describe('normalized mono WAV decoding', () => {
  it('converts s16le PCM directly into one normalized Float32Array', () => {
    const wav = makeWav({ includeOddJunkChunk: true })
    const decoded = decodeNormalizedMonoWav(wav)

    expect(decoded.sampleRate).toBe(44100)
    expect(decoded.samples).toBeInstanceOf(Float32Array)
    const values = Array.from(decoded.samples)
    expect(values).toHaveLength(4)
    expect(values[0]).toBe(-1)
    expect(values[1]).toBe(0)
    expect(values[2]).toBeCloseTo(16384 / 32767, 6)
    expect(values[3]).toBe(1)
    expect(decoded.samples.buffer.byteLength).toBe(16)
    expect(decoded.durationSeconds).toBeCloseTo(4 / 44100, 9)
  })

  it('computes deterministic maximum peaks per bucket', () => {
    const peaks = computeWaveformPeaks(new Float32Array([0.1, -0.8, 0.3, 0.2, -0.4, 0.6]), 2)
    expect(peaks.samplesPerBucket).toBe(2)
    const maximum = Array.from(peaks.maximum)
    expect(maximum).toHaveLength(3)
    expect(maximum[0]).toBeCloseTo(0.8, 6)
    expect(maximum[1]).toBeCloseTo(0.3, 6)
    expect(maximum[2]).toBeCloseTo(0.6, 6)
  })

  it.each([
    ['truncated', () => new ArrayBuffer(8), /truncated/i],
    ['non-RIFF', () => {
      const wav = makeWav()
      new DataView(wav).setUint8(0, 0)
      return wav
    }, /RIFF\/WAVE/i],
    ['compressed format', () => makeWav({ format: 3 }), /uncompressed PCM/i],
    ['stereo', () => makeWav({ channels: 2 }), /mono/i],
    ['wrong sample rate', () => makeWav({ sampleRate: 48000 }), /44\.1 kHz/i],
    ['wrong bit depth', () => makeWav({ bitDepth: 24 }), /16-bit PCM/i],
    ['missing data', () => makeWav({ omitData: true }), /no audio data/i],
  ])('rejects %s source WAVs', (_label, createBuffer, message) => {
    expect(() => decodeNormalizedMonoWav(createBuffer())).toThrow(WavFormatError)
    expect(() => decodeNormalizedMonoWav(createBuffer())).toThrow(message)
  })
})
