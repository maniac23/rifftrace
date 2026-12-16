export type FlagType = 'low-confidence' | 'out-of-range' | 'string-overlap'

export type ScenarioId = 'default' | 'low-confidence' | 'out-of-range' | 'string-overlap'

export type LibraryState = 'ready' | 'loading' | 'empty' | 'error'

export type UploadState = 'idle' | 'uploading' | 'analyzing' | 'failed'

export type ExportFormat = 'midi' | 'musicxml' | 'ascii' | 'json' | 'pdf' | 'gp7'

export interface NotePosition {
  /** 1 = highest-pitched string (high E in standard tuning), 6 = lowest */
  string: number
  fret: number
  locked: boolean
}

export interface Note {
  id: string
  /** MIDI pitch, 60 = C4 */
  pitch: number
  /** Quarter-note beats from the start of the project */
  startBeat: number
  durationBeats: number
  velocity: number
  /** 0–1 detection confidence */
  confidence: number
  source: 'detected' | 'user'
  position: NotePosition | null
  flags: FlagType[]
}

export interface Tuning {
  id: string
  name: string
  /** Open-string MIDI pitches ordered string 6 → string 1 (low → high) */
  openPitches: number[]
  builtin?: boolean
}

export interface TimeSignature {
  numerator: number
  denominator: number
}

export interface QuantizationSettings {
  enabled: boolean
  grid: '1/8' | '1/16'
}

export interface AnalysisSettings {
  noiseGateDb: number
  minNoteMs: number
  confidenceThreshold: number
  preferOpenStrings: boolean
}

export interface ProjectMeasure {
  index: number
  startBeat: number
  durationBeats: number
}

export interface Project {
  id: string
  title: string
  artist: string
  audioFile: string
  audioFormat: string
  durationSeconds: number
  tempo: number
  timeSignature: TimeSignature
  tuning: Tuning
  quantization: QuantizationSettings
  analysis: AnalysisSettings
  measures: ProjectMeasure[]
  notes: Note[]
  key: string
  updatedLabel: string
  status: 'transcribed' | 'needs-review'
  waveformSeed: number
}

export interface ToastItem {
  id: string
  title: string
  message?: string
  tone: 'neutral' | 'success' | 'error'
}

export const FLAG_META: Record<
  FlagType,
  { label: string; shortLabel: string; description: string; icon: string }
> = {
  'low-confidence': {
    label: 'Low confidence',
    shortLabel: 'Low confidence',
    description:
      'Detection confidence is below the analysis threshold. Verify the pitch and timing, or edit the note to confirm it.',
    icon: 'low',
  },
  'out-of-range': {
    label: 'Out of range',
    shortLabel: 'Out of range',
    description:
      'No string in the current tuning can play this pitch within 24 frets. Change the tuning, pitch, or place it manually on a string.',
    icon: 'out',
  },
  'string-overlap': {
    label: 'String overlap',
    shortLabel: 'String overlap',
    description:
      'This note shares a string with another note at the same time. Move a fret position, unlock one of the notes, or adjust timing.',
    icon: 'overlap',
  },
}

export const SCENARIO_META: Record<
  ScenarioId,
  { label: string; description: string }
> = {
  default: { label: 'Default', description: 'Clean transcription, no flags.' },
  'low-confidence': {
    label: 'Low confidence',
    description: 'Two detected notes sit below the confidence threshold.',
  },
  'out-of-range': {
    label: 'Out of range',
    description: 'One note sits above the highest playable fret and is omitted from tablature.',
  },
  'string-overlap': {
    label: 'String overlap',
    description: 'Two locked notes collide on the same string.',
  },
}
