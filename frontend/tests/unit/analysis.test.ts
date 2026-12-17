import { describe, expect, it } from 'vitest'
import {
  ANALYSIS_FIELD_LABELS,
  analysisDraftFromSettings,
  formatAnalysisSummary,
  isAnalysisDraftDirty,
  parseAnalysisDraft,
} from '../../app/lib/analysis'

const settings = {
  onsetThreshold: 0.5,
  frameThreshold: 0.3,
  minimumNoteLengthMs: 125,
  lowConfidenceThreshold: 0.5,
}

describe('analysis settings helpers', () => {
  it('formats current values and clear labels with units', () => {
    expect(analysisDraftFromSettings(settings)).toEqual({
      onsetThreshold: '0.5',
      frameThreshold: '0.3',
      minimumNoteLengthMs: '125',
      lowConfidenceThreshold: '0.5',
    })
    expect(formatAnalysisSummary(settings)).toBe(
      'Onset 0.5 · Frame 0.3 · Min note 125 ms · Low confidence 0.5',
    )
    expect(ANALYSIS_FIELD_LABELS.minimumNoteLengthMs).toBe('Minimum note length (ms)')
    expect(ANALYSIS_FIELD_LABELS.lowConfidenceThreshold).toBe('Low-confidence threshold (0–1)')
  })

  it('parses valid threshold drafts and trims whitespace', () => {
    expect(
      parseAnalysisDraft({
        onsetThreshold: ' 0.42 ',
        frameThreshold: '0.24',
        minimumNoteLengthMs: '90',
        lowConfidenceThreshold: '0',
      }),
    ).toEqual({
      values: {
        onsetThreshold: 0.42,
        frameThreshold: 0.24,
        minimumNoteLengthMs: 90,
        lowConfidenceThreshold: 0,
      },
      errors: {},
    })
  })

  it('rejects empty, non-numeric, and out-of-range thresholds', () => {
    const result = parseAnalysisDraft({
      onsetThreshold: '',
      frameThreshold: '1.2',
      minimumNoteLengthMs: '0',
      lowConfidenceThreshold: 'loud',
    })
    expect(result.values).toBeNull()
    expect(result.errors).toEqual({
      onsetThreshold: 'Enter a number from 0 to 1.',
      frameThreshold: 'Enter a number from 0 to 1.',
      minimumNoteLengthMs: 'Enter a number greater than 0.',
      lowConfidenceThreshold: 'Enter a number from 0 to 1.',
    })
  })

  it('detects draft changes numerically', () => {
    const base = analysisDraftFromSettings(settings)
    expect(isAnalysisDraftDirty(base, settings)).toBe(false)
    expect(isAnalysisDraftDirty({ ...base, onsetThreshold: '0.50' }, settings)).toBe(false)
    expect(isAnalysisDraftDirty({ ...base, onsetThreshold: '0.51' }, settings)).toBe(true)
    expect(isAnalysisDraftDirty({ ...base, onsetThreshold: '' }, settings)).toBe(true)
  })
})
