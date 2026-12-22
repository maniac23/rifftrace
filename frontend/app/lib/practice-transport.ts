export type PracticeTransportStatus = 'idle' | 'loading' | 'ready' | 'unavailable'
export type PracticeTransportPlayback = 'stopped' | 'playing' | 'paused'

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
  setRate?(rate: number): Promise<void>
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

export const PRACTICE_TRANSPORT_LEAD_SECONDS = 0.02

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
    return {
      status: this.status,
      playback: this.playback,
      sourceSeconds: this.sourceSeconds,
      durationSeconds: this.durationSeconds,
      message: this.message,
      waveformPeaks: this.waveformPeaks,
      canPlay: this.status === 'ready' && this.durationSeconds > 0,
      canStop: this.status === 'ready'
        && (this.playback !== 'stopped' || this.sourceSeconds !== this.startSeconds),
    }
  }

  async initialize(): Promise<void> {
    if (this.disposed || this.status === 'ready' || this.status === 'loading') return
    const generation = ++this.generation
    this.status = 'loading'
    this.message = null
    this.emit()
    try {
      const engine = await this.createEngine(this.audioUrl, this.projectId)
      if (this.disposed || generation !== this.generation) {
        engine.dispose()
        return
      }
      this.engine = engine
      this.waveformPeaks = engine.waveformPeaks ? [...engine.waveformPeaks] : []
      engine.setErrorHandler?.((error) => {
        if (generation === this.generation) this.fail(error)
      })
      this.status = 'ready'
      this.playback = 'stopped'
      this.sourceSeconds = this.startSeconds
      this.emit()
    } catch (error) {
      if (generation !== this.generation) return
      this.fail(error)
    }
  }

  async waitUntilReady(): Promise<void> {
    if (this.status === 'idle') await this.initialize()
  }

  async play(): Promise<void> {
    if (this.status === 'idle' || this.status === 'loading') {
      await this.waitUntilReady()
    }
    if (this.status !== 'ready' || !this.engine || this.durationSeconds <= 0) return
    if (this.playback === 'playing') return
    try {
      if (this.playback === 'paused') {
        await this.engine.resume()
      } else {
        const position = clamp(this.sourceSeconds, 0, this.durationSeconds)
        await this.engine.start(position)
      }
      if (this.disposed || !this.engine) return
      this.playback = 'playing'
      this.syncFromEngine()
    } catch (error) {
      this.fail(error)
    }
  }

  async pause(): Promise<void> {
    if (this.status !== 'ready' || !this.engine || this.playback !== 'playing') return
    try {
      const position = clamp(await this.engine.pause(), 0, this.durationSeconds)
      if (this.disposed) return
      this.sourceSeconds = position
      this.playback = 'paused'
      this.emit()
    } catch (error) {
      this.fail(error)
    }
  }

  async togglePlayback(): Promise<void> {
    if (this.playback === 'playing') await this.pause()
    else await this.play()
  }

  async stop(): Promise<void> {
    if (this.status !== 'ready' || !this.engine) return
    try {
      await this.engine.stop(this.startSeconds)
      if (this.disposed) return
      this.playback = 'stopped'
      this.sourceSeconds = this.startSeconds
      this.emit()
    } catch (error) {
      this.fail(error)
    }
  }

  async seek(seconds: number): Promise<void> {
    if (this.durationSeconds <= 0) return
    const target = clamp(seconds, 0, this.durationSeconds)
    if (this.status !== 'ready' || !this.engine) {
      this.sourceSeconds = target
      this.emit()
      return
    }
    const isCurrentlyPlaying = this.playback === 'playing'
    if (!isCurrentlyPlaying) {
      this.sourceSeconds = target
      this.emit()
    }
    try {
      await this.engine.seek(target)
      if (this.disposed) return
      if (this.playback !== 'playing') this.sourceSeconds = target
      else this.syncFromEngine(target)
      this.emit()
    } catch (error) {
      this.fail(error)
    }
  }

  /**
   * Advances the shared audible clock. Called once per animation frame while
   * playing; paused and stopped positions only change through explicit actions.
   */
  tick(): number {
    if (this.status !== 'ready' || !this.engine || this.playback !== 'playing') {
      return this.sourceSeconds
    }
    const next = clamp(this.engine.getSourceTime(), 0, this.durationSeconds)
    if (Number.isFinite(next)) this.sourceSeconds = next
    return this.sourceSeconds
  }

  async setRate(rate: number): Promise<void> {
    if (this.status !== 'ready' || !this.engine?.setRate) return
    try {
      await this.engine.setRate(rate)
    } catch (error) {
      this.fail(error)
    }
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

  private emit(): void {
    this.onSnapshot?.({
      status: this.status,
      playback: this.playback,
      sourceSeconds: this.sourceSeconds,
      durationSeconds: this.durationSeconds,
      message: this.message,
    })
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
