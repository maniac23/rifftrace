export type PracticeTransportStatus = 'idle' | 'loading' | 'ready' | 'unavailable'
export type PracticeTransportPlayback = 'stopped' | 'playing' | 'paused'

const END_OF_RECORDING_EPSILON_SECONDS = 0.0001

export interface PracticeTransportSnapshot {
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  message: string | null
}

export interface PracticeTransportEngine {
  readonly waveformPeaks?: readonly number[]
  start(positionSeconds: number): Promise<void>
  resume(): Promise<void>
  pause(): Promise<number>
  stop(positionSeconds: number): Promise<void>
  seek(positionSeconds: number): Promise<void>
  getSourceTime(): number
  setErrorHandler?(handler: (error: unknown) => void): void
  dispose(): void
}

export type PracticeTransportEngineFactory = (
  audioUrl: string,
  projectId: string,
) => Promise<PracticeTransportEngine>

export interface PracticeTransportOptions {
  createEngine: PracticeTransportEngineFactory
  durationSeconds: number
  startSeconds?: number
  onSnapshot?: (snapshot: PracticeTransportSnapshot) => void
}

export interface PracticeTransportView {
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  message: string | null
  waveformPeaks: readonly number[]
  canPlay: boolean
  canStop: boolean
}

/**
 * Source Time is the only practice clock. Output latency is removed so the
 * waveform playhead, time readout and score cursor describe audible sound.
 */
export function audibleSourceTimeAt(input: {
  engineInputTime: number
  engineLatencySeconds: number
  contextOutputLatencySeconds: number
  elapsedSinceEngineUpdateSeconds: number
  rate?: number
}): number {
  const rate = input.rate ?? 1
  const elapsed = Math.max(0, input.elapsedSinceEngineUpdateSeconds)
  const latency = Math.max(0, input.engineLatencySeconds)
    + Math.max(0, input.contextOutputLatencySeconds)
  return input.engineInputTime + elapsed * rate - latency * rate
}

export class PracticeTransport {
  private readonly createEngine: PracticeTransportEngineFactory
  private readonly durationSeconds: number
  private readonly startSeconds: number
  private readonly onSnapshot?: (snapshot: PracticeTransportSnapshot) => void
  private engine: PracticeTransportEngine | null = null
  private status: PracticeTransportStatus = 'idle'
  private playback: PracticeTransportPlayback = 'stopped'
  private sourceSeconds: number
  private message: string | null = null
  private waveformPeaks: readonly number[] = []
  private generation = 0
  private disposed = false
  private readonly audioUrl: string
  private readonly projectId: string
  private initialization: Promise<void> | null = null
  private operationQueue: Promise<void> = Promise.resolve()

  constructor(
    audioUrl: string,
    projectId: string,
    options: PracticeTransportOptions,
  ) {
    this.audioUrl = audioUrl
    this.projectId = projectId
    this.createEngine = options.createEngine
    this.durationSeconds = Math.max(0, options.durationSeconds)
    this.startSeconds = clamp(options.startSeconds ?? 0, 0, this.durationSeconds)
    this.sourceSeconds = this.startSeconds
    this.onSnapshot = options.onSnapshot
  }

  get view(): PracticeTransportView {
    const snapshot = this.snapshot()
    return {
      ...snapshot,
      waveformPeaks: this.waveformPeaks,
      canPlay: this.status === 'ready' && this.durationSeconds > 0,
      canStop: this.status === 'ready'
        && (this.playback !== 'stopped' || this.sourceSeconds !== this.startSeconds),
    }
  }

  initialize(): Promise<void> {
    if (this.disposed || this.status === 'ready') return Promise.resolve()
    if (this.status === 'loading' && this.initialization) return this.initialization
    const generation = ++this.generation
    this.status = 'loading'
    this.message = null
    this.emit()
    const initialization = this.initializeEngine(generation)
    this.initialization = initialization
    return initialization
  }

