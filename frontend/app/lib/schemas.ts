import { z } from 'zod'

export const flagSchema = z.enum(['low-confidence', 'out-of-range', 'string-overlap'])

export const positionSchema = z.strictObject({
  string: z.number().int().min(1).max(6),
  fret: z.number().int().min(0).max(24),
  locked: z.boolean(),
})

export const tuningStringSchema = z.strictObject({
  string: z.number().int().min(1).max(6),
  openPitch: z.number().int().min(0).max(127),
})

export const tuningSchema = z
  .strictObject({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(80),
    strings: z.array(tuningStringSchema).length(6),
  })
  .superRefine((tuning, context) => {
    const order = tuning.strings.map((entry) => entry.string).join(',')
    if (order !== '6,5,4,3,2,1') {
      context.addIssue({
        code: 'custom',
        message: 'Tuning strings must contain each string 1-6 once, ordered 6 to 1.',
        path: ['strings'],
      })
    }
  })

export const TIME_SIGNATURE_DENOMINATORS = [2, 4, 8, 16] as const

export const timeSignatureSchema = z.strictObject({
  numerator: z.number().int().min(1).max(16),
  denominator: z.union([
    z.literal(TIME_SIGNATURE_DENOMINATORS[0]),
    z.literal(TIME_SIGNATURE_DENOMINATORS[1]),
    z.literal(TIME_SIGNATURE_DENOMINATORS[2]),
    z.literal(TIME_SIGNATURE_DENOMINATORS[3]),
  ]),
})

export const quantizationSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  grid: z.enum(['1/8', '1/16', '1/8T', '1/16T']),
})

export const analysisSettingsSchema = z.strictObject({
  onsetThreshold: z.number().min(0).max(1),
  frameThreshold: z.number().min(0).max(1),
  minimumNoteLengthMs: z.number().positive(),
  lowConfidenceThreshold: z.number().min(0).max(1),
  modelVersion: z.literal('basic-pitch-0.4.0'),
})

export const bendPointSchema = z.strictObject({
  offsetBeats: z.number().finite().min(0),
  semitones: z.number().finite().min(-12).max(12),
})

export const bendSchema = z.strictObject({
  points: z.array(bendPointSchema).min(2),
})

export const noteSchema = z
  .strictObject({
    id: z.string().min(1),
    pitch: z.number().int().min(0).max(127),
    startBeat: z.number().min(0),
    durationBeats: z.number().positive(),
    velocity: z.number().int().min(1).max(127),
    confidence: z.number().min(0).max(1).nullable(),
    source: z.enum(['detected', 'user']),
    reviewStatus: z.enum(['unreviewed', 'confirmed']),
    editedByUser: z.boolean(),
    position: positionSchema.nullable(),
    bend: bendSchema.nullable(),
    flags: z.array(flagSchema),
  })
  .superRefine((note, context) => {
    if (note.bend === null) return
    const points = note.bend.points
    const first = points[0]!
    const last = points[points.length - 1]!
    if (Math.abs(first.offsetBeats) > 1e-9) {
      context.addIssue({
        code: 'custom',
        message: 'Bend must start at offsetBeats 0.',
        path: ['bend', 'points', 0, 'offsetBeats'],
      })
    }
    for (let index = 1; index < points.length; index += 1) {
      if (points[index]!.offsetBeats <= points[index - 1]!.offsetBeats) {
        context.addIssue({
          code: 'custom',
          message: 'Bend point offsets must be strictly increasing.',
          path: ['bend', 'points', index, 'offsetBeats'],
        })
      }
    }
    if (Math.abs(last.offsetBeats - note.durationBeats) > 1e-9) {
      context.addIssue({
        code: 'custom',
        message: 'Bend must end at the note duration.',
        path: ['bend', 'points', points.length - 1, 'offsetBeats'],
      })
    }
  })

export const measureSchema = z.strictObject({
  index: z.number().int().min(0),
  startBeat: z.number().min(0),
  durationBeats: z.number().positive(),
})

export const audioMetadataSchema = z.strictObject({
  originalFilename: z.string().min(1),
  mimeType: z.string().min(1),
  durationSec: z.number().positive().max(60),
  sampleRate: z.literal(44100),
  channels: z.literal(1),
  storedFile: z.literal('source.wav'),
})

export const tempoSchema = z.strictObject({
  bpm: z.number().positive(),
  source: z.enum(['detected', 'manual']),
  confidence: z.number().min(0).max(1).nullable(),
})

export const projectSchema = z.strictObject({
  id: z.string().min(1),
  title: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => value === value.trim(), 'Title must be trimmed.'),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  audio: audioMetadataSchema,
  tempo: tempoSchema,
  timeSignature: timeSignatureSchema,
  tuning: tuningSchema,
  quantization: quantizationSettingsSchema,
  analysis: analysisSettingsSchema,
  measures: z.array(measureSchema),
  notes: z.array(noteSchema),
})

export const projectSummarySchema = z.strictObject({
  id: z.string().min(1),
  title: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => value === value.trim(), 'Title must be trimmed.'),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  originalFilename: z.string().min(1),
  format: z.string().min(1),
  durationSec: z.number().positive(),
  tempoBpm: z.number().positive(),
  tuningName: z.string().min(1),
  noteCount: z.number().int().min(0),
})

export const projectListSchema = z.array(projectSummarySchema)

export const healthSchema = z.strictObject({
  status: z.literal('ok'),
  ffmpeg: z.boolean(),
  transcriptionRuntime: z.string().min(1),
  version: z.string().min(1),
})

export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1),
    message: z.string(),
    details: z.array(z.string()).optional(),
  }),
})

export type Flag = z.infer<typeof flagSchema>
export type BendPoint = z.infer<typeof bendPointSchema>
export type BendCurve = z.infer<typeof bendSchema>
export type Position = z.infer<typeof positionSchema>
export type TuningString = z.infer<typeof tuningStringSchema>
export type Tuning = z.infer<typeof tuningSchema>
export type TimeSignature = z.infer<typeof timeSignatureSchema>
export type QuantizationSettings = z.infer<typeof quantizationSettingsSchema>
export type AnalysisSettings = z.infer<typeof analysisSettingsSchema>
export type Note = z.infer<typeof noteSchema>
export type Measure = z.infer<typeof measureSchema>
export type AudioMetadata = z.infer<typeof audioMetadataSchema>
export type Tempo = z.infer<typeof tempoSchema>
export type Project = z.infer<typeof projectSchema>
export type ProjectSummary = z.infer<typeof projectSummarySchema>
export type Health = z.infer<typeof healthSchema>
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>
