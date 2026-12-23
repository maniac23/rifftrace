export interface PocketEqSettings {
  lowCutHz: number
  midGainDb: number
  highCutHz: number
  isBypassed: boolean
}

export const POCKET_EQ_RANGES = {
  lowCutHz: { min: 0, max: 200, step: 5 },
  midGainDb: { min: -6, max: 6, step: 0.5 },
  highCutHz: { min: 2500, max: 12000, step: 250 },
} as const

export const POCKET_EQ_DEFAULTS: Readonly<PocketEqSettings> = Object.freeze({
  lowCutHz: 90,
  midGainDb: 2.5,
  highCutHz: 6500,
  isBypassed: false,
})

export const POCKET_EQ_FILTER_Q = {
  LOW_CUT: 0.707,
  MID_FOCUS: 1,
  HIGH_CUT: 0.707,
} as const

export const POCKET_EQ_MID_FOCUS_FREQUENCY_HZ = 1000
const STEP_TOLERANCE = 1e-9
const HERTZ_PER_KILOHERTZ = 1000

function validateRangeValue(name: string, value: number, range: {
  min: number
  max: number
  step: number
}): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number.`)
  }
  if (value < range.min || value > range.max) {
    throw new RangeError(`${name} must be between ${range.min} and ${range.max}.`)
  }
  const steps = (value - range.min) / range.step
  if (Math.abs(steps - Math.round(steps)) > STEP_TOLERANCE) {
    throw new RangeError(`${name} must be in steps of ${range.step}.`)
  }
  return value
}

export function validatePocketEqLowCut(value: number): number {
  return validateRangeValue('Low-cut', value, POCKET_EQ_RANGES.lowCutHz)
}

export function validatePocketEqMidGain(value: number): number {
  return validateRangeValue('Mid focus', value, POCKET_EQ_RANGES.midGainDb)
}

export function validatePocketEqHighCut(value: number): number {
  return validateRangeValue('High-cut', value, POCKET_EQ_RANGES.highCutHz)
}

export function validatePocketEqSettings(settings: PocketEqSettings): PocketEqSettings {
  if (!settings || typeof settings !== 'object') {
    throw new RangeError('Pocket EQ settings are required.')
  }
  if (typeof settings.isBypassed !== 'boolean') {
    throw new RangeError('Pocket EQ bypass must be a boolean.')
  }
  return {
    lowCutHz: validatePocketEqLowCut(settings.lowCutHz),
    midGainDb: validatePocketEqMidGain(settings.midGainDb),
    highCutHz: validatePocketEqHighCut(settings.highCutHz),
    isBypassed: settings.isBypassed,
  }
}

export function copyPocketEqSettings(settings: PocketEqSettings): PocketEqSettings {
  return { ...settings }
}

export function formatPocketEqLowCut(value: number): string {
  return `${Math.round(value)} Hz`
}

export function formatPocketEqMidGain(value: number): string {
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)} dB`
}

export function formatPocketEqHighCut(value: number): string {
  const kilohertz = Number((value / HERTZ_PER_KILOHERTZ).toFixed(3))
  return `${kilohertz} kHz`
}

export interface PocketEqChain {
  readonly lowCut: BiquadFilterNode
  readonly midFocus: BiquadFilterNode
  readonly highCut: BiquadFilterNode
  readonly settings: PocketEqSettings
  setInput(source: AudioNode | null): void
  setOutput(destination: AudioNode | null): void
  apply(settings: PocketEqSettings): void
  disconnect(): void
}

/**
 * Builds the session-only Pocket EQ as a three-node BiquadFilter chain:
 * low-cut high-pass → mid-focus peaking → high-cut low-pass. At 0 Hz the
 * low-cut stage is routed around, and bypass routes input straight to output
 * without losing the current control values.
 */
export function createPocketEqChain(
  context: Pick<BaseAudioContext, 'createBiquadFilter'>,
  initialSettings: PocketEqSettings = copyPocketEqSettings(POCKET_EQ_DEFAULTS),
): PocketEqChain {
  const lowCut = context.createBiquadFilter()
  const midFocus = context.createBiquadFilter()
  const highCut = context.createBiquadFilter()
  lowCut.type = 'highpass'
  midFocus.type = 'peaking'
  highCut.type = 'lowpass'
  midFocus.frequency.value = POCKET_EQ_MID_FOCUS_FREQUENCY_HZ

  let settings = validatePocketEqSettings(initialSettings)
  let input: AudioNode | null = null
  let output: AudioNode | null = null

  const disconnectStages = (): void => {
    for (const node of [lowCut, midFocus, highCut]) {
      node.disconnect()
    }
  }

  const route = (): void => {
    input?.disconnect()
    disconnectStages()
    if (!output) return
    if (settings.isBypassed) {
      input?.connect(output)
      return
    }
    if (settings.lowCutHz > 0) {
      input?.connect(lowCut)
      lowCut.connect(midFocus)
    } else {
      input?.connect(midFocus)
    }
    midFocus.connect(highCut)
    highCut.connect(output)
  }

  const applySettings = (next: PocketEqSettings): void => {
    const validated = validatePocketEqSettings(next)
    settings = validated
    lowCut.frequency.value = validated.lowCutHz
    lowCut.Q.value = POCKET_EQ_FILTER_Q.LOW_CUT
    lowCut.gain.value = 0
    midFocus.frequency.value = POCKET_EQ_MID_FOCUS_FREQUENCY_HZ
    midFocus.Q.value = POCKET_EQ_FILTER_Q.MID_FOCUS
    midFocus.gain.value = validated.midGainDb
    highCut.frequency.value = validated.highCutHz
    highCut.Q.value = POCKET_EQ_FILTER_Q.HIGH_CUT
    highCut.gain.value = 0
    route()
  }

  applySettings(settings)

  return {
    lowCut,
    midFocus,
    highCut,
    get settings(): PocketEqSettings {
      return copyPocketEqSettings(settings)
    },
    setInput(source: AudioNode | null): void {
      if (input === source) return
      input?.disconnect()
      input = source
      route()
    },
    setOutput(destination: AudioNode | null): void {
      if (output === destination) return
      output = destination
      route()
    },
    apply(next: PocketEqSettings): void {
      applySettings(next)
    },
    disconnect(): void {
      input?.disconnect()
      disconnectStages()
      input = null
      output = null
    },
  }
}
