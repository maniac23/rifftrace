import {
  DEFAULT_PLAYBACK_SPEED,
  normalizePlaybackSpeed,
  type PlaybackSpeed,
} from './practice-speed'
import {
  LOOP_PLAYBACK_PHASE,
  createLoopPlaybackState,
  decideLoopPause,
  decideLoopPlay,
  isActiveLoopConfig,
  isInsideLoopSourceTime,
  observeLoopPosition,
  wrapSourceTime,
  type LoopPlaybackConfig,
  type LoopPlaybackPhase,
  type LoopPlaybackState,
} from './practice-loop'
import { formatAudioError } from './audio/audio-engine-helpers'
import {
  POCKET_EQ_DEFAULTS,
  copyPocketEqSettings,
  validatePocketEqSettings,
  type PocketEqSettings,
} from './audio/pocket-eq'

export type PracticeTransportStatus = 'idle' | 'loading' | 'ready' | 'unavailable'
export type PracticeTransportPlayback = 'stopped' | 'playing' | 'paused'
export type PracticeTransportEngineMode = 'default' | 'compatibility'

const END_OF_RECORDING_EPSILON_SECONDS = 0.0001

export interface EngineLoopRegion {
  startSeconds: number
  endSeconds: number
}

export interface PracticeTransportSnapshot {
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  message: string | null
  playbackSpeed: PlaybackSpeed
  engineMode: PracticeTransportEngineMode | null
  compatibilityNotice: string | null
  loopPhase: LoopPlaybackPhase | null
  loopWrapCount: number
}

export interface PracticeTransportEngine {
  readonly mode: PracticeTransportEngineMode
  readonly compatibilityNotice?: string
  readonly waveformPeaks?: readonly number[]
  start(positionSeconds: number): Promise<void>
  resume(): Promise<void>
  pause(): Promise<number>
  stop(positionSeconds: number): Promise<void>
  seek(positionSeconds: number): Promise<void>
  setPlaybackSpeed(rate: number): Promise<void>
  setPocketEq(settings: PocketEqSettings): Promise<void>
  setLoopRegion?(region: EngineLoopRegion | null): Promise<void>
  getSourceTime(): number
  setErrorHandler?(handler: (error: unknown) => void): void
  createFallbackEngine?: () => Promise<PracticeTransportEngine>
  dispose(): void
}

export type PracticeTransportEngineFactory = (
  audioUrl: string,
  projectId: string,
) => Promise<PracticeTransportEngine>

export interface PracticeTransportOptions {
  createEngine: PracticeTransportEngineFactory
  createCompatibilityEngine?: PracticeTransportEngineFactory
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
  playbackSpeed: PlaybackSpeed
  engineMode: PracticeTransportEngineMode | null
  compatibilityNotice: string | null
  loopPhase: LoopPlaybackPhase | null
  loopWrapCount: number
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
  engineInputLatencySeconds: number
  engineOutputLatencySeconds: number
  contextOutputLatencySeconds: number
  elapsedSinceEngineUpdateSeconds: number
  rate?: number
}): number {
  const rate = input.rate ?? 1
  const elapsed = Math.max(0, input.elapsedSinceEngineUpdateSeconds)
  const inputLatency = Math.max(0, input.engineInputLatencySeconds)
  const outputLatency = Math.max(0, input.engineOutputLatencySeconds)
    + Math.max(0, input.contextOutputLatencySeconds)
  return input.engineInputTime
    + elapsed * rate
    - inputLatency
    - outputLatency * rate
}

export class PracticeTransport {
  private readonly createEngine: PracticeTransportEngineFactory
  private readonly createCompatibilityEngine: PracticeTransportEngineFactory
  private readonly durationSeconds: number
  private readonly startSeconds: number
  private readonly onSnapshot?: (snapshot: PracticeTransportSnapshot) => void
  private engine: PracticeTransportEngine | null = null
  private status: PracticeTransportStatus = 'idle'
  private playback: PracticeTransportPlayback = 'stopped'
  private playbackSpeed: PlaybackSpeed = DEFAULT_PLAYBACK_SPEED
  private pocketEqSettings: PocketEqSettings = copyPocketEqSettings(POCKET_EQ_DEFAULTS)
  private engineMode: PracticeTransportEngineMode | null = null
  private compatibilityNotice: string | null = null
  private sourceSeconds: number
  private message: string | null = null
  private waveformPeaks: readonly number[] = []
  private loopConfig: LoopPlaybackConfig | null = null
  private loopState: LoopPlaybackState = createLoopPlaybackState()
  private appliedLoopRegion: EngineLoopRegion | null = null
  private loopRegionEngine: PracticeTransportEngine | null = null
  private isLoopWrapSeekPending = false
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
    this.createCompatibilityEngine = options.createCompatibilityEngine
      ?? defaultCompatibilityPracticeTransportEngine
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

