import type { StretchSegmentState } from './safe-stretch-scheduler'
import { wrapSourceTime } from '../practice-loop'

const REPORT_PROJECTION_TOLERANCE_SECONDS = 0.5
const REPORT_REGRESSION_TOLERANCE_SECONDS = 0.02
const AUDIBLE_SEGMENT_TOLERANCE_SECONDS = 0.01
const CONTINUOUS_SEGMENT_TOLERANCE_SECONDS = 0.001
const LOOP_SPAN_EPSILON_SECONDS = 0.000001

export interface StretchTimeTrackerOptions {
  getContextTime: () => number
  getContextOutputLatencySeconds: () => number
  engineInputLatencySeconds: number
  engineOutputLatencySeconds: number
  rate?: number
}

interface AcceptedWorkletReport {
  sourceAtReceiptSeconds: number
  receivedAtContextTime: number
}

function loopSpanOf(segment: StretchSegmentState): number | null {
  const loopStart = Number(segment.loopStart)
  const loopEnd = Number(segment.loopEnd)
  if (!Number.isFinite(loopStart) || !Number.isFinite(loopEnd)) return null
  const span = loopEnd - loopStart
  return span > LOOP_SPAN_EPSILON_SECONDS ? span : null
}

function alignToLoopCycle(
  candidateSeconds: number,
  referenceSeconds: number,
  spanSeconds: number,
): number {
  const cycles = Math.round((referenceSeconds - candidateSeconds) / spanSeconds)
  return candidateSeconds + cycles * spanSeconds
}

/**
 * Normalizes Signalsmith's periodic worklet reports into audible Source Time.
 * Immediate reports triggered by `schedule()` use a different output-time
 * convention, so they are consumed separately; late or regressive periodic
 * reports are rejected instead of moving the transport backwards.
 * When native `loopStart`/`loopEnd` fields are present on an active segment,
 * unwrapped extrapolation is folded modulo the loop span so Pre-roll (< A)
 * plays straight through while wraps never look like source regressions.
 */
export class StretchTimeTracker {
  private readonly getContextTime: () => number
  private readonly getContextOutputLatencySeconds: () => number
  private readonly engineInputLatencySeconds: number
  private readonly engineOutputLatencySeconds: number
  private readonly defaultRate: number
  private segment: StretchSegmentState | null = null
  private previousSegment: StretchSegmentState | null = null
  private acceptedReport: AcceptedWorkletReport | null = null
  private pendingScheduleReports = 0

  constructor(options: StretchTimeTrackerOptions) {
    this.getContextTime = options.getContextTime
    this.getContextOutputLatencySeconds = options.getContextOutputLatencySeconds
    this.engineInputLatencySeconds = Math.max(0, options.engineInputLatencySeconds)
    this.engineOutputLatencySeconds = Math.max(0, options.engineOutputLatencySeconds)
    this.defaultRate = options.rate ?? 1
  }

  noteScheduleDispatched(): void {
    this.pendingScheduleReports += 1
  }

  setSegment(segment: StretchSegmentState): void {
    const previous = this.segment
    const isContinuousRateChange = previous !== null
      && previous.active
      && segment.active
      && segment.output > previous.output
      && segment.rate !== previous.rate
      && Math.abs(
        segment.input
          - this.projectSegmentUnwrappedAt(previous, segment.output + this.contextLatencySeconds()),
      ) <= CONTINUOUS_SEGMENT_TOLERANCE_SECONDS
    this.previousSegment = isContinuousRateChange ? previous : null
    this.segment = { ...segment }
    this.acceptedReport = null
  }