  async waitUntilReady(): Promise<void> {
    if (this.status === 'idle') {
      await this.initialize()
      return
    }
    if (this.status === 'loading' && this.initialization) {
      await this.initialization
    }
  }

  play(): Promise<void> {
    if (this.status === 'idle') void this.initialize()
    return this.runOperation(() => this.playOperation())
  }

  pause(): Promise<void> {
    return this.runOperation(() => this.pauseOperation())
  }

  togglePlayback(): Promise<void> {
    if (this.status === 'idle') void this.initialize()
    return this.runOperation(async () => {
      if (this.playback === 'playing') await this.pauseOperation()
      else await this.playOperation()
    })
  }

  stop(): Promise<void> {
    return this.runOperation(() => this.stopOperation())
  }

  seek(seconds: number): Promise<void> {
    if (this.durationSeconds <= 0 || this.status === 'unavailable') return Promise.resolve()
    if (this.status === 'idle' || this.status === 'loading') {
      this.sourceSeconds = clamp(seconds, 0, this.durationSeconds)
      this.emit()
      return Promise.resolve()
    }
    return this.runOperation(() => this.seekOperation(seconds))
  }

  /**
   * Advances the shared audible clock. Called once per animation frame while
   * playing; paused and stopped positions only change through explicit actions.
   */
  tick(): number {
    if (this.status !== 'ready' || !this.engine || this.playback !== 'playing') {
      return this.sourceSeconds
    }
    const next = this.engine.getSourceTime()
    if (!Number.isFinite(next)) return this.sourceSeconds
    if (next >= this.durationSeconds - END_OF_RECORDING_EPSILON_SECONDS) {
      this.completeAtEnd()
      return this.sourceSeconds
    }
    this.sourceSeconds = clamp(next, 0, this.durationSeconds)
    return this.sourceSeconds
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation += 1
    try {
      this.engine?.dispose()
    } finally {
      this.engine = null
    }
  }

  private async initializeEngine(generation: number): Promise<void> {
    try {
      const engine = await this.createEngine(this.audioUrl, this.projectId)
      if (this.disposed || generation !== this.generation) {
        engine.dispose()
        return
      }
      this.engine = engine
      this.waveformPeaks = engine.waveformPeaks ? [...engine.waveformPeaks] : []
      engine.setErrorHandler?.((error) => {
        if (!this.disposed && generation === this.generation) this.fail(error)
      })
      this.status = 'ready'
      this.playback = 'stopped'
      this.emit()
    } catch (error) {
      if (!this.disposed && generation === this.generation) this.fail(error)
    } finally {
      if (generation === this.generation) this.initialization = null
    }
  }

  private runOperation(operation: () => Promise<void>): Promise<void> {
    const result = this.operationQueue.then(async () => {
      if (this.disposed) return
      try {
        await operation()
      } catch (error) {
        if (!this.disposed) this.fail(error)
      }
    })
    this.operationQueue = result.catch(() => undefined)
    return result
  }

  private async playOperation(): Promise<void> {
    if (this.status === 'idle' || this.status === 'loading') await this.waitUntilReady()
    const engine = this.engine
    if (this.disposed || this.status !== 'ready' || !engine || this.durationSeconds <= 0) return
    if (this.playback === 'playing') return
    const isAtEnd = this.sourceSeconds >= this.durationSeconds - END_OF_RECORDING_EPSILON_SECONDS
    if (this.playback === 'paused' && !isAtEnd) {
      await engine.resume()
    } else {
      const position = isAtEnd ? this.startSeconds : clamp(this.sourceSeconds, 0, this.durationSeconds)
      await engine.start(position)
      if (this.engine === engine) this.sourceSeconds = position
    }
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    this.playback = 'playing'
    this.syncFromEngine()
    this.emit()
  }

