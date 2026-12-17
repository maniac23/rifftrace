import type { AnalysisSettings } from '~/lib/schemas'

export const ANALYSIS_FIELDS = [
  'onsetThreshold',
  'frameThreshold',
  'minimumNoteLengthMs',
  'lowConfidenceThreshold',
] as const

export type AnalysisField = (typeof ANALYSIS_FIELDS)[number]

export type AnalysisDraft = Record<AnalysisField, string>

export type AnalysisFieldErrors = Partial<Record<AnalysisField, string>>

export type AnalysisThresholds = Pick<AnalysisSettings, AnalysisField>

export const ANALYSIS_FIELD_LABELS: Record<AnalysisField, string> = {
  onsetThreshold: 'Onset threshold (0–1)',
  frameThreshold: 'Frame threshold (0–1)',
  minimumNoteLengthMs: 'Minimum note length (ms)',
  lowConfidenceThreshold: 'Low-confidence threshold (0–1)',
}

export const ANALYSIS_FIELD_METADATA: Record<
  AnalysisField,
  {
    id: string
    testId: string
    inputMode: 'numeric' | 'decimal'
    min?: number
    max?: number
    exclusiveMin?: true
    step: number
    validationMessage: string
  }
> = {
  onsetThreshold: {
    id: 'analysis-onset-threshold',
    testId: 'analysis-onset-threshold',
    inputMode: 'decimal',
    min: 0,
    max: 1,
    step: 0.01,
    validationMessage: 'Enter a number from 0 to 1.',
  },
  frameThreshold: {
    id: 'analysis-frame-threshold',
    testId: 'analysis-frame-threshold',
    inputMode: 'decimal',
    min: 0,
    max: 1,
    step: 0.01,
    validationMessage: 'Enter a number from 0 to 1.',
  },
  minimumNoteLengthMs: {
    id: 'analysis-minimum-note-length-ms',
    testId: 'analysis-minimum-note-length-ms',
    inputMode: 'decimal',
    min: 0,
    exclusiveMin: true,
    step: 1,
    validationMessage: 'Enter a number greater than 0.',
  },
  lowConfidenceThreshold: {
    id: 'analysis-low-confidence-threshold',
    testId: 'analysis-low-confidence-threshold',
    inputMode: 'decimal',
    min: 0,
    max: 1,
    step: 0.01,
    validationMessage: 'Enter a number from 0 to 1.',
  },
}

export function analysisDraftFromSettings(settings: AnalysisThresholds): AnalysisDraft {
  return {
    onsetThreshold: String(settings.onsetThreshold),
    frameThreshold: String(settings.frameThreshold),
    minimumNoteLengthMs: String(settings.minimumNoteLengthMs),
    lowConfidenceThreshold: String(settings.lowConfidenceThreshold),
  }
}

export function formatAnalysisSummary(settings: AnalysisThresholds): string {
  return `Onset ${settings.onsetThreshold} · Frame ${settings.frameThreshold} · Min note ${settings.minimumNoteLengthMs} ms · Low confidence ${settings.lowConfidenceThreshold}`
}

export function parseAnalysisDraft(draft: AnalysisDraft): {
  values: AnalysisThresholds | null
  errors: AnalysisFieldErrors
} {
  const errors: AnalysisFieldErrors = {}
  const values: Partial<AnalysisThresholds> = {}

  for (const field of ANALYSIS_FIELDS) {
    const metadata = ANALYSIS_FIELD_METADATA[field]
    const raw = draft[field].trim()
    if (!raw) {
      errors[field] = metadata.validationMessage
      continue
    }
    const value = Number(raw)
    const isBelowMin =
      metadata.min !== undefined &&
      (metadata.exclusiveMin ? value <= metadata.min : value < metadata.min)
    const isAboveMax = metadata.max !== undefined && value > metadata.max
    if (!Number.isFinite(value) || isBelowMin || isAboveMax) {
      errors[field] = metadata.validationMessage
      continue
    }
    values[field] = value
  }

  if (Object.keys(errors).length > 0) return { values: null, errors }
  return { values: values as AnalysisThresholds, errors }
}

export function isAnalysisDraftDirty(
  draft: AnalysisDraft,
  settings: AnalysisThresholds,
): boolean {
  return ANALYSIS_FIELDS.some((field) => {
    const raw = draft[field].trim()
    if (!raw) return true
    const value = Number(raw)
    return !Number.isFinite(value) || value !== settings[field]
  })
}
