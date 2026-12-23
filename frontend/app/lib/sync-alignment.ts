import type {
  PracticeAlignment,
  PracticeAlignmentAnchor,
  PracticeProject,
  PracticeRational,
} from '~/lib/practice-schemas'
import {
  addRationals,
  cloneRational,
  compareRationals,
  multiplyRationals,
  rational,
  rationalToNumber,
  reduceRational,
} from '~/lib/practice-rational'
import {
  sourceTimeAtScoreBeat,
  studioTimelineRange,
  writtenTimeAtBeat,
} from '~/lib/studio-timeline'

const MAX_MANUAL_SYNC_ANCHORS = 1
const EPSILON = 1e-9
const DEFAULT_BPM = 120
const MIN_PERFORMED_BPM = 20
const MAX_PERFORMED_BPM = 400
const MIN_TEMPO_RATIO = 0.5
const MAX_TEMPO_RATIO = 2

export interface OffsetNudge {
  key: string
  label: string
  ariaLabel: string
  deltaSeconds: number
}

export interface TempoScaleNudge {
  key: string
  label: string
  ariaLabel: string
  factor: PracticeRational
}

export const OFFSET_NUDGES: readonly OffsetNudge[] = [
  {
    key: 'minus-100',
    label: '−100 ms',
    ariaLabel: 'Nudge anchor 100 milliseconds earlier',
    deltaSeconds: -0.1,
  },
  {
    key: 'minus-10',
    label: '−10 ms',
    ariaLabel: 'Nudge anchor 10 milliseconds earlier',
    deltaSeconds: -0.01,
  },
  {
    key: 'plus-10',
    label: '+10 ms',
    ariaLabel: 'Nudge anchor 10 milliseconds later',
    deltaSeconds: 0.01,
  },
  {
    key: 'plus-100',
    label: '+100 ms',
    ariaLabel: 'Nudge anchor 100 milliseconds later',
    deltaSeconds: 0.1,
  },
]

export const TEMPO_SCALE_NUDGES: readonly TempoScaleNudge[] = [
  {
    key: 'minus-1',
    label: '−1%',
    ariaLabel: 'Decrease Tempo Scale by 1 percent',
    factor: rational(99, 100),
  },
  {
    key: 'minus-0-1',
    label: '−0.1%',
    ariaLabel: 'Decrease Tempo Scale by 0.1 percent',
    factor: rational(999, 1000),
  },
  {
    key: 'plus-0-1',
    label: '+0.1%',
    ariaLabel: 'Increase Tempo Scale by 0.1 percent',
    factor: rational(1001, 1000),
  },
  {
    key: 'plus-1',
    label: '+1%',
    ariaLabel: 'Increase Tempo Scale by 1 percent',
    factor: rational(101, 100),
  },
]

export interface AlignmentWarning {
  code: 'tempo-ratio' | 'performed-range'
  message: string
}

export interface PerformedTempo {
  writtenBpm: number
  performedBpm: number
  tempoScale: number
}

export type AlignmentMutationResult =
  | { ok: true; alignment: PracticeAlignment }
  | { ok: false; error: string }

export function cloneAlignment(alignment: PracticeAlignment): PracticeAlignment {
  return {
    anchorRevision: alignment.anchorRevision,
    tempoScale: cloneRational(alignment.tempoScale),
    anchors: alignment.anchors.map((anchor) => ({
      scoreBeat: cloneRational(anchor.scoreBeat),
      sourceSeconds: anchor.sourceSeconds,
      id: anchor.id ?? null,
    })),
  }
}

export function createProvisionalAlignment(anchorRevision = 0): PracticeAlignment {
  return {
    anchorRevision,
    tempoScale: rational(1),
    anchors: [],
  }
}

export function projectWithAlignment(
  project: PracticeProject,
  alignment: PracticeAlignment,
): PracticeProject {
  return { ...project, alignment: cloneAlignment(alignment) }
}

export function alignmentsEqual(left: PracticeAlignment, right: PracticeAlignment): boolean {
  if (
    left.anchorRevision !== right.anchorRevision
    || compareRationals(left.tempoScale, right.tempoScale) !== 0
    || left.anchors.length !== right.anchors.length
  ) {
    return false
  }
  return left.anchors.every((anchor, index) => {
    const other = right.anchors[index]
    if (!other) return false
    return (
      compareRationals(anchor.scoreBeat, other.scoreBeat) === 0
      && Math.abs(anchor.sourceSeconds - other.sourceSeconds) <= EPSILON
    )
  })
}

function isValidRational(value: PracticeRational): boolean {
  return (
    Number.isInteger(value.numerator)
    && Number.isInteger(value.denominator)
    && value.denominator > 0
    && Number.isFinite(rationalToNumber(value))
  )
}

function isReducedRational(value: PracticeRational): boolean {
  const reduced = reduceRational(value)
  return reduced.numerator === value.numerator && reduced.denominator === value.denominator
}

