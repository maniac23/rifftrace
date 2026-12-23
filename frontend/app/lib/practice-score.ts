import { formatDecimal, formatTempo, midiToNoteName } from '~/lib/format'
import type {
  PracticeImportedNote,
  PracticeImportedTab,
  PracticeImportedTrack,
  PracticeMeasure,
  PracticeNoteNotation,
  PracticeProject,
  PracticeRational,
} from '~/lib/practice-schemas'
import { rationalToNumber } from '~/lib/studio-timeline'

const TICKS_PER_BEAT = 960
const TICKS_PER_WHOLE = TICKS_PER_BEAT * 4
const QUANTUM_TICKS = 20
const EPSILON = 1e-6
const DURATION_VALUES = [1, 2, 4, 8, 16, 32, 64, 128] as const
const MAX_DOTTED_DURATION_VALUE = 32
const DOTTED_MULTIPLIER = 1.5
const TUPLET_NUMERATOR = 2
const TUPLET_DENOMINATOR = 3
const MAX_BEND_OFFSET = 60
const MIN_BEND_VALUE = -48
const MAX_BEND_VALUE = 48
const DEFAULT_TEMPO_BPM = 120
const DEFAULT_TIME_SIGNATURE_NUMERATOR = 4
const DEFAULT_TIME_SIGNATURE_DENOMINATOR = 4

export interface StudioTempoChange {
  measureIndex: number
  ratioPosition: number
  bpm: number
}

export interface StudioScoreView {
  tex: string
  title: string
  trackId: string
  trackName: string
  tuningName: string
  tuningLabels: string[]
  measureCount: number
  noteCount: number
  initialBpm: number
  initialTimeSignature: string
  tempoSummary: string
  timeSignatureSummary: string
  tempoChanges: StudioTempoChange[]
}

interface DurationStep {
  units: number
  value: number
  dots: number
  isTuplet: boolean
}

function createDurationSteps(): DurationStep[] {
  const steps: DurationStep[] = []
  for (const value of DURATION_VALUES) {
    const base = TICKS_PER_WHOLE / value
    steps.push({ units: base, value, dots: 0, isTuplet: false })
    if (value <= MAX_DOTTED_DURATION_VALUE) {
      steps.push({ units: base * DOTTED_MULTIPLIER, value, dots: 1, isTuplet: false })
    }
    const tripleUnits = (base * TUPLET_NUMERATOR) / TUPLET_DENOMINATOR
    if (Number.isInteger(tripleUnits)) {
      steps.push({ units: tripleUnits, value, dots: 0, isTuplet: true })
    }
  }
  return steps
    .filter((step) => step.units >= QUANTUM_TICKS && step.units % QUANTUM_TICKS === 0)
    .sort((left, right) => right.units - left.units || right.value - left.value)
}

const DURATION_STEPS = createDurationSteps()

interface TickSpan {
  note: PracticeImportedNote
  start: number
  end: number
}

function quantizeTicks(ticks: number): number {
  return Math.round(ticks / QUANTUM_TICKS) * QUANTUM_TICKS
}

function rationalTicks(value: PracticeRational): number {
  return quantizeTicks(rationalToNumber(value) * TICKS_PER_BEAT)
}

function measureTicks(measure: PracticeMeasure): { start: number; end: number; duration: number } {
  const start = rationalTicks(measure.startBeat)
  const end = rationalTicks({
    numerator:
      measure.startBeat.numerator * measure.durationBeats.denominator +
      measure.durationBeats.numerator * measure.startBeat.denominator,
    denominator: measure.startBeat.denominator * measure.durationBeats.denominator,
  })
  return { start, end: Math.max(start, end), duration: Math.max(0, end - start) }
}

function capacityTicks(measure: PracticeMeasure): number {
  return Math.round(
    (measure.timeSignature.numerator * TICKS_PER_WHOLE) / measure.timeSignature.denominator,
  )
}

function escapeAlphaTexString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')
}

function durationSuffix(step: DurationStep): string {
  return `.${step.value}`
}

function beatProperties(step: DurationStep, dynamics: string | null): string {
  const properties: string[] = []
  if (step.dots > 0) properties.push('d'.repeat(step.dots))
  if (step.isTuplet) properties.push('tu 3 2')
  if (dynamics) properties.push(`dy ${dynamics}`)
  return properties.length > 0 ? `{${properties.join(' ')}}` : ''
}

function decomposeTicks(units: number): DurationStep[] {
  if (units <= 0) return []
  let remaining = units
  const parts: DurationStep[] = []
  for (const step of DURATION_STEPS) {
    while (remaining >= step.units) {
      parts.push(step)
      remaining -= step.units
    }
  }
  return parts
}