  private async pauseOperation(): Promise<void> {
    const engine = this.engine
    if (this.status !== 'ready' || !engine || this.playback !== 'playing') return
    const position = clamp(await engine.pause(), 0, this.durationSeconds)
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    this.sourceSeconds = position
    this.playback = 'paused'
    this.emit()
  }

  private async stopOperation(): Promise<void> {
    const engine = this.engine
    if (this.status !== 'ready' || !engine) return
    await engine.stop(this.startSeconds)
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    this.playback = 'stopped'
    this.sourceSeconds = this.startSeconds
    this.emit()
  }

  private async seekOperation(seconds: number): Promise<void> {
    if (this.durationSeconds <= 0 || this.status === 'unavailable') return
    const target = clamp(seconds, 0, this.durationSeconds)
    const engine = this.engine
    if (this.status !== 'ready' || !engine) {
      this.sourceSeconds = target
      this.emit()
      return
    }
    const previousSeconds = this.sourceSeconds
    if (this.playback !== 'playing') {
      this.sourceSeconds = target
      this.emit()
    }
    try {
      await engine.seek(target)
    } catch (error) {
      if (!this.disposed) this.sourceSeconds = previousSeconds
      throw error
    }
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    if (this.playback === 'playing') this.syncFromEngine(target)
    else this.sourceSeconds = target
    this.emit()
  }

  private completeAtEnd(): void {
    const engine = this.engine
    if (this.playback !== 'playing' || !engine) return
    this.sourceSeconds = this.durationSeconds
    this.playback = 'paused'
    this.emit()
    void this.runOperation(async () => {
      if (
        this.disposed
        || this.status !== 'ready'
        || this.engine !== engine
        || this.playback !== 'paused'
        || this.sourceSeconds < this.durationSeconds - END_OF_RECORDING_EPSILON_SECONDS
      ) {
        return
      }
      await engine.stop(this.durationSeconds)
    })
  }

  private syncFromEngine(override?: number): void {
    if (!this.engine) return
    const engineTime = this.engine.getSourceTime()
    const position = override ?? (Number.isFinite(engineTime) ? engineTime : this.sourceSeconds)
    this.sourceSeconds = clamp(position, 0, this.durationSeconds)
  }

  private fail(error: unknown): void {
    const detail = error instanceof Error && error.message ? ` ${error.message}` : ''
    this.message = `Audio playback is unavailable in this browser.${detail}`
    this.status = 'unavailable'
    this.playback = 'stopped'
    try {
      this.engine?.dispose()
    } catch {
      // The engine is already unusable; disposal is best-effort.
    }
    this.engine = null
    this.emit()
  }

  private snapshot(): PracticeTransportSnapshot {
    return {
      status: this.status,
      playback: this.playback,
      sourceSeconds: this.sourceSeconds,
      durationSeconds: this.durationSeconds,
      message: this.message,
    }
  }

  private emit(): void {
    this.onSnapshot?.(this.snapshot())
  }
}

export function createPracticeTransport(
  audioUrl: string,
  projectId: string,
  options: {
    createEngine?: PracticeTransportEngineFactory
    durationSeconds?: number
    startSeconds?: number
    onSnapshot?: (snapshot: PracticeTransportSnapshot) => void
  } = {},
): PracticeTransport {
  const createEngine = options.createEngine ?? defaultPracticeTransportEngine
  return new PracticeTransport(audioUrl, projectId, {
    createEngine,
    durationSeconds: options.durationSeconds ?? 0,
    startSeconds: options.startSeconds,
    onSnapshot: options.onSnapshot,
  })
}

async function defaultPracticeTransportEngine(
  audioUrl: string,
  projectId: string,
): Promise<PracticeTransportEngine> {
  const { createSignalsmithEngine } = await import('./audio/signalsmith-engine')
  return createSignalsmithEngine({
    audioUrl,
    projectId,
    limiterWorkletUrl: new URL('/worklets/safety-limiter.js', window.location.origin).href,
  })
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}
