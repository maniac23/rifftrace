import type { Note, Project, QuantizationSettings } from './schemas'
import { midiToNoteName } from './format'
import { DEFAULT_QUANTIZATION, gridStepBeats } from './quantization'
import { MS_PER_MINUTE, TICKS_PER_QUARTER, type LoopRegion } from './transport'

export interface AlphaTexResult {
  tex: string
  omittedNotes: Note[]
  voiceCount: number
  measureCount: number
}

export interface AlphaTabNoteTarget {
  /** alphaTab model string number: 1 is the lowest string. */
  string: number
  fret: number
  /** Quarter-note beat position of the rendered segment. */
  beat: number
  isTieDestination?: boolean
}

// alphaTab numbers strings from the lowest string upward, opposite the Project contract.
const STRING_NUMBER_SUM = 7

const GRID_UNITS_PER_BEAT = 12
const GRID_UNITS_PER_WHOLE = 48
const GRID_ROUNDING_OFFSET = 0.5
const DEFAULT_MEASURE_COUNT = 1
const VOICE_COUNT = 1
const MIN_SCORE_END_TICK = 2
const TRACK_NAME = 'Guitar'
const TUPLET_RATIO = [3, 2] as const
const BEND_POSITION_MAX = 60
const BEND_VALUE_MAX = 12
const BEND_VALUE_PER_SEMITONE = 2
const BEND_NOTE_EFFECT_TYPE = 'custom'
const MAX_GP7_BEND_POINTS = 4

const DURATION_STEPS = [
  { units: 48, value: 1, dots: 0, tuplet: false },
  { units: 36, value: 2, dots: 1, tuplet: false },
  { units: 32, value: 1, dots: 0, tuplet: true },
  { units: 24, value: 2, dots: 0, tuplet: false },
  { units: 18, value: 4, dots: 1, tuplet: false },
  { units: 16, value: 2, dots: 0, tuplet: true },
  { units: 12, value: 4, dots: 0, tuplet: false },
  { units: 9, value: 8, dots: 1, tuplet: false },
  { units: 8, value: 4, dots: 0, tuplet: true },
  { units: 6, value: 8, dots: 0, tuplet: false },
  { units: 4, value: 8, dots: 0, tuplet: true },
  { units: 3, value: 16, dots: 0, tuplet: false },
  { units: 2, value: 16, dots: 0, tuplet: true },
  { units: 1, value: 32, dots: 0, tuplet: true },
] as const

type DurationStep = (typeof DURATION_STEPS)[number]
type ProjectedBendPoint = {
  offsetUnits: number
  semitones: number
}

type NoteSpan = {
  note: Note
  startUnits: number
  endUnits: number
  string: number
  fret: number
  bendPoints: ProjectedBendPoint[]
}

function projectionGridUnits(quantization: QuantizationSettings): number {
  const grid = quantization.enabled
    ? quantization.grid
    : DEFAULT_QUANTIZATION.grid
  return gridStepBeats(grid) * GRID_UNITS_PER_BEAT
}

function beatsToGridUnits(beats: number, gridUnits: number): number {
  return (
    Math.floor(
      (beats * GRID_UNITS_PER_BEAT) / gridUnits + GRID_ROUNDING_OFFSET,
    ) * gridUnits
  )
}

export function roundBeatToAlphaTexGrid(
  beat: number,
  quantization: QuantizationSettings,
): number {
  return beatsToGridUnits(beat, projectionGridUnits(quantization)) / GRID_UNITS_PER_BEAT
}

export interface AlphaTabPlaybackRange {
  startTick: number
  endTick: number
}

export function alphaTabPlaybackRangeForLoop(
  region: LoopRegion,
  bpm: number,
  scoreEndTick: number,
): AlphaTabPlaybackRange | null {
  if (
    !Number.isFinite(region.startMs) ||
    !Number.isFinite(region.endMs) ||
    !Number.isFinite(bpm) ||
    bpm <= 0 ||
    !Number.isFinite(scoreEndTick) ||
    scoreEndTick < MIN_SCORE_END_TICK
  ) {
    return null
  }
  const ticksPerMs = (bpm * TICKS_PER_QUARTER) / MS_PER_MINUTE
  const rawStartTick = Math.round(Math.max(0, region.startMs) * ticksPerMs)
  const rawEndTick = Math.round(Math.max(0, region.endMs) * ticksPerMs)
  if (rawEndTick <= 0 || rawStartTick >= scoreEndTick) return null
  const startTick = Math.max(0, Math.min(scoreEndTick - 1, rawStartTick))
  const endTick = Math.max(
    startTick + 1,
    Math.min(scoreEndTick, rawEndTick),
  )
  return { startTick, endTick }
}

