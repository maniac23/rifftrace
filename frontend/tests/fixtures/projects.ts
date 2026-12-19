import type {
  Note,
  Position,
  Project,
  TimeSignature,
  Tuning,
} from '../../app/lib/schemas'

export const STANDARD_TUNING: Tuning = {
  id: 'standard',
  name: 'Standard E',
  strings: [
    { string: 6, openPitch: 40 },
    { string: 5, openPitch: 45 },
    { string: 4, openPitch: 50 },
    { string: 3, openPitch: 55 },
    { string: 2, openPitch: 59 },
    { string: 1, openPitch: 64 },
  ],
}

export const HALF_STEP_DOWN_TUNING: Tuning = {
  id: 'half-step-down',
  name: 'Half-step down',
  strings: [
    { string: 6, openPitch: 39 },
    { string: 5, openPitch: 44 },
    { string: 4, openPitch: 49 },
    { string: 3, openPitch: 54 },
    { string: 2, openPitch: 58 },
    { string: 1, openPitch: 63 },
  ],
}

export const DADGAD_TUNING: Tuning = {
  id: 'dadgad',
  name: 'DADGAD',
  strings: [
    { string: 6, openPitch: 38 },
    { string: 5, openPitch: 45 },
    { string: 4, openPitch: 50 },
    { string: 3, openPitch: 55 },
    { string: 2, openPitch: 57 },
    { string: 1, openPitch: 62 },
  ],
}

export function makePosition(
  stringNumber: number,
  fret: number,
  locked = false,
): Position {
  return { string: stringNumber, fret, locked }
}

export function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note_1',
    pitch: 64,
    startBeat: 0,
    durationBeats: 1,
    velocity: 100,
    confidence: 0.8,
    source: 'detected',
    reviewStatus: 'unreviewed',
    editedByUser: false,
    position: makePosition(1, 0),
    bend: null,
    flags: [],
    ...overrides,
  }
}

function measureBeats(timeSignature: TimeSignature): number {
  return (timeSignature.numerator * 4) / timeSignature.denominator
}

function deriveMeasures(
  notes: Note[],
  timeSignature: TimeSignature,
): Project['measures'] {
  const barBeats = measureBeats(timeSignature)
  const lastNoteEnd = notes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  )
  const count = Math.max(1, Math.ceil((lastNoteEnd - 1e-6) / barBeats))
  return Array.from({ length: count }, (_, index) => ({
    index,
    startBeat: index * barBeats,
    durationBeats: barBeats,
  }))
}

export function makeProject(overrides: Partial<Project> = {}): Project {
  const notes = overrides.notes ?? [makeNote()]
  const timeSignature = overrides.timeSignature ?? { numerator: 4, denominator: 4 }
  const tuning = overrides.tuning ?? STANDARD_TUNING
  return {
    id: 'proj_fixture',
    title: 'Fixture riff',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:05:00Z',
    audio: {
      originalFilename: 'fixture.wav',
      mimeType: 'audio/wav',
      durationSec: 12.4,
      sampleRate: 44100,
      channels: 1,
      storedFile: 'source.wav',
    },
    tempo: { bpm: 120, source: 'detected', confidence: 0.93 },
    timeSignature,
    tuning,
    quantization: { enabled: true, grid: '1/16' },
    analysis: {
      onsetThreshold: 0.5,
      frameThreshold: 0.3,
      minimumNoteLengthMs: 125,
      lowConfidenceThreshold: 0.5,
      modelVersion: 'basic-pitch-0.4.0',
    },
    measures: deriveMeasures(notes, timeSignature),
    notes,
    ...overrides,
  }
}
