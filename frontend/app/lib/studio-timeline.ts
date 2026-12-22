import type { PracticeProject, PracticeRational, PracticeTempoMapEntry } from '~/lib/practice-schemas'

export interface StudioSelection {
  sourceSeconds: number
  scoreBeat: number
  measureIndex: number
  beatInMeasure: number
  beatNumber: number
  clamped: 'start' | 'end' | null
  origin: 'waveform' | 'score'
}

export interface StudioTimelineRange {
  firstBeat: number
  lastBeat: number
}

const DEFAULT_BPM = 120
const EPSILON = 1e-9

export function rationalToNumber(value: PracticeRational): number {
  return value.numerator / value.denominator
}

function tempoPoints(tempoMap: PracticeTempoMapEntry[]): Array<{ beat: number; bps: number }> {
  const source = tempoMap.length > 0 ? tempoMap : [{ beat: { numerator: 0, denominator: 1 }, bpm: { numerator: DEFAULT_BPM, denominator: 1 } }]
  return source
    .map((entry) => ({
      beat: rationalToNumber(entry.beat),
      bps: rationalToNumber(entry.bpm) / 60,
    }))
    .filter((entry) => Number.isFinite(entry.beat) && Number.isFinite(entry.bps) && entry.bps > 0)
    .sort((left, right) => left.beat - right.beat)
}

export function writtenTimeAtBeat(tempoMap: PracticeTempoMapEntry[], beat: number): number {
  const points = tempoPoints(tempoMap)
  const first = points[0]!
  let time = 0
  if (beat <= first.beat) {
    return (beat - first.beat) / first.bps
  }
  let cursorBeat = first.beat
  let cursorBps = first.bps
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index]!
    if (beat <= point.beat) {
      return time + (beat - cursorBeat) / cursorBps
    }
    time += (point.beat - cursorBeat) / cursorBps
    cursorBeat = point.beat
    cursorBps = point.bps
  }
  return time + (beat - cursorBeat) / cursorBps
}

export function beatAtWrittenTime(tempoMap: PracticeTempoMapEntry[], seconds: number): number {
  const points = tempoPoints(tempoMap)
  const first = points[0]!
  let time = 0
  let cursorBeat = first.beat
  let cursorBps = first.bps
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index]!
    const segmentTime = (point.beat - cursorBeat) / cursorBps
    if (seconds <= time + segmentTime + EPSILON) {
      return cursorBeat + (seconds - time) * cursorBps
    }
    time += segmentTime
    cursorBeat = point.beat
    cursorBps = point.bps
  }
  return cursorBeat + (seconds - time) * cursorBps
}

export function studioTimelineRange(project: PracticeProject): StudioTimelineRange {
  const measures = project.importedTab.measures
  if (measures.length === 0) {
    return { firstBeat: 0, lastBeat: 0 }
  }
  const first = measures[0]!
  const last = measures[measures.length - 1]!
  const firstBeat = rationalToNumber(first.startBeat)
  const lastBeat = rationalToNumber(last.startBeat) + rationalToNumber(last.durationBeats)
  return { firstBeat, lastBeat: Math.max(firstBeat, lastBeat) }
}

function anchorList(project: PracticeProject): Array<{ beat: number; source: number }> {
  const configured = project.alignment.anchors
    .map((anchor) => ({
      beat: rationalToNumber(anchor.scoreBeat),
      source: anchor.sourceSeconds,
    }))
    .filter((anchor) => Number.isFinite(anchor.beat) && Number.isFinite(anchor.source))
    .sort((left, right) => left.beat - right.beat)
  if (configured.length > 0) {
    return configured
  }
  return [{ beat: 0, source: 0 }]
}

function mappedSourceForBeat(project: PracticeProject, beat: number): number {
  const tempoMap = project.importedTab.writtenTempoMap
  const anchors = anchorList(project)
  if (anchors.length === 1) {
    const anchor = anchors[0]!
    const scale = rationalToNumber(project.alignment.tempoScale)
    return (
      anchor.source +
      scale * (writtenTimeAtBeat(tempoMap, beat) - writtenTimeAtBeat(tempoMap, anchor.beat))
    )
  }
  const written = anchors.map((anchor) => writtenTimeAtBeat(tempoMap, anchor.beat))
  const targetWritten = writtenTimeAtBeat(tempoMap, beat)
  let segmentIndex = 0
  if (beat >= anchors[anchors.length - 1]!.beat) {
    segmentIndex = anchors.length - 2
  } else if (beat > anchors[0]!.beat) {
    for (let index = 0; index < anchors.length - 1; index += 1) {
      if (beat <= anchors[index + 1]!.beat) {
        segmentIndex = index
        break
      }
    }
  }
  const left = anchors[segmentIndex]!
  const right = anchors[segmentIndex + 1]!
  const writtenDelta = written[segmentIndex + 1]! - written[segmentIndex]!
  if (Math.abs(writtenDelta) < EPSILON) {
    return left.source
  }
  const fraction = (targetWritten - written[segmentIndex]!) / writtenDelta
  return left.source + fraction * (right.source - left.source)
}