export function alphaTabModelStringForProjectString(projectString: number): number {
  return STRING_NUMBER_SUM - projectString
}

export function projectStringForAlphaTabModelString(modelString: number): number {
  return STRING_NUMBER_SUM - modelString
}

function measureUnits(project: Project): number {
  return (
    (project.timeSignature.numerator * GRID_UNITS_PER_WHOLE) /
    project.timeSignature.denominator
  )
}

function escapeAlphaTexString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')
}

function compareSpans(a: NoteSpan, b: NoteSpan): number {
  if (a.string !== b.string) return a.string - b.string
  if (a.fret !== b.fret) return a.fret - b.fret
  if (a.note.pitch !== b.note.pitch) return a.note.pitch - b.note.pitch
  return a.note.id.localeCompare(b.note.id)
}

function decomposeUnits(units: number): DurationStep[] {
  const parts: DurationStep[] = []
  let remaining = units
  for (const step of DURATION_STEPS) {
    while (remaining >= step.units) {
      parts.push(step)
      remaining -= step.units
    }
  }
  return parts
}

function durationSuffix(step: DurationStep): string {
  const dots = step.dots === 0 ? '' : `{${'d'.repeat(step.dots)}}`
  const tuplet = step.tuplet ? `{tu ${TUPLET_RATIO[0]} ${TUPLET_RATIO[1]}}` : ''
  return `.${step.value}${dots}${tuplet}`
}

function projectBendPoints(
  note: Note,
  durationUnits: number,
): ProjectedBendPoint[] {
  if (!note.bend) return []
  const scale = durationUnits / note.durationBeats
  return note.bend.points.map((point) => ({
    offsetUnits: point.offsetBeats * scale,
    semitones: point.semitones,
  }))
}

function reduceBendPoints(points: ProjectedBendPoint[]): ProjectedBendPoint[] {
  if (points.length <= MAX_GP7_BEND_POINTS) return points
  const reduced = points.map((point) => ({ ...point }))
  while (reduced.length > MAX_GP7_BEND_POINTS) {
    let dropIndex = 1
    let smallestDeviation = Number.POSITIVE_INFINITY
    for (let index = 1; index < reduced.length - 1; index += 1) {
      const point = reduced[index]!
      const left = reduced[index - 1]!
      const right = reduced[index + 1]!
      const span = right.offsetUnits - left.offsetUnits
      const progress =
        span <= 0 ? 0 : (point.offsetUnits - left.offsetUnits) / span
      const interpolated =
        left.semitones + progress * (right.semitones - left.semitones)
      const deviation = Math.abs(point.semitones - interpolated)
      if (deviation < smallestDeviation) {
        smallestDeviation = deviation
        dropIndex = index
      }
    }
    reduced.splice(dropIndex, 1)
  }
  return reduced
}

function bendEffect(span: NoteSpan): string {
  if (span.bendPoints.length === 0 || span.endUnits <= span.startUnits) {
    return ''
  }
  const spanUnits = span.endUnits - span.startUnits
  const pairs: [number, number][] = []
  for (const point of reduceBendPoints(span.bendPoints)) {
    const offset = Math.max(
      0,
      Math.min(
        BEND_POSITION_MAX,
        Math.round((point.offsetUnits / spanUnits) * BEND_POSITION_MAX),
      ),
    )
    const value = Math.max(
      -BEND_VALUE_MAX,
      Math.min(
        BEND_VALUE_MAX,
        Math.round(point.semitones * BEND_VALUE_PER_SEMITONE),
      ),
    )
    const previous = pairs[pairs.length - 1]
    if (previous && previous[0] === offset) {
      pairs[pairs.length - 1] = [offset, value]
    } else {
      pairs.push([offset, value])
    }
  }
  return `{be ${BEND_NOTE_EFFECT_TYPE} (${pairs
    .map(([offset, value]) => `${offset} ${value}`)
    .join(' ')})}`
}

