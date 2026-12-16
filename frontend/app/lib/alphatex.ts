import { midiToNoteName } from '~/lib/music'
import type { Note, Project } from '~/types/project'

export interface AlphaTexResult {
  tex: string
  omittedNotes: Note[]
  voiceCount: number
  measureCount: number
}

interface NoteSpan {
  note: Note
  startBeat: number
  endBeat: number
}

interface ScoreSegment {
  startBeat: number
  endBeat: number
  notes: Note[]
}

interface MeasureSegment {
  startBeat: number
  endBeat: number
  notes: Note[]
}

const EPS = 1e-6
const GRID = 0.25 // quarter-beat (16th note) grid; mock data is built on this grid

function snap(value: number): number {
  return Math.round(value / GRID) * GRID
}

function measureBeats(project: Project): number {
  return project.timeSignature.numerator * (4 / project.timeSignature.denominator)
}

/** Greedy decomposition into alphaTex powers-of-two beat durations (whole=4 beats). */
function decomposeBeats(duration: number): { beats: number; token: string }[] {
  const table: { beats: number; token: string }[] = [
    { beats: 4, token: '1' },
    { beats: 2, token: '2' },
    { beats: 1, token: '4' },
    { beats: 0.5, token: '8' },
    { beats: 0.25, token: '16' },
  ]
  const parts: { beats: number; token: string }[] = []
  let remaining = Math.max(GRID, snap(duration))
  let guard = 0
  while (remaining > EPS && guard < 64) {
    guard += 1
    const match = table.find((entry) => entry.beats <= remaining + EPS)
    if (match) {
      parts.push(match)
      remaining = snap(remaining - match.beats)
    } else {
      break
    }
  }
  return parts
}

function buildSpans(notes: Note[]): NoteSpan[] {
  return notes
    .filter((note) => note.position != null)
    .map((note) => {
      const startBeat = Math.max(0, snap(note.startBeat))
      const durationBeats = Math.max(GRID, snap(note.durationBeats))
      return { note, startBeat, endBeat: startBeat + durationBeats }
    })
}

/**
 * Split every overlap at note boundaries so one guitar part stays in one alphaTex
 * voice. Held notes continue into the next chord with tie destinations.
 */
function buildScoreSegments(spans: NoteSpan[]): ScoreSegment[] {
  const boundaries = new Set<number>()
  for (const span of spans) {
    boundaries.add(span.startBeat)
    boundaries.add(span.endBeat)
  }
  const sorted = [...boundaries].sort((a, b) => a - b)
  const segments: ScoreSegment[] = []
  for (let index = 0; index < sorted.length - 1; index++) {
    const startBeat = sorted[index]
    const endBeat = sorted[index + 1]
    if (startBeat == null || endBeat == null || endBeat - startBeat < EPS) continue
    const notes = spans
      .filter((span) => span.startBeat < endBeat - EPS && span.endBeat > startBeat + EPS)
      .map((span) => span.note)
    if (notes.length > 0) segments.push({ startBeat, endBeat, notes })
  }
  return segments
}

function splitNoteToken(note: Note): string {
  if (!note.position) return ''
  const { fret, string } = note.position
  return `${fret}.${string}`
}

function formatEventPart(
  notes: Note[],
  token: '1' | '2' | '4' | '8' | '16',
  partStart: number,
): string {
  const tokens = notes
    .filter((note) => note.position != null)
    .map((note) => {
      const tie = partStart > snap(note.startBeat) + EPS ? '{t}' : ''
      return `${splitNoteToken(note)}${tie}`
    })
  if (tokens.length === 0) return `r.${token}`
  return `(${tokens.join(' ')}).${token}`
}

function formatRest(duration: number): string {
  return decomposeBeats(duration)
    .map((part) => `r.${part.token}`)
    .join(' ')
}

export function projectToAlphaTex(project: Project): AlphaTexResult {
  const omittedNotes = project.notes.filter((note) => !note.position)
  const mBeats = measureBeats(project)
  const spans = buildSpans(project.notes)
  const scoreSegments = buildScoreSegments(spans)
  const lastNoteEnd = spans.reduce((max, span) => Math.max(max, span.endBeat), 0)
  const measureCount = Math.max(
    project.measures.length,
    Math.ceil((lastNoteEnd - EPS) / mBeats),
  )

  const lines: string[] = []
  lines.push('\\track "Guitar"')
  lines.push('\\staff {tabs}')
  const tuningString = [...project.tuning.openPitches]
    .reverse()
    .map((pitch) => midiToNoteName(pitch))
    .join(' ')
  lines.push(`\\tuning (${tuningString})`)
  lines.push(`\\tempo ${project.tempo}`)

  lines.push('\\voice')
  const bars: string[] = []
  for (let measureIndex = 0; measureIndex < measureCount; measureIndex++) {
    const measureStart = measureIndex * mBeats
    const measureEnd = measureStart + mBeats

    const segments: MeasureSegment[] = []
    for (const segment of scoreSegments) {
      if (segment.endBeat <= measureStart + EPS || segment.startBeat >= measureEnd - EPS) {
        continue
      }
      segments.push({
        startBeat: Math.max(segment.startBeat, measureStart),
        endBeat: Math.min(segment.endBeat, measureEnd),
        notes: segment.notes,
      })
    }

    if (measureIndex === 0) {
      lines.push(`\\ts (${project.timeSignature.numerator} ${project.timeSignature.denominator})`)
    }

    let cursor = measureStart
    const parts: string[] = []
    for (const segment of segments) {
      if (segment.startBeat > cursor + EPS) {
        parts.push(formatRest(segment.startBeat - cursor))
      }
      let partStart = segment.startBeat
      for (const part of decomposeBeats(segment.endBeat - segment.startBeat)) {
        parts.push(formatEventPart(segment.notes, part.token as '1', partStart))
        partStart += part.beats
      }
      cursor = segment.endBeat
    }
    if (cursor < measureEnd - EPS) {
      parts.push(formatRest(measureEnd - cursor))
    }
    if (parts.length === 0) parts.push(formatRest(mBeats))
    bars.push(parts.join(' '))
  }
  lines.push(bars.join(' | '))

  return {
    tex: lines.join('\n'),
    omittedNotes,
    voiceCount: 1,
    measureCount,
  }
}
