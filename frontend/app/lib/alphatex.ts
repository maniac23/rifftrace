import { midiToNoteName } from '~/lib/music'
import type { Note, Project } from '~/types/project'

export interface AlphaTexResult {
  tex: string
  omittedNotes: Note[]
  voiceCount: number
  measureCount: number
}

interface RawEvent {
  startBeat: number
  durationBeats: number
  notes: Note[]
}

interface MeasureSegment {
  startBeat: number
  endBeat: number
  notes: Note[]
  /** true when this segment continues a previous tie (tie destination) */
  tieIn: boolean
}

interface VoiceMeasureEvent {
  start: number
  end: number
  notes: Note[]
  tieIn: boolean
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

function buildEvents(notes: Note[]): RawEvent[] {
  const valid = notes.filter((note) => note.position != null)
  const groups = new Map<string, RawEvent>()
  for (const note of valid) {
    const start = Math.max(0, snap(note.startBeat))
    const duration = Math.max(GRID, snap(note.durationBeats))
    // Keep events inside the project measure grid; notes crossing boundaries get tied.
    const key = `${start.toFixed(2)}:${duration.toFixed(2)}`
    let event = groups.get(key)
    if (!event) {
      event = { startBeat: start, durationBeats: duration, notes: [] }
      groups.set(key, event)
    }
    event.notes.push(note)
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.startBeat - b.startBeat || (b.notes[0]?.pitch ?? 0) - (a.notes[0]?.pitch ?? 0),
  )
}

function assignVoices(events: RawEvent[]): RawEvent[][] {
  const voices: RawEvent[][] = []
  for (const event of events) {
    const end = event.startBeat + event.durationBeats
    let placed = false
    for (const voice of voices) {
      const collides = voice.some(
        (existing) =>
          event.startBeat < existing.startBeat + existing.durationBeats - EPS &&
          existing.startBeat < end - EPS,
      )
      if (!collides) {
        voice.push(event)
        placed = true
        break
      }
    }
    if (!placed) voices.push([event])
  }
  if (voices.length === 0) voices.push([])
  return voices
}

function splitNoteToken(note: Note): string {
  if (!note.position) return ''
  const { fret, string } = note.position
  return `${fret}.${string}`
}

function formatEventPart(
  notes: Note[],
  token: '1' | '2' | '4' | '8' | '16',
  tieDestination: boolean,
): string {
  const tokens = notes
    .filter((note) => note.position != null)
    .map((note) => `${splitNoteToken(note)}${tieDestination ? '{t}' : ''}`)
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
  const events = buildEvents(project.notes)
  const lastNoteEnd = events.reduce(
    (max, event) => Math.max(max, event.startBeat + event.durationBeats),
    0,
  )
  const measureCount = Math.max(
    project.measures.length,
    Math.ceil((lastNoteEnd - EPS) / mBeats),
  )
  const voices = assignVoices(events)

  const lines: string[] = []
  lines.push('\\track "Guitar"')
  lines.push('\\staff {tabs}')
  const tuningString = [...project.tuning.openPitches]
    .reverse()
    .map((pitch) => midiToNoteName(pitch))
    .join(' ')
  lines.push(`\\tuning (${tuningString})`)
  lines.push(`\\tempo ${project.tempo}`)

  for (const voice of voices) {
    lines.push('\\voice')
    const bars: string[] = []
    for (let measureIndex = 0; measureIndex < measureCount; measureIndex++) {
      const measureStart = measureIndex * mBeats
      const measureEnd = measureStart + mBeats

      // Split voice events at measure boundaries and clip into this measure.
      const segments: MeasureSegment[] = []
      for (const event of voice) {
        const eventStart = event.startBeat
        const eventEnd = event.startBeat + event.durationBeats
        if (eventEnd <= measureStart + EPS || eventStart >= measureEnd - EPS) continue
        const segStart = Math.max(eventStart, measureStart)
        const segEnd = Math.min(eventEnd, measureEnd)
        if (segEnd - segStart < EPS) continue
        segments.push({
          startBeat: segStart,
          endBeat: segEnd,
          notes: event.notes,
          tieIn: eventStart < measureStart - EPS,
        })
      }
      segments.sort((a, b) => a.startBeat - b.startBeat)

      if (measureIndex === 0) {
        lines.push(`\\ts (${project.timeSignature.numerator} ${project.timeSignature.denominator})`)
      }

      let cursor = measureStart
      const parts: string[] = []
      for (const segment of segments) {
        if (segment.startBeat > cursor + EPS) {
          parts.push(formatRest(segment.startBeat - cursor))
        }
        const durationParts = decomposeBeats(segment.endBeat - segment.startBeat)
        durationParts.forEach((part, index) => {
          const tieDestination = (segment.tieIn && index === 0) || index > 0
          parts.push(formatEventPart(segment.notes, part.token as '1', tieDestination))
        })
        cursor = segment.endBeat
      }
      if (cursor < measureEnd - EPS) {
        parts.push(formatRest(measureEnd - cursor))
      }
      if (parts.length === 0) parts.push(formatRest(mBeats))
      bars.push(parts.join(' '))
    }
    lines.push(bars.join(' | '))
  }

  return {
    tex: lines.join('\n'),
    omittedNotes,
    voiceCount: voices.length,
    measureCount,
  }
}