function normalizeEnum(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z]/g, '')
}

function harmonicEffect(type: string | null | undefined): string {
  switch (normalizeEnum(type)) {
    case 'natural':
      return 'nh'
    case 'artificial':
      return 'ah'
    case 'pinch':
      return 'ph'
    case 'tap':
      return 'th'
    case 'semi':
    case 'semiharmonic':
      return 'sh'
    case 'feedback':
      return 'fh'
    default:
      return ''
  }
}

function slideInEffect(type: string | null | undefined): string {
  const normalized = normalizeEnum(type)
  if (!normalized) return ''
  if (normalized.includes('above')) return 'sia'
  return 'sib'
}

function slideOutEffect(type: string | null | undefined): string {
  const normalized = normalizeEnum(type)
  switch (normalized) {
    case 'shift':
      return 'ss'
    case 'legato':
    case 'slide':
      return 'sl'
    case 'outup':
    case 'outupshift':
      return 'sou'
    case 'outdown':
    case 'outdownshift':
      return 'sod'
    case 'pickupshiftup':
    case 'pickupup':
      return 'psu'
    case 'pickupshiftdown':
    case 'pickupdown':
      return 'psd'
    default:
      return normalized.includes('down') ? 'sod' : normalized.includes('up') ? 'sou' : normalized ? 'sl' : ''
  }
}

function vibratoEffect(type: string | null | undefined): string {
  const normalized = normalizeEnum(type)
  if (!normalized || normalized === 'none') return ''
  return normalized.includes('wide') ? 'vw' : 'v'
}

function bendEffect(notation: PracticeNoteNotation | null | undefined): string {
  if (!notation || notation.bendPoints.length === 0) return ''
  const type = normalizeEnum(notation.bendType) || 'custom'
  const supportedTypes = new Set([
    'custom',
    'bend',
    'release',
    'bendrelease',
    'hold',
    'prebend',
    'prebendbend',
    'prebendrelease',
  ])
  const bendType = supportedTypes.has(type) ? type : 'custom'
  const pairs: string[] = []
  for (const point of notation.bendPoints) {
    const offset = Math.max(0, Math.min(MAX_BEND_OFFSET, Math.round(point.offset)))
    const value = Math.max(MIN_BEND_VALUE, Math.min(MAX_BEND_VALUE, Math.round(point.value)))
    pairs.push(`${offset} ${value}`)
  }
  return `be ${bendType} (${pairs.join(' ')})`
}

function noteEffects(
  span: TickSpan,
  sliceStart: number,
  isTieContinuation: boolean,
): string {
  if (isTieContinuation) return '{t}'
  const notation = span.note.notation
  if (!notation) return ''
  const effects: string[] = []
  if (notation.tieRole === 'destination' || notation.tieRole === 'middle') effects.push('t')
  if (notation.palmMute) effects.push('pm')
  if (notation.letRing) effects.push('lr')
  if (notation.isStaccato) effects.push('st')
  if (notation.isDead) effects.push('x')
  if (notation.isGhost) effects.push('g')
  if (notation.isAccentuated) effects.push('ac')
  if (notation.hammerPull === 'origin' || notation.hammerPull === 'both') effects.push('h')
  const harmonic = harmonicEffect(notation.harmonicType)
  if (harmonic) effects.push(harmonic)
  const slideIn = slideInEffect(notation.slideInType)
  if (slideIn) effects.push(slideIn)
  const slideOut = slideOutEffect(notation.slideOutType)
  if (slideOut) effects.push(slideOut)
  const vibrato = vibratoEffect(notation.vibrato)
  if (vibrato) effects.push(vibrato)
  if (sliceStart === span.start) {
    const bend = bendEffect(notation)
    if (bend) effects.push(bend)
  }
  return effects.length > 0 ? `{${effects.join(' ')}}` : ''
}

function activeDynamics(spans: TickSpan[], sliceStart: number): string | null {
  for (const span of spans) {
    if (span.start === sliceStart) {
      const value = normalizeEnum(span.note.notation?.dynamics)
      if (value) return value
    }
  }
  return null
}

function serializeSlice(
  spans: TickSpan[],
  sliceStart: number,
  step: DurationStep,
): string {
  const suffix = durationSuffix(step)
  const dynamics = activeDynamics(spans, sliceStart)
  const beatEffects = beatProperties(step, dynamics)
  if (spans.length === 0) {
    return `r${suffix}${beatEffects}`
  }
  const tokens = spans.map((span) => {
    const isContinuation = sliceStart > span.start
    return `${span.note.position.fret}.${span.note.position.string}${noteEffects(span, sliceStart, isContinuation)}`
  })
  const body = tokens.length === 1 ? tokens[0]! : `(${tokens.join(' ')})`
  return `${body}${suffix}${beatEffects}`
}

