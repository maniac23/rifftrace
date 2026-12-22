import { z } from 'zod'
import { tuningSchema } from '~/lib/schemas'

export const practiceRationalSchema = z.strictObject({
  numerator: z.number().int(),
  denominator: z.number().int().min(1),
})

export const practicePositionSchema = z.strictObject({
  string: z.number().int().min(1).max(6),
  fret: z.number().int().min(0).max(24),
})

export const practiceTempoMapEntrySchema = z.strictObject({
  beat: practiceRationalSchema,
  bpm: practiceRationalSchema,
})

const practiceTimeSignatureValues = [2, 4, 8, 16] as const
const practiceTimeSignatureDenominatorSchema = z.union(
  practiceTimeSignatureValues.map((value) => z.literal(value)) as [
    z.ZodLiteral<2>,
    z.ZodLiteral<4>,
    z.ZodLiteral<8>,
    z.ZodLiteral<16>,
  ],
)

export const practiceTimeSignatureSchema = z.strictObject({
  numerator: z.number().int().min(1).max(16),
  denominator: practiceTimeSignatureDenominatorSchema,
})

export const practiceTimeSignatureMapEntrySchema = z.strictObject({
  beat: practiceRationalSchema,
  numerator: z.number().int().min(1).max(16),
  denominator: practiceTimeSignatureDenominatorSchema,
})

export const practiceMeasureSchema = z.strictObject({
  index: z.number().int().min(0),
  startBeat: practiceRationalSchema,
  durationBeats: practiceRationalSchema,
  timeSignature: practiceTimeSignatureSchema,
})

export const practiceSourceAudioSchema = z.strictObject({
  originalFilename: z.string(),
  format: z.string(),
  mimeType: z.string(),
  durationSec: z.number().positive(),
  sampleRate: z.literal(44100),
  channels: z.literal(1),
  bitDepth: z.literal(16),
  storedFile: z.literal('source.wav'),
  sizeBytes: z.number().int().nonnegative(),
  originalSizeBytes: z.number().int().nonnegative(),
})

export const practiceTupletSchema = z.strictObject({
  numerator: z.number().int().min(1).max(16),
  denominator: z.number().int().min(1).max(16),
})

export const practiceBendPointSchema = z.strictObject({
  offset: z.number().int().min(0).max(60),
  value: z.number().int().min(-48).max(48),
})

export const practiceNoteNotationSchema = z.strictObject({
  duration: z.string().nullable().optional(),
  dynamics: z.string().nullable().optional(),
  tieRole: z.enum(['none', 'origin', 'middle', 'destination']),
  tuplet: practiceTupletSchema.nullable().optional(),
  palmMute: z.boolean(),
  letRing: z.boolean(),
  hammerPull: z.enum(['none', 'origin', 'destination', 'both']),
  bendType: z.string().nullable().optional(),
  bendPoints: z.array(practiceBendPointSchema),
  slideInType: z.string().nullable().optional(),
  slideOutType: z.string().nullable().optional(),
  harmonicType: z.string().nullable().optional(),
  harmonicValue: z.number().min(0).max(48).nullable().optional(),
  vibrato: z.string().nullable().optional(),
  isStaccato: z.boolean(),
  isDead: z.boolean(),
  isGhost: z.boolean(),
  isAccentuated: z.boolean(),
})

export const practiceImportedNoteSchema = z.strictObject({
  id: z.string(),
  position: practicePositionSchema,
  startBeat: practiceRationalSchema,
  durationBeats: practiceRationalSchema,
  velocity: z.number().int(),
  notation: practiceNoteNotationSchema.nullable().optional(),
})

export const practiceImportedTrackSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  sourceChannel: z.number().int().nullable().optional(),
  tuning: tuningSchema,
  notes: z.array(practiceImportedNoteSchema),
})

export const practiceImportedTabSchema = z.strictObject({
  sourceFormat: z.string(),
  parser: z.string(),
  parserVersion: z.string(),
  title: z.string(),
  originalFilename: z.string(),
  sourceSha256: z.string(),
  encoding: z.string().nullable().optional(),
  writtenTempoMap: z.array(practiceTempoMapEntrySchema),
  timeSignatureMap: z.array(practiceTimeSignatureMapEntrySchema),
  measures: z.array(practiceMeasureSchema),
  tracks: z.array(practiceImportedTrackSchema),
  activeTrackId: z.string(),
})

export const practiceImportWarningSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
  count: z.number().int(),
  trackId: z.string().nullable().optional(),
  noteIds: z.array(z.string()),
})

export const practiceImportLossSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
  count: z.number().int(),
  noteIds: z.array(z.string()),
})

export const practiceExcludedNoteSchema = z.strictObject({
  noteId: z.string(),
  pitch: z.number().int(),
  reason: z.enum(['unmapped', 'user']),
})