  acceptWorkletTime(rawInputTime: number): boolean {
    if (this.pendingScheduleReports > 0) {
      this.pendingScheduleReports -= 1
      return false
    }
    if (!Number.isFinite(rawInputTime) || !this.segment) return false
    const now = this.getContextTime()
    const contextLatency = this.contextLatencySeconds()
    const audibleGraphTime = now - contextLatency
    if (this.segment.output > audibleGraphTime + AUDIBLE_SEGMENT_TOLERANCE_SECONDS) {
      return false
    }
    const segment = this.segmentAt(now) ?? this.segment
    const rate = this.rateFor(segment)
    const sourceAtReceipt = rawInputTime
      - this.engineInputLatencySeconds
      - (this.engineOutputLatencySeconds + contextLatency) * rate
    if (!Number.isFinite(sourceAtReceipt)) return false

    const span = loopSpanOf(segment)
    if (span !== null) {
      const projectedUnwrapped = this.projectSegmentUnwrappedAt(segment, now)
      const referenceUnwrapped = this.acceptedReport
        && now >= this.acceptedReport.receivedAtContextTime
        ? this.acceptedReport.sourceAtReceiptSeconds
          + (now - this.acceptedReport.receivedAtContextTime) * rate
        : projectedUnwrapped
      const aligned = alignToLoopCycle(sourceAtReceipt, referenceUnwrapped, span)
      if (Math.abs(aligned - referenceUnwrapped) > REPORT_PROJECTION_TOLERANCE_SECONDS) {
        return false
      }
      if (this.acceptedReport) {
        const elapsed = Math.max(0, now - this.acceptedReport.receivedAtContextTime)
        const expectedMinimum = this.acceptedReport.sourceAtReceiptSeconds
          + elapsed * rate
          - REPORT_REGRESSION_TOLERANCE_SECONDS
        if (aligned < expectedMinimum) return false
      }
      this.acceptedReport = {
        sourceAtReceiptSeconds: aligned,
        receivedAtContextTime: now,
      }
      return true
    }

    const projected = this.projectedAt(now)
    if (Math.abs(sourceAtReceipt - projected) > REPORT_PROJECTION_TOLERANCE_SECONDS) {
      return false
    }
    if (this.acceptedReport) {
      const elapsed = Math.max(0, now - this.acceptedReport.receivedAtContextTime)
      const expectedMinimum = this.acceptedReport.sourceAtReceiptSeconds
        + elapsed * rate
        - REPORT_REGRESSION_TOLERANCE_SECONDS
      if (sourceAtReceipt < expectedMinimum) return false
    }
    this.acceptedReport = {
      sourceAtReceiptSeconds: sourceAtReceipt,
      receivedAtContextTime: now,
    }
    return true
  }

  getAudibleSourceTime(now = this.getContextTime()): number {
    const segment = this.segmentAt(now)
    if (!segment) return 0
    if (!segment.active) {
      return loopSpanOf(segment) !== null ? this.wrapForSegment(segment, segment.input) : segment.input
    }
    if (
      segment === this.segment
      && this.acceptedReport
      && now >= this.acceptedReport.receivedAtContextTime
    ) {
      const elapsed = now - this.acceptedReport.receivedAtContextTime
      const unwrapped = this.acceptedReport.sourceAtReceiptSeconds + elapsed * this.rateFor(segment)
      return this.wrapForSegment(segment, unwrapped)
    }
    return this.projectSegmentAt(segment, now)
  }

  clear(): void {
    this.segment = null
    this.previousSegment = null
    this.acceptedReport = null
    this.pendingScheduleReports = 0
  }

  private projectedAt(contextTime: number): number {
    const segment = this.segmentAt(contextTime)
    if (!segment) return 0
    return this.projectSegmentAt(segment, contextTime)
  }

  private wrapForSegment(segment: StretchSegmentState, sourceSeconds: number): number {
    const loopStart = Number(segment.loopStart)
    const loopEnd = Number(segment.loopEnd)
    if (loopSpanOf(segment) === null) return sourceSeconds
    return wrapSourceTime(sourceSeconds, loopStart, loopEnd)
  }

  private projectSegmentUnwrappedAt(
    segment: StretchSegmentState,
    contextTime: number,
  ): number {
    if (!segment.active) return segment.input
    const audibleGraphTime = contextTime - this.contextLatencySeconds()
    const elapsed = Math.max(0, audibleGraphTime - segment.output)
    return segment.input + elapsed * this.rateFor(segment)
  }

  private projectSegmentAt(
    segment: StretchSegmentState,
    contextTime: number,
  ): number {
    if (!segment.active) return this.wrapForSegment(segment, segment.input)
    return this.wrapForSegment(
      segment,
      this.projectSegmentUnwrappedAt(segment, contextTime),
    )
  }

  private segmentAt(contextTime: number): StretchSegmentState | null {
    if (!this.segment) return null
    if (this.previousSegment) {
      const audibleGraphTime = contextTime - this.contextLatencySeconds()
      if (audibleGraphTime < this.segment.output) return this.previousSegment
    }
    return this.segment
  }

  private rateFor(segment: StretchSegmentState): number {
    return Number.isFinite(segment.rate) && segment.rate > 0
      ? segment.rate
      : this.defaultRate
  }

  private contextLatencySeconds(): number {
    const latency = this.getContextOutputLatencySeconds()
    return Number.isFinite(latency) && latency > 0 ? latency : 0
  }
}
