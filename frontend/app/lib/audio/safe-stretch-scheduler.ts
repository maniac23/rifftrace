export const STRETCH_SCHEDULER_GUARD_SECONDS = 0.02
export const STRETCH_SCHEDULER_LEAD_SECONDS = 0.02

export interface StretchSegmentState {
  active: boolean
  input: number
  output: number
  rate: number
  [field: string]: unknown
}

export interface StretchScheduleRequest {
  active?: boolean
  input?: number | null
  output?: number
  rate?: number
  [field: string]: unknown
}

export interface StretchSchedulerTarget {
  schedule(change: Record<string, unknown>): Promise<unknown> | unknown
}

export interface SafeStretchSchedulerOptions {
  now: () => number
  target: StretchSchedulerTarget
  guardSeconds?: number
  leadSeconds?: number
  onError?: (error: unknown) => void
}

export interface ScheduledHandle {
  readonly output: number | null
  readonly committed: Promise<StretchSegmentState>
}

interface QueueEntry {
  request: StretchScheduleRequest
  requestedOutput: number | null
  targetOutput: number
  sequence: number
  resolve: (state: StretchSegmentState) => void
  reject: (reason: unknown) => void
  isSettled: boolean
}

const INITIAL_STATE: StretchSegmentState = {
  active: false,
  input: 0,
  output: 0,
  rate: 1,
}

/**
 * Serializes Signalsmith Stretch schedule changes under the #79 safe protocol:
 * an inactive sentinel precedes playback, one future segment may be pending at
 * a time, and changes wait locally until their intended output time arrives.
 */
export class SafeStretchScheduler {
  private readonly now: () => number
  private readonly target: StretchSchedulerTarget
  private readonly guardSeconds: number
  private readonly leadSeconds: number
  private readonly onError?: (error: unknown) => void
  private queue: QueueEntry[] = []
  private sequence = 0
  private lastDispatchedOutput: number | null = null
  private lastState: StretchSegmentState = { ...INITIAL_STATE }
  private hasSentinel = false
  private isDisposed = false

  constructor(options: SafeStretchSchedulerOptions) {
    this.now = options.now
    this.target = options.target
    this.guardSeconds = options.guardSeconds ?? STRETCH_SCHEDULER_GUARD_SECONDS
    this.leadSeconds = options.leadSeconds ?? STRETCH_SCHEDULER_LEAD_SECONDS
    this.onError = options.onError
  }

  get state(): StretchSegmentState {
    return { ...this.lastState }
  }

  get pendingCount(): number {
    return this.queue.length
  }

  enqueue(request: StretchScheduleRequest): ScheduledHandle {
    if (this.isDisposed) {
      return {
        output: null,
        committed: Promise.reject(new Error('The stretch scheduler has been disposed.')),
      }
    }

    const now = this.now()
    const requestedOutput = typeof request.output === 'number' && Number.isFinite(request.output)
      ? request.output
      : null
    const output = requestedOutput !== null && requestedOutput >= now ? requestedOutput : null
    const targetOutput = output ?? now + this.leadSeconds

    let resolveCommitted: (state: StretchSegmentState) => void = () => undefined
    let rejectCommitted: (reason: unknown) => void = () => undefined
    const committed = new Promise<StretchSegmentState>((resolve, reject) => {
      resolveCommitted = resolve
      rejectCommitted = reject
    })
    const entry: QueueEntry = {
      request: { ...request },
      requestedOutput: output,
      targetOutput,
      sequence: this.sequence,
      resolve: resolveCommitted,
      reject: rejectCommitted,
      isSettled: false,
    }
    this.sequence += 1
    this.queue.push(entry)
    this.queue.sort(
      (left, right) => left.targetOutput - right.targetOutput || left.sequence - right.sequence,
    )
    this.pump()
    return {
      output: entry.requestedOutput !== null && entry.requestedOutput >= this.now()
        ? entry.requestedOutput
        : null,
      committed,
    }
  }

  pump(): void {
    if (this.isDisposed || this.queue.length === 0) return
    const now = this.now()
    if (this.lastDispatchedOutput !== null && now <= this.lastDispatchedOutput + this.guardSeconds) {
      return
    }

    const entry = this.queue[0]
    if (!entry) return
    if (entry.requestedOutput !== null && now < entry.requestedOutput - this.leadSeconds) {
      return
    }

    if (!this.hasSentinel) {
      this.dispatchSentinel(now)
      return
    }

    this.queue.shift()
    this.dispatch(entry, now)
  }

  dispose(): void {
    if (this.isDisposed) return
    this.isDisposed = true
    const error = new Error('The stretch scheduler was disposed before the change was applied.')
    for (const entry of this.queue.splice(0)) {
      if (!entry.isSettled) {
        entry.isSettled = true
        entry.reject(error)
      }
    }
  }

  private dispatchSentinel(now: number): void {
    this.hasSentinel = true
    const sentinelState: StretchSegmentState = {
      ...this.lastState,
      active: false,
      input: 0,
      output: -1,
      rate: this.lastState.rate,
    }
    this.lastState = sentinelState
    this.lastDispatchedOutput = -1
    this.invokeSchedule({ active: false, input: null, output: -1, rate: sentinelState.rate })
    if (this.lastDispatchedOutput !== null && now <= this.lastDispatchedOutput + this.guardSeconds) {
      return
    }
    this.pump()
  }

  private dispatch(entry: QueueEntry, now: number): void {
    const request = entry.request
    const output = entry.requestedOutput !== null && entry.requestedOutput >= now
      ? entry.requestedOutput
      : now + this.leadSeconds
    const previous = this.lastState
    const next: StretchSegmentState = { ...previous }
    for (const [field, value] of Object.entries(request)) {
      if (field === 'input' || field === 'output') continue
      next[field] = value
    }
    next.output = output
    next.active = request.active ?? previous.active
    next.rate = typeof request.rate === 'number' && Number.isFinite(request.rate) && request.rate > 0
      ? request.rate
      : previous.rate

    const hasExplicitInput = typeof request.input === 'number' && Number.isFinite(request.input)
    if (hasExplicitInput) {
      next.input = request.input as number
    } else {
      const previousRate = previous.active ? previous.rate : 0
      next.input = previous.input + (output - previous.output) * previousRate
    }

    const wire: Record<string, unknown> = { ...next, input: hasExplicitInput ? next.input : null }
    this.lastState = next
    this.lastDispatchedOutput = output
    const acknowledge = (): void => {
      if (entry.isSettled) return
      entry.isSettled = true
      entry.resolve({ ...next })
    }
    const reject = (error: unknown): void => {
      if (entry.isSettled) return
      entry.isSettled = true
      entry.reject(error)
    }
    try {
      const result = this.target.schedule(wire)
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        ;(result as Promise<unknown>).then(acknowledge, (error: unknown) => {
          reject(error)
          this.onError?.(error)
        })
      } else {
        acknowledge()
      }
    } catch (error) {
      reject(error)
      this.onError?.(error)
    }
  }

  private invokeSchedule(change: Record<string, unknown>): void {
    try {
      const result = this.target.schedule(change)
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        ;(result as Promise<unknown>).catch((error: unknown) => {
          this.onError?.(error)
        })
      }
    } catch (error) {
      this.onError?.(error)
    }
  }
}
