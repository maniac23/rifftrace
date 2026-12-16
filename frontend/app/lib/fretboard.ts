import { FLAG_META, type FlagType, type Note, type Project, type Tuning } from '~/types/project'
import { clamp, measureDurationBeats } from '~/lib/music'

export const BUILTIN_TUNINGS: Tuning[] = [
  { id: 'standard', name: 'Standard E', openPitches: [40, 45, 50, 55, 59, 64], builtin: true },
  { id: 'drop-d', name: 'Drop D', openPitches: [38, 45, 50, 55, 59, 64], builtin: true },
  { id: 'half-step-down', name: 'Half-step down', openPitches: [39, 44, 49, 54, 58, 63], builtin: true },
  { id: 'dadgad', name: 'DADGAD', openPitches: [38, 45, 50, 55, 57, 62], builtin: true },
  { id: 'open-g', name: 'Open G', openPitches: [38, 43, 50, 55, 59, 62], builtin: true },
]

const MAX_FRET = 24

export function openPitchForString(tuning: Tuning, string: number): number | null {
  const index = 6 - string
  if (!Number.isInteger(string) || index < 0 || index > 5) return null
  return tuning.openPitches[index] ?? null
}

export function pitchForPosition(tuning: Tuning, string: number, fret: number): number | null {
  const open = openPitchForString(tuning, string)
  if (open == null) return null
  return open + fret
}

export interface FretCandidate {
  string: number
  fret: number
}

export function getCandidates(pitch: number, tuning: Tuning): FretCandidate[] {
  const candidates: FretCandidate[] = []
  for (let string = 1; string <= 6; string++) {
    const open = openPitchForString(tuning, string)
    if (open == null) continue
    const fret = pitch - open
    if (fret >= 0 && fret <= MAX_FRET) {
      candidates.push({ string, fret })
    }
  }
  return candidates
}

export function isValidPosition(tuning: Tuning, pitch: number, string: number, fret: number): boolean {
  const open = openPitchForString(tuning, string)
  return open != null && Number.isInteger(fret) && fret >= 0 && fret <= MAX_FRET && open + fret === pitch
}

export function notesOverlap(a: Pick<Note, 'startBeat' | 'durationBeats'>, b: Pick<Note, 'startBeat' | 'durationBeats'>): boolean {
  return a.startBeat < b.startBeat + b.durationBeats - 1e-6 && b.startBeat < a.startBeat + a.durationBeats - 1e-6
}

export function rebuildMeasures(project: Project): void {
  const measureBeats = measureDurationBeats(
    project.timeSignature.numerator,
    project.timeSignature.denominator,
  )
  const lastEnd = project.notes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  )
  const minimumMeasures = 4
  const count = Math.max(
    minimumMeasures,
    Math.ceil((lastEnd - 1e-6) / measureBeats),
  )
  project.measures = Array.from({ length: count }, (_, index) => ({
    index: index + 1,
    startBeat: index * measureBeats,
    durationBeats: measureBeats,
  }))
}

interface CostInput {
  note: Note
  candidate: FretCandidate
  assigned: Note[]
}

function handSpanFor({ note, candidate, assigned }: CostInput): number {
  const frets = [candidate.fret]
  for (const other of assigned) {
    if (!other.position) continue
    if (notesOverlap(note, other)) {
      frets.push(other.position.fret)
    }
  }
  if (frets.length < 2) return 0
  return Math.max(...frets) - Math.min(...frets)
}

function overlapsOnString(note: Note, candidate: FretCandidate, assigned: Note[]): number {
  let count = 0
  for (const other of assigned) {
    if (!other.position) continue
    if (other.position.string === candidate.string && notesOverlap(note, other)) {
      count += 1
    }
  }
  return count
}

/**
 * Deterministic position solver (prototype simplification of the documented contract):
 * 1. Keep valid locked positions (invalid locks are cleared).
 * 2. Place unlocked notes in (startBeat, pitch desc, id) order.
 * 3. Prefer overlap-free candidates, then lower fret, smaller hand span, lower string, lower fret.
 * 4. Derive flags: low-confidence, out-of-range, string-overlap.
 */