function snapCandidateList(project: PracticeProject): PracticeRational[] {
  const measures = project.importedTab.measures
  const candidates: PracticeRational[] = []
  if (measures.length === 0) return [rational(0)]
  for (const measure of measures) {
    const start = cloneRational(measure.startBeat)
    const duration = rationalToNumber(measure.durationBeats)
    if (!Number.isFinite(duration) || duration <= 0) continue
    candidates.push(start)
    let offset = 1
    while (offset < duration - EPSILON) {
      candidates.push(reduceRational(addRationals(start, rational(offset))))
      offset += 1
    }
    candidates.push(
      reduceRational(addRationals(start, cloneRational(measure.durationBeats))),
    )
  }
  const unique = new Map<string, PracticeRational>()
  candidates
    .filter((candidate) => isValidRational(candidate))
    .sort(compareRationals)
    .forEach((candidate) => {
      const key = `${candidate.numerator}/${candidate.denominator}`
      if (!unique.has(key)) unique.set(key, candidate)
    })
  return [...unique.values()]
}

export function snapBeatToGrid(project: PracticeProject, beat: number): PracticeRational {
  const { firstBeat, lastBeat } = studioTimelineRange(project)
  const finiteBeat = Number.isFinite(beat) ? Math.min(lastBeat, Math.max(firstBeat, beat)) : firstBeat
  const candidates = snapCandidateList(project)
  if (candidates.length === 0) return rational(0)
  let best = candidates[0]!
  let bestDistance = Math.abs(rationalToNumber(best) - finiteBeat)
  for (const candidate of candidates.slice(1)) {
    const distance = Math.abs(rationalToNumber(candidate) - finiteBeat)
    if (distance < bestDistance - EPSILON) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

export function validateAlignmentCandidate(
  project: PracticeProject,
  alignment: PracticeAlignment,
): string | null {
  if (!Number.isInteger(alignment.anchorRevision) || alignment.anchorRevision < 0) {
    return 'Alignment revision must be a non-negative integer.'
  }
  if (!isValidRational(alignment.tempoScale) || !isReducedRational(alignment.tempoScale)) {
    return 'Tempo Scale must be a finite positive rational value.'
  }
  const scale = rationalToNumber(alignment.tempoScale)
  if (!Number.isFinite(scale) || scale <= 0) {
    return 'Tempo Scale must be a finite positive value.'
  }
  if (alignment.anchors.length > MAX_MANUAL_SYNC_ANCHORS) {
    return 'Slice 1 supports at most one manual Sync anchor.'
  }
  if (alignment.anchors.length === 0 && compareRationals(alignment.tempoScale, rational(1)) !== 0) {
    return 'Tempo Scale must be 1 when no manual anchor is present.'
  }
  const { firstBeat, lastBeat } = studioTimelineRange(project)
  const duration = project.sourceAudio.durationSec
  for (const [index, anchor] of alignment.anchors.entries()) {
    if (!isValidRational(anchor.scoreBeat) || !isReducedRational(anchor.scoreBeat)) {
      return 'Anchor score beat must be a finite rational value.'
    }
    if (!Number.isFinite(anchor.sourceSeconds)) {
      return 'Anchor Source Time must be a finite value.'
    }
    if (anchor.sourceSeconds < 0 || anchor.sourceSeconds > duration) {
      return 'Anchor Source Time must stay within the Source Audio duration.'
    }
    const beat = rationalToNumber(anchor.scoreBeat)
    if (beat < firstBeat - EPSILON || beat > lastBeat + EPSILON) {
      return 'Anchor score beat must stay within the score timeline.'
    }
    if (index > 0) {
      const previous = alignment.anchors[index - 1]!
      if (
        compareRationals(anchor.scoreBeat, previous.scoreBeat) <= 0
        || anchor.sourceSeconds <= previous.sourceSeconds
      ) {
        return 'Anchors must be strictly ordered by score beat and Source Time.'
      }
    }
  }
  const candidateProject = projectWithAlignment(project, alignment)
  for (const beat of [firstBeat, lastBeat]) {
    const mapped = sourceTimeAtScoreBeat(candidateProject, beat)
    if (!Number.isFinite(mapped)) {
      return 'The alignment does not produce a valid finite Source Time mapping.'
    }
  }
  return null
}

function finalizeMutation(
  project: PracticeProject,
  alignment: PracticeAlignment,
): AlignmentMutationResult {
  const error = validateAlignmentCandidate(project, alignment)
  if (error) return { ok: false, error }
  return { ok: true, alignment }
}

export function pinAlignment(
  project: PracticeProject,
  current: PracticeAlignment,
  targetBeat: number,
  sourceSeconds: number,
): AlignmentMutationResult {
  const snappedBeat = snapBeatToGrid(project, targetBeat)
  const existingId = current.anchors[0]?.id ?? null
  const anchor: PracticeAlignmentAnchor = {
    scoreBeat: snappedBeat,
    sourceSeconds,
    id: existingId,
  }
  const candidate: PracticeAlignment = {
    anchorRevision: current.anchorRevision + 1,
    tempoScale: cloneRational(current.tempoScale),
    anchors: [anchor],
  }
  return finalizeMutation(project, candidate)
}

export function offsetAlignment(
  project: PracticeProject,
  current: PracticeAlignment,
  deltaSeconds: number,
): AlignmentMutationResult {
  const anchor = current.anchors[0]
  if (!anchor) {
    return { ok: false, error: 'Pin a manual anchor before nudging its offset.' }
  }
  if (!Number.isFinite(deltaSeconds)) {
    return { ok: false, error: 'Offset nudge must be a finite value.' }
  }
  const rawSourceSeconds = anchor.sourceSeconds + deltaSeconds
  const duration = project.sourceAudio.durationSec
  const sourceSeconds =
    Math.abs(rawSourceSeconds) <= EPSILON
      ? 0
      : Math.abs(rawSourceSeconds - duration) <= EPSILON
        ? duration
        : rawSourceSeconds
  const candidate: PracticeAlignment = {
    anchorRevision: current.anchorRevision + 1,
    tempoScale: cloneRational(current.tempoScale),
    anchors: [
      {
        scoreBeat: cloneRational(anchor.scoreBeat),
        sourceSeconds,
        id: anchor.id ?? null,
      },
    ],
  }
  return finalizeMutation(project, candidate)
}

export function nudgeTempoScale(
  project: PracticeProject,
  current: PracticeAlignment,
  factor: PracticeRational,
): AlignmentMutationResult {
  if (current.anchors.length === 0) {
    return { ok: false, error: 'Pin a manual anchor before changing Tempo Scale.' }
  }
  if (!isValidRational(factor)) {
    return { ok: false, error: 'Tempo Scale nudge must be a finite positive rational value.' }
  }
  const candidate: PracticeAlignment = {
    anchorRevision: current.anchorRevision + 1,
    tempoScale: multiplyRationals(current.tempoScale, factor),
    anchors: current.anchors.map((anchor) => ({
      scoreBeat: cloneRational(anchor.scoreBeat),
      sourceSeconds: anchor.sourceSeconds,
      id: anchor.id ?? null,
    })),
  }
  return finalizeMutation(project, candidate)
}

export function resetAlignmentCandidate(current: PracticeAlignment): PracticeAlignment {
  return createProvisionalAlignment(current.anchorRevision + 1)
}

export function writtenBpmAtBeat(project: PracticeProject, beat: number): number {
  const entries = project.importedTab.writtenTempoMap
    .map((entry) => ({
      beat: rationalToNumber(entry.beat),
      bpm: rationalToNumber(entry.bpm),
    }))
    .filter((entry) => Number.isFinite(entry.beat) && Number.isFinite(entry.bpm) && entry.bpm > 0)
    .sort((left, right) => left.beat - right.beat)
  if (entries.length === 0) return DEFAULT_BPM
  let active = entries[0]!
  for (const entry of entries) {
    if (entry.beat <= beat + EPSILON) active = entry
    else break
  }
  return active.bpm
}

export function performedTempoAtBeat(
  project: PracticeProject,
  alignment: PracticeAlignment,
  beat: number,
): PerformedTempo {
  const writtenBpm = writtenBpmAtBeat(project, beat)
  const tempoScale = rationalToNumber(alignment.tempoScale)
  return {
    writtenBpm,
    tempoScale,
    performedBpm: writtenBpm / tempoScale,
  }
}

export function formatBpm(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—'
  return value.toFixed(1).replace(/\.0$/, '')
}

export function alignmentWarnings(
  project: PracticeProject,
  alignment: PracticeAlignment,
  beat: number,
): AlignmentWarning[] {
  const tempo = performedTempoAtBeat(project, alignment, beat)
  if (!Number.isFinite(tempo.tempoScale) || tempo.tempoScale <= 0) return []
  if (!Number.isFinite(tempo.performedBpm) || tempo.writtenBpm <= 0) return []
  const warnings: AlignmentWarning[] = []
  const ratio = tempo.performedBpm / tempo.writtenBpm
  if (ratio < MIN_TEMPO_RATIO || ratio > MAX_TEMPO_RATIO) {
    warnings.push({
      code: 'tempo-ratio',
      message:
        `Implied tempo is ${formatBpm(ratio)}× the written tempo ` +
        `(${formatBpm(tempo.writtenBpm)} BPM). Check the anchor and Tempo Scale.`,
    })
  }
  if (tempo.performedBpm < MIN_PERFORMED_BPM || tempo.performedBpm > MAX_PERFORMED_BPM) {
    warnings.push({
      code: 'performed-range',
      message:
        `Performed tempo ${formatBpm(tempo.performedBpm)} BPM is outside ` +
        `${MIN_PERFORMED_BPM}–${MAX_PERFORMED_BPM} BPM.`,
    })
  }
  return warnings
}

export function writtenSecondsAtBeat(project: PracticeProject, beat: number): number {
  return writtenTimeAtBeat(project.importedTab.writtenTempoMap, beat)
}
