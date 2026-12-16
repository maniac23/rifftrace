import { describe, expect, it } from 'vitest'
import {
  formatDuration,
  formatTempo,
  formatTempoConfidence,
  matchesProjectSearch,
  tuningSequence,
} from '../../app/lib/format'
import type { ProjectSummary } from '../../app/lib/schemas'

const summary: ProjectSummary = {
  id: 'proj_123',
  title: 'E minor riff',
  createdAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:00:00.000Z',
  originalFilename: 'riff.wav',
  format: 'wav',
  durationSec: 12.4,
  tempoBpm: 120,
  tuningName: 'Standard E',
  noteCount: 0,
}

describe('format helpers', () => {
  it('formats musical metadata for the UI', () => {
    expect(formatDuration(1)).toBe('1 s')
    expect(formatDuration(12.4)).toBe('12.4 s')
    expect(formatTempo(120)).toBe('120 BPM')
    expect(formatTempo(92.5)).toBe('92.5 BPM')
    expect(formatTempoConfidence(0.9)).toBe('Detected · 90% confidence')
    expect(formatTempoConfidence(null)).toBe('Manual')
    expect(
      tuningSequence({
        id: 'standard',
        name: 'Standard E',
        strings: [
          { string: 1, openPitch: 64 },
          { string: 6, openPitch: 40 },
          { string: 2, openPitch: 59 },
          { string: 5, openPitch: 45 },
          { string: 3, openPitch: 55 },
          { string: 4, openPitch: 50 },
        ],
      }),
    ).toBe('E A D G B E')
  })

  it('searches title, filename, tuning, and format only', () => {
    expect(matchesProjectSearch(summary, '')).toBe(true)
    expect(matchesProjectSearch(summary, 'MINOR')).toBe(true)
    expect(matchesProjectSearch(summary, 'riff.wav')).toBe(true)
    expect(matchesProjectSearch(summary, 'standard')).toBe(true)
    expect(matchesProjectSearch(summary, 'wav')).toBe(true)
    expect(matchesProjectSearch(summary, 'artist')).toBe(false)
  })
})