function tempoValueAtBeat(tab: PracticeImportedTab, beat: number): number | null {
  for (const entry of tab.writtenTempoMap) {
    if (Math.abs(rationalToNumber(entry.beat) - beat) < EPSILON) {
      return rationalToNumber(entry.bpm)
    }
  }
  return null
}

function activeTrack(tab: PracticeImportedTab): PracticeImportedTrack | null {
  return tab.tracks.find((track) => track.id === tab.activeTrackId) ?? tab.tracks[0] ?? null
}

function buildSpans(tab: PracticeImportedTab, track: PracticeImportedTrack | null, firstTick: number, lastTick: number): TickSpan[] {
  if (!track) return []
  const spans: TickSpan[] = []
  for (const note of track.notes) {
    const rawStart = rationalToNumber(note.startBeat) * TICKS_PER_BEAT
    const rawEnd = rawStart + rationalToNumber(note.durationBeats) * TICKS_PER_BEAT
    const start = Math.max(firstTick, quantizeTicks(rawStart))
    const end = Math.min(lastTick, Math.max(start + QUANTUM_TICKS, quantizeTicks(rawEnd)))
    if (end <= start || start >= lastTick) continue
    spans.push({ note, start, end })
  }
  return spans.sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start
    if (left.note.position.string !== right.note.position.string) {
      return left.note.position.string - right.note.position.string
    }
    if (left.note.position.fret !== right.note.position.fret) {
      return left.note.position.fret - right.note.position.fret
    }
    return left.note.id.localeCompare(right.note.id)
  })
}

function serializeMeasure(
  measure: PracticeMeasure,
  previous: PracticeMeasure | null,
  spans: TickSpan[],
): string {
  const { start, end, duration } = measureTicks(measure)
  const metadata: string[] = []
  if (
    !previous ||
    previous.timeSignature.numerator !== measure.timeSignature.numerator ||
    previous.timeSignature.denominator !== measure.timeSignature.denominator
  ) {
    metadata.push(`\\ts (${measure.timeSignature.numerator} ${measure.timeSignature.denominator})`)
  }
  if (duration !== capacityTicks(measure)) {
    metadata.push('\\ac')
  }
  const boundaries = new Set<number>([start, end])
  for (const span of spans) {
    if (span.start > start && span.start < end) boundaries.add(span.start)
    if (span.end > start && span.end < end) boundaries.add(span.end)
  }
  const orderedBoundaries = [...boundaries].sort((left, right) => left - right)
  const beats: string[] = []
  for (let index = 0; index < orderedBoundaries.length - 1; index += 1) {
    const sliceStart = orderedBoundaries[index]!
    const sliceEnd = orderedBoundaries[index + 1]!
    if (sliceEnd <= sliceStart) continue
    const active = spans.filter((span) => span.start < sliceEnd && span.end > sliceStart)
    let beatStart = sliceStart
    for (const step of decomposeTicks(sliceEnd - sliceStart)) {
      beats.push(serializeSlice(active, beatStart, step))
      beatStart += step.units
    }
  }
  if (beats.length === 0) {
    for (const step of decomposeTicks(Math.max(QUANTUM_TICKS, duration))) {
      beats.push(`r${durationSuffix(step)}${beatProperties(step, null)}`)
    }
  }
  return [...metadata, beats.join(' ')].filter(Boolean).join(' ')
}

function timeSignatureText(measure: PracticeMeasure | undefined): string {
  if (!measure) return '4/4'
  return `${measure.timeSignature.numerator}/${measure.timeSignature.denominator}`
}

function tempoSummary(tab: PracticeImportedTab): string {
  if (tab.writtenTempoMap.length === 0) return '120 BPM'
  return tab.writtenTempoMap
    .map((entry) => `${formatTempo(rationalToNumber(entry.bpm))} at beat ${rationalToNumber(entry.beat)}`)
    .join(' · ')
}