export const practiceImportReportSchema = z.strictObject({
  sourceFormat: z.string(),
  parser: z.string(),
  parserVersion: z.string(),
  originalFilename: z.string(),
  sourceSha256: z.string(),
  unrolledMeasureCount: z.number().int().min(0),
  sourceMeasureCount: z.number().int().min(0),
  repeatExpansionCount: z.number().int().min(0),
  repeatFallback: z.boolean(),
  encoding: z.string().nullable().optional(),
  warnings: z.array(practiceImportWarningSchema),
  losses: z.array(practiceImportLossSchema),
  excludedNotes: z.array(practiceExcludedNoteSchema),
  tuningId: z.string().nullable().optional(),
  activeTrackId: z.string().nullable().optional(),
  mappingMode: z.literal('derived'),
})

export const practiceAlignmentAnchorSchema = z.strictObject({
  scoreBeat: practiceRationalSchema,
  sourceSeconds: z.number().finite().nonnegative(),
  id: z.string().nullable().optional(),
})

export const practiceAlignmentSchema = z
  .strictObject({
    anchorRevision: z.number().int().min(0),
    tempoScale: practiceRationalSchema,
    anchors: z.array(practiceAlignmentAnchorSchema),
  })
  .superRefine((alignment, context) => {
    const scale =
      alignment.tempoScale.denominator === 0
        ? Number.NaN
        : alignment.tempoScale.numerator / alignment.tempoScale.denominator
    if (!Number.isFinite(scale) || scale <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['tempoScale'],
        message: 'Tempo Scale must be a finite positive value.',
      })
    }
    if (alignment.anchors.length > 1) {
      context.addIssue({
        code: 'custom',
        path: ['anchors'],
        message: 'Slice 1 supports at most one manual Sync anchor.',
      })
    }
    if (
      alignment.anchors.length === 0
      && (alignment.tempoScale.numerator !== alignment.tempoScale.denominator)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['tempoScale'],
        message: 'Tempo Scale must be 1 when no manual anchor is present.',
      })
    }
    for (let index = 1; index < alignment.anchors.length; index += 1) {
      const previous = alignment.anchors[index - 1]!
      const current = alignment.anchors[index]!
      const beatOrder =
        current.scoreBeat.numerator * previous.scoreBeat.denominator
        - previous.scoreBeat.numerator * current.scoreBeat.denominator
      if (beatOrder <= 0 || current.sourceSeconds <= previous.sourceSeconds) {
        context.addIssue({
          code: 'custom',
          path: ['anchors', index],
          message: 'Anchors must be strictly ordered by score beat and Source Time.',
        })
      }
    }
  })

export const practiceManifestFileSchema = z.strictObject({
  sha256: z.string(),
  sizeBytes: z.number().int().nonnegative(),
})

export const practiceManifestSchema = z.strictObject({
  schemaVersion: z.literal(2),
  files: z.record(z.string(), practiceManifestFileSchema),
})

export const practiceProjectSchema = z.strictObject({
  schemaVersion: z.literal(2),
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  sourceAudio: practiceSourceAudioSchema,
  importedTab: practiceImportedTabSchema,
  importReport: practiceImportReportSchema,
  alignment: practiceAlignmentSchema,
  manifest: practiceManifestSchema,
})

export const practiceProjectSummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  audioDurationSec: z.number(),
  audioOriginalFilename: z.string(),
  tabFormat: z.string(),
  tabTitle: z.string(),
  measureCount: z.number().int().min(0),
  noteCount: z.number().int().min(0),
  tuningName: z.string(),
})

export const practiceProjectListSchema = z.array(practiceProjectSummarySchema)

export const practiceGuitarProDraftTempoChangeSchema = z.strictObject({
  beatOffset: practiceRationalSchema,
  bpm: practiceRationalSchema,
})

export const practiceGuitarProDraftMeasureSchema = z.strictObject({
  index: z.number().int().min(0),
  startBeat: practiceRationalSchema,
  durationBeats: practiceRationalSchema,
  timeSignature: practiceTimeSignatureSchema,
  isAnacrusis: z.boolean(),
  isRepeatStart: z.boolean(),
  isRepeatEnd: z.boolean(),
  repeatCount: z.number().int().min(1),
  alternateEndings: z.number().int().min(0).max(255),
  tempoChanges: z.array(practiceGuitarProDraftTempoChangeSchema),
})

export const practiceGuitarProDraftNoteSchema = z.strictObject({
  id: z.string(),
  position: practicePositionSchema,
  startBeat: practiceRationalSchema,
  durationBeats: practiceRationalSchema,
  velocity: z.number().int().min(1).max(127),
  notation: practiceNoteNotationSchema,
})

export const practiceGuitarProDraftTrackSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  sourceChannel: z.number().int().min(1).max(16).nullable(),
  tuning: tuningSchema,
  notes: z.array(practiceGuitarProDraftNoteSchema),
})