function mappedBeatForSource(project: PracticeProject, sourceSeconds: number): number {
  const tempoMap = project.importedTab.writtenTempoMap
  const anchors = anchorList(project)
  if (anchors.length === 1) {
    const anchor = anchors[0]!
    const scale = rationalToNumber(project.alignment.tempoScale)
    if (!Number.isFinite(scale) || Math.abs(scale) < EPSILON) {
      return anchor.beat
    }
    const targetWritten =
      writtenTimeAtBeat(tempoMap, anchor.beat) + (sourceSeconds - anchor.source) / scale
    return beatAtWrittenTime(tempoMap, targetWritten)
  }
  const written = anchors.map((anchor) => writtenTimeAtBeat(tempoMap, anchor.beat))
  let segmentIndex = 0
  if (sourceSeconds >= anchors[anchors.length - 1]!.source) {
    segmentIndex = anchors.length - 2
  } else if (sourceSeconds > anchors[0]!.source) {
    for (let index = 0; index < anchors.length - 1; index += 1) {
      if (sourceSeconds <= anchors[index + 1]!.source) {
        segmentIndex = index
        break
      }
    }
  }
  const left = anchors[segmentIndex]!
  const right = anchors[segmentIndex + 1]!
  const sourceDelta = right.source - left.source
  if (Math.abs(sourceDelta) < EPSILON) {
    return left.beat
  }
  const fraction = (sourceSeconds - left.source) / sourceDelta
  const targetWritten =
    written[segmentIndex]! + fraction * (written[segmentIndex + 1]! - written[segmentIndex]!)
  return beatAtWrittenTime(tempoMap, targetWritten)
}

export function sourceTimeAtScoreBeat(project: PracticeProject, scoreBeat: number): number {
  return mappedSourceForBeat(project, scoreBeat)
}

export function scoreBeatAtSourceTime(project: PracticeProject, sourceSeconds: number): number {
  return mappedBeatForSource(project, sourceSeconds)
}

function measureAtBeat(project: PracticeProject, scoreBeat: number) {
  const measures = project.importedTab.measures
  if (measures.length === 0) {
    return {
      measureIndex: 0,
      beatInMeasure: 0,
      beatNumber: 1,
    }
  }
  let measure = measures[measures.length - 1]!
  for (const candidate of measures) {
    const end = rationalToNumber(candidate.startBeat) + rationalToNumber(candidate.durationBeats)
    if (scoreBeat < end - EPSILON) {
      measure = candidate
      break
    }
  }
  const start = rationalToNumber(measure.startBeat)
  const duration = rationalToNumber(measure.durationBeats)
  const beatInMeasure = Math.min(duration, Math.max(0, scoreBeat - start))
  const beatNumber = Math.max(
    1,
    Math.min(Math.ceil(duration - EPSILON), Math.floor(beatInMeasure + EPSILON) + 1),
  )
  return {
    measureIndex: measure.index,
    beatInMeasure,
    beatNumber,
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

export function resolveStudioSelectionAtSource(
  project: PracticeProject,
  sourceSeconds: number,
): StudioSelection {
  const duration = project.sourceAudio.durationSec
  const finite = Number.isFinite(sourceSeconds) ? sourceSeconds : 0
  const canonicalSource = clamp(finite, 0, duration)
  const rawBeat = mappedBeatForSource(project, canonicalSource)
  const { firstBeat, lastBeat } = studioTimelineRange(project)
  const scoreBeat = clamp(rawBeat, firstBeat, lastBeat)
  const clamped = rawBeat < firstBeat - EPSILON ? 'start' : rawBeat > lastBeat + EPSILON ? 'end' : null
  return {
    sourceSeconds: canonicalSource,
    scoreBeat,
    ...measureAtBeat(project, scoreBeat),
    clamped,
    origin: 'waveform',
  }
}

export function resolveStudioSelectionAtScoreBeat(
  project: PracticeProject,
  scoreBeat: number,
): StudioSelection {
  const finite = Number.isFinite(scoreBeat) ? scoreBeat : 0
  const { firstBeat, lastBeat } = studioTimelineRange(project)
  const clampedBeat = clamp(finite, firstBeat, lastBeat)
  const source = mappedSourceForBeat(project, clampedBeat)
  return {
    sourceSeconds: clamp(source, 0, project.sourceAudio.durationSec),
    scoreBeat: clampedBeat,
    ...measureAtBeat(project, clampedBeat),
    clamped: finite < firstBeat - EPSILON ? 'start' : finite > lastBeat + EPSILON ? 'end' : null,
    origin: 'score',
  }
}

export function resolveStudioSelectionAtMeasure(
  project: PracticeProject,
  measureIndex: number,
): StudioSelection {
  const measure =
    project.importedTab.measures.find((candidate) => candidate.index === measureIndex) ??
    project.importedTab.measures[0]
  if (!measure) {
    return resolveStudioSelectionAtScoreBeat(project, 0)
  }
  return resolveStudioSelectionAtScoreBeat(project, rationalToNumber(measure.startBeat))
}

export function formatStudioTime(seconds: number): string {
  const finite = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  return `${finite.toFixed(2)}s`
}

export function formatStudioSourceClock(seconds: number): string {
  const finite = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const minutes = Math.floor(finite / 60)
  const remainder = finite - minutes * 60
  return `${minutes}:${remainder.toFixed(2).padStart(5, '0')}`
}

export function formatStudioSelection(selection: StudioSelection): string {
  return `Measure ${selection.measureIndex + 1} · Beat ${selection.beatNumber}`
}

export function formatStudioPosition(selection: StudioSelection): string {
  return `M${selection.measureIndex + 1} · Beat ${selection.beatNumber} · ${formatStudioTime(selection.sourceSeconds)}`
}