export function recalculateProject(project: Project): void {
  const threshold = project.analysis.confidenceThreshold
  const tuning = project.tuning
  const notes = project.notes

  const assigned: Note[] = []
  const unlocked: Note[] = []

  for (const note of notes) {
    if (note.position?.locked) {
      if (
        isValidPosition(tuning, note.pitch, note.position.string, note.position.fret)
      ) {
        assigned.push(note)
        continue
      }
      // Tuning change or pitch edit invalidated this lock; re-solve this note.
      note.position = null
    } else {
      note.position = null
    }
    unlocked.push(note)
  }

  unlocked.sort(
    (a, b) =>
      a.startBeat - b.startBeat ||
      b.pitch - a.pitch ||
      a.id.localeCompare(b.id),
  )

  for (const note of unlocked) {
    const candidates = getCandidates(note.pitch, tuning)
    if (candidates.length === 0) {
      note.position = null
      continue
    }

    let best: { candidate: FretCandidate; score: [number, number, number, number, number] } | null =
      null

    for (const candidate of candidates) {
      const overlaps = overlapsOnString(note, candidate, assigned)
      const span = handSpanFor({ note, candidate, assigned })
      const score: [number, number, number, number, number] = [
        overlaps === 0 ? 0 : 1,
        overlaps,
        candidate.fret,
        span,
        candidate.string,
      ]
      if (!best || compareScores(score, best.score) < 0) {
        best = { candidate, score }
      }
    }

    if (best) {
      note.position = { string: best.candidate.string, fret: best.candidate.fret, locked: false }
      assigned.push(note)
    }
  }

  // Derive flags from the final state.
  for (const note of notes) {
    const flags: FlagType[] = []
    if (
      note.source === 'detected' &&
      note.confidence < threshold &&
      note.reviewStatus !== 'confirmed'
    ) {
      flags.push('low-confidence')
    }
    if (!note.position) {
      flags.push('out-of-range')
    }
    note.flags = flags
  }

  // Flag later notes that still overlap a previously placed note on the same string.
  const sorted = [...notes].sort(
    (a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id),
  )
  for (let j = 0; j < sorted.length; j++) {
    const note = sorted[j]
    if (!note || !note.position) continue
    for (let i = 0; i < j; i++) {
      const other = sorted[i]
      if (!other || !other.position) continue
      if (
        other.position.string === note.position.string &&
        notesOverlap(note, other) &&
        !note.flags.includes('string-overlap')
      ) {
        note.flags.push('string-overlap')
      }
    }
  }

  rebuildMeasures(project)
}

function compareScores(
  a: [number, number, number, number, number],
  b: [number, number, number, number, number],
): number {
  for (let i = 0; i < a.length; i++) {
    const left = a[i]
    const right = b[i]
    if (left === undefined || right === undefined) return 0
    if (left !== right) return left - right
  }
  return 0
}

export interface FlagCounts {
  total: number
  'low-confidence': number
  'out-of-range': number
  'string-overlap': number
  flaggedNotes: number
}

export function countFlags(notes: Note[]): FlagCounts {
  const counts: FlagCounts = {
    total: 0,
    'low-confidence': 0,
    'out-of-range': 0,
    'string-overlap': 0,
    flaggedNotes: 0,
  }
  for (const note of notes) {
    if (note.flags.length > 0) counts.flaggedNotes += 1
    for (const flag of note.flags) {
      counts[flag] += 1
      counts.total += 1
    }
  }
  return counts
}

export const FLAG_TYPES: FlagType[] = ['low-confidence', 'out-of-range', 'string-overlap']

export function flagLabel(flag: FlagType): string {
  return FLAG_META[flag].label
}

/** Find the notes that collide with `note` on the same string (for inspector copy). */
export function overlapPartners(project: Project, note: Note): Note[] {
  if (!note.position) return []
  return project.notes.filter(
    (other) =>
      other.id !== note.id &&
      other.position != null &&
      other.position.string === note.position!.string &&
      notesOverlap(note, other),
  )
}

/** Preview quantization changes without mutating the project. */
export function previewQuantize(
  notes: Note[],
  grid: '1/8' | '1/16',
): { movedStarts: number; movedDurations: number; affectedNotes: number } {
  const step = grid === '1/8' ? 0.5 : 0.25
  const onGrid = (value: number) => Math.abs(value / step - Math.round(value / step)) < 1e-6
  let movedStarts = 0
  let movedDurations = 0
  let affectedNotes = 0
  for (const note of notes) {
    const startMoves = !onGrid(note.startBeat)
    const durationMoves = !onGrid(note.durationBeats)
    if (startMoves) movedStarts += 1
    if (durationMoves) movedDurations += 1
    if (startMoves || durationMoves) affectedNotes += 1
  }
  return { movedStarts, movedDurations, affectedNotes }
}

/** Snap all starts and durations to the grid, clobbering nothing else. Returns change counts. */
export function applyQuantize(
  project: Project,
  grid: '1/8' | '1/16',
): { movedStarts: number; movedDurations: number; affectedNotes: number } {
  const step = grid === '1/8' ? 0.5 : 0.25
  const preview = previewQuantize(project.notes, grid)
  for (const note of project.notes) {
    const snappedStart = Math.max(0, Math.round(note.startBeat / step) * step)
    const snappedDuration = Math.max(step, Math.round(note.durationBeats / step) * step)
    note.startBeat = snappedStart
    note.durationBeats = snappedDuration
  }
  project.quantization.enabled = true
  project.quantization.grid = grid
  recalculateProject(project)
  return preview
}

export function tuningName(tuning: Tuning): string {
  return tuning.name
}

export function normaliseNote(note: Note, index: number): Note {
  return {
    ...note,
    velocity: clamp(Math.round(note.velocity), 1, 127),
    confidence: clamp(note.confidence, 0, 1),
    editedByUser: note.editedByUser || undefined,
    reviewStatus: note.reviewStatus,
    position: note.position ? { ...note.position } : null,
    flags: [...note.flags],
    id: note.id || `n-${index + 1}`,
  }
}
