import type {
  PracticeMeasure,
  PracticeProject,
  PracticeTempoMapEntry,
} from '~/lib/practice-schemas'
import { addRationals, compareRationals, rational } from '~/lib/practice-rational'

export interface TabGridCandidate {
  readonly measures: readonly PracticeMeasure[]
  readonly writtenTempoMap: readonly PracticeTempoMapEntry[]
}

function measureGridsMatch(
  current: readonly PracticeMeasure[],
  candidate: readonly PracticeMeasure[],
): boolean {
  if (current.length !== candidate.length) return false
  return current.every((measure, index) => {
    const next = candidate[index]
    if (!next) return false
    return (
      compareRationals(measure.startBeat, next.startBeat) === 0 &&
      compareRationals(measure.durationBeats, next.durationBeats) === 0 &&
      measure.timeSignature.numerator === next.timeSignature.numerator &&
      measure.timeSignature.denominator === next.timeSignature.denominator
    )
  })
}

function writtenTempoMapsMatch(
  current: readonly PracticeTempoMapEntry[],
  candidate: readonly PracticeTempoMapEntry[],
): boolean {
  if (current.length !== candidate.length) return false
  return current.every((entry, index) => {
    const next = candidate[index]
    if (!next) return false
    return (
      compareRationals(entry.beat, next.beat) === 0 && compareRationals(entry.bpm, next.bpm) === 0
    )
  })
}

export function replacementPreservesAlignment(
  project: PracticeProject,
  candidate: TabGridCandidate,
): boolean {
  const current = project.importedTab
  if (
    !measureGridsMatch(current.measures, candidate.measures) ||
    !writtenTempoMapsMatch(current.writtenTempoMap, candidate.writtenTempoMap)
  ) {
    return false
  }

  const firstMeasure = candidate.measures[0]
  const lastMeasure = candidate.measures[candidate.measures.length - 1]
  if (!firstMeasure || !lastMeasure) return project.alignment.anchors.length === 0

  const zero = rational(0)
  const firstBeat = firstMeasure.startBeat
  const lastBeat = addRationals(lastMeasure.startBeat, lastMeasure.durationBeats)
  const audioDurationSec = project.sourceAudio.durationSec
  return project.alignment.anchors.every(
    (anchor) =>
      anchor.sourceSeconds >= 0 &&
      anchor.sourceSeconds <= audioDurationSec &&
      compareRationals(anchor.scoreBeat, zero) >= 0 &&
      compareRationals(anchor.scoreBeat, firstBeat) >= 0 &&
      compareRationals(anchor.scoreBeat, lastBeat) <= 0,
  )
}