  setPlaybackSpeed(speed: number): Promise<void> {
    let nextSpeed: PlaybackSpeed
    try {
      nextSpeed = normalizePlaybackSpeed(speed)
    } catch (error) {
      return Promise.reject(error)
    }
    if (nextSpeed === this.playbackSpeed) return Promise.resolve()
    this.playbackSpeed = nextSpeed
    if (this.status === 'ready' && this.engine) {
      this.syncFromEngine()
    }
    this.emit()
    if (this.disposed || this.status !== 'ready' || !this.engine) return Promise.resolve()
    return this.runOperation(() => this.setPlaybackSpeedOperation(nextSpeed))
  }

  setPocketEq(settings: PocketEqSettings): Promise<void> {
    let nextSettings: PocketEqSettings
    try {
      nextSettings = validatePocketEqSettings(settings)
    } catch (error) {
      return Promise.reject(error)
    }
    if (samePocketEqSettings(this.pocketEqSettings, nextSettings)) return Promise.resolve()
    this.pocketEqSettings = nextSettings
    if (this.disposed || this.status !== 'ready' || !this.engine) return Promise.resolve()
    return this.runOperation(() => this.setPocketEqOperation())
  }

  setLoopPlayback(config: LoopPlaybackConfig | null): Promise<void> {
    const normalized = isActiveLoopConfig(config) ? { ...config } : null
    this.loopConfig = normalized
    if (!normalized) {
      this.loopState = createLoopPlaybackState()
    } else if (
      this.loopState.isEntryActive
      && (this.playback === 'playing' || this.playback === 'paused')
    ) {
      // Live bound and Pre-roll edits while playing or paused keep the current entry so
      // Pre-roll never restarts mid-entry or after a pause.
      this.loopState = observeLoopPosition(
        this.loopState,
        this.sourceSeconds,
        this.sourceSeconds,
        { startSeconds: normalized.startSeconds, endSeconds: normalized.endSeconds },
      )
    } else if (this.playback === 'playing') {
      // Enabling loop mid-playback enters immediately only when already inside [A, B);
      // outside it, the loop is armed for the next Play instead of jumping the playhead.
      if (
        isInsideLoopSourceTime(
          this.sourceSeconds,
          normalized.startSeconds,
          normalized.endSeconds,
        )
      ) {
        this.loopState = {
          isEntryActive: true,
          phase: LOOP_PLAYBACK_PHASE.LOOP,
          loopWrapCount: 0,
        }
      } else {
        this.loopState = createLoopPlaybackState()
      }
    } else {
      this.loopState = createLoopPlaybackState()
    }
    this.emit()
    if (this.disposed) return Promise.resolve()
    return this.runOperation(async () => {
      await this.syncEngineLoopRegion()
    })
  }