function studioTempoChanges(tab: PracticeImportedTab, initialBpm: number): StudioTempoChange[] {
  const changes: StudioTempoChange[] = []
  const measures = tab.measures
  if (measures.length === 0) return changes
  const firstMeasureStart = rationalToNumber(measures[0]!.startBeat)
  const hasInitialEntry = tab.writtenTempoMap.some(
    (entry) => Math.abs(rationalToNumber(entry.beat) - firstMeasureStart) < EPSILON,
  )
  if (!hasInitialEntry) {
    changes.push({ measureIndex: measures[0]!.index, ratioPosition: 0, bpm: initialBpm })
  }
  for (const entry of tab.writtenTempoMap) {
    const beat = rationalToNumber(entry.beat)
    const measure = measures.find((candidate) => {
      const start = rationalToNumber(candidate.startBeat)
      const end = start + rationalToNumber(candidate.durationBeats)
      return beat >= start - EPSILON && beat < end - EPSILON
    }) ?? measures.find((candidate) => Math.abs(rationalToNumber(candidate.startBeat) - beat) < EPSILON)
    if (!measure) continue
    const start = rationalToNumber(measure.startBeat)
    const capacityBeats =
      (measure.timeSignature.numerator * DEFAULT_TIME_SIGNATURE_NUMERATOR)
      / measure.timeSignature.denominator
    if (capacityBeats <= 0) continue
    const ratioPosition = Math.min(1, Math.max(0, (beat - start) / capacityBeats))
    changes.push({
      measureIndex: measure.index,
      ratioPosition,
      bpm: rationalToNumber(entry.bpm),
    })
  }
  return changes
}

function timeSignatureSummary(tab: PracticeImportedTab): string {
  const unique = new Set<string>()
  for (const measure of tab.measures) {
    unique.add(`${measure.timeSignature.numerator}/${measure.timeSignature.denominator}`)
  }
  return unique.size === 0 ? '4/4' : [...unique].join(' · ')
}

export function buildStudioScore(project: PracticeProject): StudioScoreView {
  const tab = project.importedTab
  const track = activeTrack(tab)
  const measures = tab.measures
  const tuningStrings = track
    ? [...track.tuning.strings].sort((left, right) => left.string - right.string)
    : []
  const tuningLabels = tuningStrings.map((entry) => midiToNoteName(entry.openPitch))
  const firstMeasure = measures[0]
  const firstTick = firstMeasure ? measureTicks(firstMeasure).start : 0
  const lastMeasure = measures[measures.length - 1]
  const lastTick = lastMeasure ? measureTicks(lastMeasure).end : 0
  const spans = buildSpans(tab, track, firstTick, lastTick)
  const initialBpm = rationalToNumber(
    tab.writtenTempoMap[0]?.bpm ?? { numerator: DEFAULT_TEMPO_BPM, denominator: 1 },
  )
  const initialTs = timeSignatureText(firstMeasure)
  const lines = [
    `\\title "${escapeAlphaTexString(tab.title || project.name)}"`,
    `\\tempo ${formatDecimal(initialBpm)}`,
    `\\ts (${firstMeasure?.timeSignature.numerator ?? DEFAULT_TIME_SIGNATURE_NUMERATOR} ${firstMeasure?.timeSignature.denominator ?? DEFAULT_TIME_SIGNATURE_DENOMINATOR})`,
    `\\track "${escapeAlphaTexString(track?.name ?? 'Guitar')}"`,
    '\\staff {tabs}',
    tuningLabels.length > 0 ? `\\tuning (${tuningLabels.join(' ')})` : '\\tuning (E4 B3 G3 D3 A2 E2)',
    '\\voice',
  ]
  const serializedMeasures: string[] = []
  for (let index = 0; index < measures.length; index += 1) {
    const measure = measures[index]!
    const previous = index > 0 ? measures[index - 1]! : null
    const tempoAtMeasure = tempoValueAtBeat(tab, rationalToNumber(measure.startBeat))
    let serializedMeasure = serializeMeasure(measure, previous, spans)
    if (index > 0 && tempoAtMeasure !== null) {
      serializedMeasure = `\\tempo ${formatDecimal(tempoAtMeasure)} ${serializedMeasure}`
    }
    serializedMeasures.push(serializedMeasure)
  }
  lines.push(serializedMeasures.length > 0 ? serializedMeasures.join(' | ') : 'r.1')

  return {
    tex: lines.join('\n'),
    title: tab.title || project.name,
    trackId: track?.id ?? '',
    trackName: track?.name ?? 'Guitar',
    tuningName: track?.tuning.name ?? 'Standard tuning',
    tuningLabels,
    measureCount: measures.length,
    noteCount: spans.length,
    initialBpm,
    initialTimeSignature: initialTs,
    tempoSummary: tempoSummary(tab),
    timeSignatureSummary: timeSignatureSummary(tab),
    tempoChanges: studioTempoChanges(tab, initialBpm),
  }
}