export const practiceGuitarProDraftSchema = z.strictObject({
  schemaVersion: z.literal(1),
  sourceFormat: z.enum(['gp3', 'gp4', 'gp5', 'gp6', 'gp7', 'gp8']),
  parser: z.literal('alphatab'),
  parserVersion: z.literal('1.9.0'),
  title: z.string(),
  encoding: z.string(),
  writtenTempoMap: z.array(practiceTempoMapEntrySchema),
  measures: z.array(practiceGuitarProDraftMeasureSchema),
  tracks: z.array(practiceGuitarProDraftTrackSchema),
  suggestedActiveTrackId: z.string().nullable(),
  warnings: z.array(practiceImportWarningSchema),
  losses: z.array(practiceImportLossSchema),
})

export const practiceTrackSummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  sourceChannel: z.number().int().nullable(),
  noteCount: z.number().int().min(0),
  unmappedCount: z.number().int().min(0),
})

export const practiceGuitarProPreviewSchema = z.strictObject({
  sourceSha256: z.string(),
  originalFilename: z.string(),
  title: z.string(),
  sourceFormat: z.string(),
  parser: z.string(),
  parserVersion: z.string(),
  encoding: z.string(),
  tracks: z.array(practiceTrackSummarySchema),
  activeTrackId: z.string(),
  tuning: tuningSchema,
  writtenTempoMap: z.array(practiceTempoMapEntrySchema),
  timeSignatureMap: z.array(practiceTimeSignatureMapEntrySchema),
  measures: z.array(practiceMeasureSchema),
  noteCount: z.number().int().min(0),
  sourceMeasureCount: z.number().int().min(0),
  repeatExpansionCount: z.number().int().min(0),
  repeatFallback: z.boolean(),
  importReport: practiceImportReportSchema,
})

export const practicePreviewNoteSchema = z.strictObject({
  id: z.string(),
  trackId: z.string(),
  pitch: z.number().int(),
  startBeat: practiceRationalSchema,
  durationBeats: practiceRationalSchema,
  velocity: z.number().int(),
  position: practicePositionSchema.nullable(),
  soundingPitch: z.number().int().nullable(),
  derived: z.literal(true),
  locked: z.literal(false),
  unmapped: z.boolean(),
  excluded: z.boolean(),
})

export const practiceMappingPreviewSchema = z.strictObject({
  tuning: tuningSchema,
  notes: z.array(practicePreviewNoteSchema),
  unmappedNoteIds: z.array(z.string()),
  excludedNoteIds: z.array(z.string()),
  mappedCount: z.number().int().min(0),
  unmappedCount: z.number().int().min(0),
})

export const practicePreviewResponseSchema = z.strictObject({
  sourceSha256: z.string(),
  originalFilename: z.string(),
  title: z.string(),
  sourceFormat: z.string(),
  tracks: z.array(practiceTrackSummarySchema),
  activeTrackId: z.string(),
  writtenTempoMap: z.array(practiceTempoMapEntrySchema),
  timeSignatureMap: z.array(practiceTimeSignatureMapEntrySchema),
  measures: z.array(practiceMeasureSchema),
  importReport: practiceImportReportSchema,
  tuning: tuningSchema.nullable(),
  mapping: practiceMappingPreviewSchema.nullable(),
  requiresTuning: z.boolean(),
})

export type PracticeRational = z.infer<typeof practiceRationalSchema>
export type PracticeAlignmentAnchor = z.infer<typeof practiceAlignmentAnchorSchema>
export type PracticeAlignment = z.infer<typeof practiceAlignmentSchema>
export type PracticePosition = z.infer<typeof practicePositionSchema>
export type PracticeTempoMapEntry = z.infer<typeof practiceTempoMapEntrySchema>
export type PracticeMeasure = z.infer<typeof practiceMeasureSchema>
export type PracticeSourceAudio = z.infer<typeof practiceSourceAudioSchema>
export type PracticeImportedNote = z.infer<typeof practiceImportedNoteSchema>
export type PracticeNoteNotation = z.infer<typeof practiceNoteNotationSchema>
export type PracticeImportedTrack = z.infer<typeof practiceImportedTrackSchema>
export type PracticeImportedTab = z.infer<typeof practiceImportedTabSchema>
export type PracticeImportWarning = z.infer<typeof practiceImportWarningSchema>
export type PracticeImportLoss = z.infer<typeof practiceImportLossSchema>
export type PracticeImportReport = z.infer<typeof practiceImportReportSchema>
export type PracticeProject = z.infer<typeof practiceProjectSchema>
export type PracticeProjectSummary = z.infer<typeof practiceProjectSummarySchema>
export type PracticeTrackSummary = z.infer<typeof practiceTrackSummarySchema>
export type PracticePreviewNote = z.infer<typeof practicePreviewNoteSchema>
export type PracticeMappingPreview = z.infer<typeof practiceMappingPreviewSchema>
export type PracticePreviewResponse = z.infer<typeof practicePreviewResponseSchema>
export type PracticeGuitarProDraft = z.infer<typeof practiceGuitarProDraftSchema>
export type PracticeGuitarProPreview = z.infer<typeof practiceGuitarProPreviewSchema>