function buildSpans(
  notes: Note[],
  quantization: QuantizationSettings,
): NoteSpan[] {
  const gridUnits = projectionGridUnits(quantization)
  const spans: NoteSpan[] = []
  for (const note of notes) {
    if (!note.position) continue
    const startUnits = Math.max(0, beatsToGridUnits(note.startBeat, gridUnits))
    const durationUnits = Math.max(
      gridUnits,
      beatsToGridUnits(note.durationBeats, gridUnits),
    )
    spans.push({
      note,
      startUnits,
      endUnits: startUnits + durationUnits,
      string: note.position.string,
      fret: note.position.fret,
      bendPoints: projectBendPoints(note, durationUnits),
    })
  }
  return spans.sort(compareSpans)
}

function tuningHeader(project: Project): string {
  const tuning = [...project.tuning.strings]
    .sort((a, b) => a.string - b.string)
    .map((entry) => midiToNoteName(entry.openPitch))
    .join(' ')
  return `\\tuning (${tuning})`
}

export function projectToAlphaTex(project: Project): AlphaTexResult {
  const omittedNotes = project.notes.filter((note) => !note.position)
  const spans = buildSpans(project.notes, project.quantization)
  const barUnits = measureUnits(project)
  const lastEndUnits = spans.reduce((max, span) => Math.max(max, span.endUnits), 0)
  const derivedMeasures = Math.ceil(lastEndUnits / barUnits)
  const measureCount = Math.max(
    DEFAULT_MEASURE_COUNT,
    project.measures.length,
    derivedMeasures,
  )
  const totalUnits = measureCount * barUnits

  const boundarySet = new Set<number>([0, totalUnits])
  for (let measureIndex = 0; measureIndex <= measureCount; measureIndex += 1) {
    boundarySet.add(measureIndex * barUnits)
  }
  for (const span of spans) {
    boundarySet.add(Math.min(span.startUnits, totalUnits))
    boundarySet.add(Math.min(span.endUnits, totalUnits))
  }
  const boundaries = [...boundarySet].sort((a, b) => a - b)
  const bars: string[][] = Array.from({ length: measureCount }, () => [])

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const sliceStart = boundaries[index]!
    const sliceEnd = boundaries[index + 1]!
    if (sliceStart >= sliceEnd) continue
    const barIndex = Math.floor(sliceStart / barUnits)
    const activeSpans = spans.filter(
      (span) => span.startUnits < sliceEnd && span.endUnits > sliceStart,
    )
    let partStart = sliceStart
    for (const step of decomposeUnits(sliceEnd - sliceStart)) {
      const suffix = durationSuffix(step)
      if (activeSpans.length === 0) {
        bars[barIndex]!.push(`r${suffix}`)
      } else {
        const tokens = activeSpans.map((span) => {
          const tie = partStart > span.startUnits ? '{t}' : ''
          const bend = partStart === span.startUnits ? bendEffect(span) : ''
          return `${span.fret}.${span.string}${tie}${bend}`
        })
        const body = tokens.length === 1 ? tokens[0]! : `(${tokens.join(' ')})`
        bars[barIndex]!.push(`${body}${suffix}`)
      }
      partStart += step.units
    }
  }

  const lines = [
    `\\title "${escapeAlphaTexString(project.title)}"`,
    `\\tempo ${project.tempo.bpm}`,
    `\\ts (${project.timeSignature.numerator} ${project.timeSignature.denominator})`,
    `\\track "${TRACK_NAME}"`,
    '\\staff {tabs}',
    tuningHeader(project),
    '\\voice',
    bars.map((beats) => beats.join(' ')).join(' | '),
  ]

  return {
    tex: lines.join('\n'),
    omittedNotes,
    voiceCount: VOICE_COUNT,
    measureCount,
  }
}

export function findNoteForAlphaTabNote(
  project: Project,
  target: AlphaTabNoteTarget,
): Note | null {
  const projectString = projectStringForAlphaTabModelString(target.string)
  const gridUnits = projectionGridUnits(project.quantization)
  const targetUnits = beatsToGridUnits(target.beat, gridUnits)
  const candidates = buildSpans(project.notes, project.quantization).filter(
    (span) =>
      span.string === projectString &&
      span.fret === target.fret &&
      span.startUnits <= targetUnits &&
      targetUnits < span.endUnits,
  )
  if (candidates.length === 0) return null

  const earlierStarts = candidates.filter((span) => span.startUnits < targetUnits)
  if (target.isTieDestination && earlierStarts.length > 0) {
    return earlierStarts[0]!.note
  }
  const exactStarts = candidates.filter((span) => span.startUnits === targetUnits)
  return (exactStarts[0] ?? candidates[0])!.note
}