  /**
   * Advances the shared audible clock. Called once per animation frame while
   * playing; paused and stopped positions only change through explicit actions.
   */
  tick(): number {
    if (this.status !== 'ready' || !this.engine || this.playback !== 'playing') {
      return this.sourceSeconds
    }
    const engine = this.engine
    const next = engine.getSourceTime()
    if (!Number.isFinite(next)) return this.sourceSeconds

    const previousPhase = this.loopState.phase
    const previousWrapCount = this.loopState.loopWrapCount
    if (this.loopConfig && this.loopState.isEntryActive) {
      const bounds = {
        startSeconds: this.loopConfig.startSeconds,
        endSeconds: this.loopConfig.endSeconds,
      }
      const isNativeLoopUsed = this.appliedLoopRegion !== null
      if (!isNativeLoopUsed && next >= bounds.endSeconds - END_OF_RECORDING_EPSILON_SECONDS) {
        const wrapped = wrapSourceTime(next, bounds.startSeconds, bounds.endSeconds)
        this.sourceSeconds = clamp(wrapped, 0, this.durationSeconds)
        this.loopState = {
          ...this.loopState,
          phase: LOOP_PLAYBACK_PHASE.LOOP,
          loopWrapCount: this.loopState.loopWrapCount + 1,
        }
        this.scheduleFallbackLoopSeek(this.sourceSeconds)
      } else {
        const previousSeconds = this.sourceSeconds
        const audible = isNativeLoopUsed
          ? wrapSourceTime(next, bounds.startSeconds, bounds.endSeconds)
          : next
        this.sourceSeconds = clamp(audible, 0, this.durationSeconds)
        this.loopState = observeLoopPosition(
          this.loopState,
          this.sourceSeconds,
          previousSeconds,
          bounds,
        )
      }
      if (
        this.loopState.phase !== previousPhase
        || this.loopState.loopWrapCount !== previousWrapCount
      ) {
        this.emit()
      }
      return this.sourceSeconds
    }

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
      const isActivated = await this.activateEngine(engine, generation)
      if (!isActivated) return
      this.status = 'ready'
      this.playback = 'stopped'
      this.emit()
    } catch (error) {
      if (this.disposed || generation !== this.generation) return
      await this.failOverToEngine(
        generation,
        error,
        this.sourceSeconds,
        false,
        () => this.createCompatibilityEngine(this.audioUrl, this.projectId),
      )
    } finally {
      if (generation === this.generation) this.initialization = null
    }
  }

  private async activateEngine(
    engine: PracticeTransportEngine,
    generation: number,
  ): Promise<boolean> {
    if (this.disposed || generation !== this.generation) {
      safeDispose(engine)
      return false
    }
    try {
      if (this.playbackSpeed !== DEFAULT_PLAYBACK_SPEED) {
        await engine.setPlaybackSpeed(this.playbackSpeed)
      }
      await engine.setPocketEq(copyPocketEqSettings(this.pocketEqSettings))
      if (this.disposed || generation !== this.generation) {
        safeDispose(engine)
        return false
      }
    } catch (error) {
      safeDispose(engine)
      throw error
    }
    this.engine = engine
    if (engine.waveformPeaks) this.waveformPeaks = [...engine.waveformPeaks]
    this.engineMode = engine.mode === 'compatibility' ? 'compatibility' : 'default'
    this.compatibilityNotice = this.engineMode === 'compatibility'
      ? engine.compatibilityNotice ?? 'Compatibility mode: using a fallback audio engine.'
      : null
    engine.setErrorHandler?.((error) => {
      if (
        !this.disposed
        && generation === this.generation
        && this.engine === engine
      ) {
        void this.recoverFromEngineFailure(error, engine, generation)
      }
    })
    this.status = 'ready'
    this.message = null
    return true
  }

  private async failOverToEngine(
    generation: number,
    primaryError: unknown,
    position: number,
    shouldResume: boolean,
    createNextEngine: () => Promise<PracticeTransportEngine>,
  ): Promise<void> {
    if (this.disposed || generation !== this.generation) return
    try {
      const compatibilityEngine = await createNextEngine()
      const isActivated = await this.activateEngine(compatibilityEngine, generation)
      if (!isActivated) return
      const activeEngine = this.engine
      if (!activeEngine || this.disposed || generation !== this.generation) return
      const safePosition = clamp(position, 0, this.durationSeconds)
      this.sourceSeconds = safePosition
      if (
        shouldResume
        && this.durationSeconds > 0
        && safePosition < this.durationSeconds - END_OF_RECORDING_EPSILON_SECONDS
      ) {
        await activeEngine.start(safePosition)
        if (
          this.disposed
          || generation !== this.generation
          || this.engine !== activeEngine
          || this.status !== 'ready'
        ) {
          return
        }
        this.playback = 'playing'
        this.syncFromEngine()
      } else {
        this.playback = 'stopped'
      }
      this.emit()
    } catch (compatibilityError) {
      if (this.disposed || generation !== this.generation) return
      if (this.engine) this.detachEngine(this.engine)
      this.fail(primaryError, compatibilityError)
    }
  }

  private recoverFromEngineFailure(
    error: unknown,
    failedEngine: PracticeTransportEngine,
    generation: number,
  ): Promise<void> {
    if (
      this.disposed
      || generation !== this.generation
      || this.engine !== failedEngine
    ) {
      return Promise.resolve()
    }
    const isPlayingBefore = this.playback === 'playing'
    const position = isPlayingBefore
      ? this.currentEnginePosition(failedEngine)
      : this.sourceSeconds
    const shouldResume = isPlayingBefore
      && position < this.durationSeconds - END_OF_RECORDING_EPSILON_SECONDS
    this.detachEngine(failedEngine)
    const createNextEngine = failedEngine.mode === 'compatibility'
      ? failedEngine.createFallbackEngine
      : () => this.createCompatibilityEngine(this.audioUrl, this.projectId)
    if (!createNextEngine) {
      this.sourceSeconds = clamp(position, 0, this.durationSeconds)
      this.fail(error, null)
      return Promise.resolve()
    }
    this.status = 'loading'
    this.playback = 'stopped'
    this.message = null
    this.sourceSeconds = clamp(position, 0, this.durationSeconds)
    this.emit()
    const failover = this.failOverToEngine(
      generation,
      error,
      position,
      shouldResume,
      createNextEngine,
    )
    this.initialization = failover
    void failover.finally(() => {
      if (this.initialization === failover) this.initialization = null
    })
    return failover
  }

  private runOperation(operation: () => Promise<void>): Promise<void> {
    const result = this.operationQueue.then(async () => {
      if (this.disposed) return
      try {
        await operation()
      } catch (error) {
        if (this.disposed) return
        if (this.status === 'loading' || this.status === 'unavailable') return
        const engine = this.engine
        if (engine) {
          await this.recoverFromEngineFailure(error, engine, this.generation)
        } else {
          this.fail(error, null)
        }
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

    const decision = decideLoopPlay({
      config: this.loopConfig,
      playback: this.playback,
      positionSeconds: this.sourceSeconds,
      transportStartSeconds: this.startSeconds,
      durationSeconds: this.durationSeconds,
      state: this.loopState,
    })

    this.loopState = decision.nextState
    this.playback = 'playing'
    await this.syncEngineLoopRegion()
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return

    if (decision.action === 'resume') {
      await engine.resume()
    } else {
      await engine.start(decision.startSeconds)
      if (this.engine === engine) this.sourceSeconds = decision.startSeconds
    }
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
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
    this.loopState = decideLoopPause(
      this.loopState,
      position,
      this.loopConfig
        ? { startSeconds: this.loopConfig.startSeconds, endSeconds: this.loopConfig.endSeconds }
        : null,
    )
    this.emit()
  }

  private async stopOperation(): Promise<void> {
    const engine = this.engine
    if (this.status !== 'ready' || !engine) return
    await engine.stop(this.startSeconds)
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    this.playback = 'stopped'
    this.sourceSeconds = this.startSeconds
    this.loopState = createLoopPlaybackState()
    await this.syncEngineLoopRegion()
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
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
    const isSeekInsideLoop = Boolean(
      this.loopConfig
      && this.playback !== 'stopped'
      && isInsideLoopSourceTime(
        target,
        this.loopConfig.startSeconds,
        this.loopConfig.endSeconds,
      ),
    )
    if (this.loopConfig && isSeekInsideLoop) {
      this.loopState = {
        isEntryActive: true,
        phase: this.loopState.phase === LOOP_PLAYBACK_PHASE.LOOP
          || target >= this.loopConfig.startSeconds
          ? LOOP_PLAYBACK_PHASE.LOOP
          : LOOP_PLAYBACK_PHASE.PRE_ROLL,
        loopWrapCount: this.loopState.isEntryActive ? this.loopState.loopWrapCount : 0,
      }
    } else {
      // Seeking outside the loop (or without a loop) plays freely from the target;
      // the Loop Region setting itself stays intact for the next Play.
      this.loopState = createLoopPlaybackState()
    }

    try {
      // Apply or clear native loop bounds before seeking so worklet loop fields never fold a seek.
      await this.syncEngineLoopRegion()
      if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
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

  private async setPlaybackSpeedOperation(rate: number): Promise<void> {
    const engine = this.engine
    if (this.status !== 'ready' || !engine) return
    await engine.setPlaybackSpeed(rate)
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
    this.syncFromEngine()
    this.emit()
  }

  private async setPocketEqOperation(): Promise<void> {
    const engine = this.engine
    if (this.status !== 'ready' || !engine) return
    await engine.setPocketEq(copyPocketEqSettings(this.pocketEqSettings))
    if (this.disposed || this.status !== 'ready' || this.engine !== engine) return
  }

  private async syncEngineLoopRegion(): Promise<void> {
    const engine = this.engine
    if (!engine || this.status !== 'ready' || !engine.setLoopRegion) {
      this.appliedLoopRegion = null
      this.loopRegionEngine = null
      return
    }
    const shouldApply = Boolean(
      this.loopConfig
      && this.loopState.isEntryActive
      && this.playback !== 'stopped',
    )
    const desired = shouldApply && this.loopConfig
      ? { startSeconds: this.loopConfig.startSeconds, endSeconds: this.loopConfig.endSeconds }
      : null
    const isAlreadyApplied =
      this.loopRegionEngine === engine
      && ((desired === null && this.appliedLoopRegion === null)
        || (desired !== null
          && this.appliedLoopRegion !== null
          && desired.startSeconds === this.appliedLoopRegion.startSeconds
          && desired.endSeconds === this.appliedLoopRegion.endSeconds))
    if (isAlreadyApplied) return

    await engine.setLoopRegion(desired)
    if (this.disposed || this.engine !== engine) return
    this.appliedLoopRegion = desired
    this.loopRegionEngine = engine
  }

  private scheduleFallbackLoopSeek(targetSeconds: number): void {
    if (this.isLoopWrapSeekPending) return
    this.isLoopWrapSeekPending = true
    const engine = this.engine
    void this.runOperation(async () => {
      try {
        if (
          !engine
          || this.disposed
          || this.engine !== engine
          || this.playback !== 'playing'
          || !this.loopConfig
          || !this.loopState.isEntryActive
        ) {
          return
        }
        await engine.seek(targetSeconds)
      } finally {
        this.isLoopWrapSeekPending = false
      }
    })
  }

  private completeAtEnd(): void {
    const engine = this.engine
    if (this.playback !== 'playing' || !engine) return
    this.sourceSeconds = this.durationSeconds
    this.playback = 'paused'
    this.loopState = createLoopPlaybackState()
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

  private currentEnginePosition(engine: PracticeTransportEngine): number {
    try {
      const next = engine.getSourceTime()
      if (Number.isFinite(next)) return clamp(next, 0, this.durationSeconds)
    } catch {
      // Fall back to the last transport sample when the engine is unusable.
    }
    return this.sourceSeconds
  }

  private detachEngine(engine: PracticeTransportEngine): void {
    if (this.engine === engine) this.engine = null
    this.engineMode = null
    this.compatibilityNotice = null
    safeDispose(engine)
  }

  private fail(primaryError: unknown, compatibilityError: unknown): void {
    const details = [primaryError, compatibilityError]
      .map((error) => formatAudioError(error, ''))
      .filter((detail) => detail.length > 0)
    this.message = details.length > 0
      ? `Audio playback is unavailable in this browser. ${details.join(' ')}`
      : 'Audio playback is unavailable in this browser.'
    this.status = 'unavailable'
    this.playback = 'stopped'
    this.engineMode = null
    this.compatibilityNotice = null
    if (this.engine) this.detachEngine(this.engine)
    this.emit()
  }

  private snapshot(): PracticeTransportSnapshot {
    return {
      status: this.status,
      playback: this.playback,
      sourceSeconds: this.sourceSeconds,
      durationSeconds: this.durationSeconds,
      message: this.message,
      playbackSpeed: this.playbackSpeed,
      engineMode: this.engineMode,
      compatibilityNotice: this.compatibilityNotice,
      loopPhase: this.loopState.isEntryActive ? this.loopState.phase : null,
      loopWrapCount: this.loopState.loopWrapCount,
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
    createCompatibilityEngine?: PracticeTransportEngineFactory
    durationSeconds?: number
    startSeconds?: number
    onSnapshot?: (snapshot: PracticeTransportSnapshot) => void
  } = {},
): PracticeTransport {
  const createEngine = options.createEngine ?? defaultPracticeTransportEngine
  return new PracticeTransport(audioUrl, projectId, {
    createEngine,
    createCompatibilityEngine: options.createCompatibilityEngine,
    durationSeconds: options.durationSeconds ?? 0,
    startSeconds: options.startSeconds,
    onSnapshot: options.onSnapshot,
  })
}

async function defaultPracticeTransportEngine(
  audioUrl: string,
  projectId: string,
): Promise<PracticeTransportEngine> {
  const limiterWorkletUrl = resolveLimiterWorkletUrl()
  const { createSignalsmithEngine } = await import('./audio/signalsmith-engine')
  return createSignalsmithEngine({
    audioUrl,
    projectId,
    limiterWorkletUrl,
  })
}

async function defaultCompatibilityPracticeTransportEngine(
  audioUrl: string,
  projectId: string,
): Promise<PracticeTransportEngine> {
  const limiterWorkletUrl = resolveLimiterWorkletUrl()
  const { createCompatibilityEngine } = await import('./audio/compatibility-engine')
  return createCompatibilityEngine({
    audioUrl,
    projectId,
    limiterWorkletUrl,
  })
}

function resolveLimiterWorkletUrl(): string {
  if (typeof window === 'undefined') {
    throw new Error('Web Audio is not supported in this browser.')
  }
  return new URL('/worklets/safety-limiter.js', window.location.origin).href
}

function safeDispose(engine: PracticeTransportEngine): void {
  try {
    engine.dispose()
  } catch {
    // The engine is already unusable; disposal is best-effort.
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function samePocketEqSettings(first: PocketEqSettings, second: PocketEqSettings): boolean {
  return first.lowCutHz === second.lowCutHz
    && first.midGainDb === second.midGainDb
    && first.highCutHz === second.highCutHz
    && first.isBypassed === second.isBypassed
}
