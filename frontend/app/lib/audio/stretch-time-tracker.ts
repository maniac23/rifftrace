import type { StretchSegmentState } from './safe-stretch-scheduler'

const REPORT_PROJECTION_TOLERANCE_SECONDS = 0.5
const REPORT_REGRESSION_TOLERANCE_SECONDS = 0.02
const AUDIBLE_SEGMENT_TOLERANCE_SECONDS = 0.01

export interface StretchTimeTrackerOptions {
  getContextTime: () => number
  getContextOutputLatencySeconds: () => number
  engineLatencySeconds: number
  rate?: number
}

interface AcceptedWorkletReport {
  sourceAtReceiptSeconds: number
  receivedAtContextTime: number
}

/**
 * Normalizes Signalsmith's periodic worklet reports into audible Source Time.
 * Immediate reports triggered by `schedule()` use a different output-time
 * convention, so they are consumed separately; late or regressive periodic
 * reports are rejected instead of moving the transport backwards.
 */
export class StretchTimeTracker {
  private readonly getContextTime: () => number
  private readonly getContextOutputLatencySeconds: () => number
  private readonly engineLatencySeconds: number
  private readonly defaultRate: number
  private segment: StretchSegmentState | null = null
  private acceptedReport: AcceptedWorkletReport | null = null
  private pendingScheduleReports = 0

  constructor(options: StretchTimeTrackerOptions) {
    this.getContextTime = options.getContextTime
    this.getContextOutputLatencySeconds = options.getContextOutputLatencySeconds
    this.engineLatencySeconds = Math.max(0, options.engineLatencySeconds)
    this.defaultRate = options.rate ?? 1
  }

  noteScheduleDispatched(): void {
    this.pendingScheduleReports += 1
  }

  setSegment(segment: StretchSegmentState): void {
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
    const rate = this.rateFor(this.segment)
    const sourceAtReceipt = rawInputTime
      - (this.engineLatencySeconds + contextLatency) * rate
    if (!Number.isFinite(sourceAtReceipt)) return false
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
    if (!this.segment) return 0
    if (!this.segment.active) return this.segment.input
    if (this.acceptedReport && now >= this.acceptedReport.receivedAtContextTime) {
      const elapsed = now - this.acceptedReport.receivedAtContextTime
      return this.acceptedReport.sourceAtReceiptSeconds + elapsed * this.rateFor(this.segment)
    }
    return this.projectedAt(now)
  }

  clear(): void {
    this.segment = null
    this.acceptedReport = null
    this.pendingScheduleReports = 0
  }

  private projectedAt(contextTime: number): number {
    if (!this.segment) return 0
    if (!this.segment.active) return this.segment.input
    const audibleGraphTime = contextTime - this.contextLatencySeconds()
    const elapsed = Math.max(0, audibleGraphTime - this.segment.output)
    return this.segment.input + elapsed * this.rateFor(this.segment)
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
