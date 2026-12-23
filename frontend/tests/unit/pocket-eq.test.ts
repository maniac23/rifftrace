import { describe, expect, it, vi } from 'vitest'
import {
  POCKET_EQ_DEFAULTS,
  POCKET_EQ_FILTER_Q,
  POCKET_EQ_MID_FOCUS_FREQUENCY_HZ,
  POCKET_EQ_RANGES,
  createPocketEqChain,
  formatPocketEqHighCut,
  formatPocketEqLowCut,
  formatPocketEqMidGain,
  validatePocketEqHighCut,
  validatePocketEqLowCut,
  validatePocketEqMidGain,
  validatePocketEqSettings,
  type PocketEqSettings,
} from '~/lib/audio/pocket-eq'

class FakeParam {
  value = 0
}

class FakeNode {
  connections: unknown[] = []

  connect(target: unknown): unknown {
    this.connections.push(target)
    return target
  }

  disconnect = vi.fn(() => {
    this.connections = []
  })
}

class FakeBiquadNode extends FakeNode {
  type = 'allpass'
  frequency = new FakeParam()
  Q = new FakeParam()
  gain = new FakeParam()
}

function makeChain(initial?: PocketEqSettings) {
  const biquadNodes: FakeBiquadNode[] = []
  const context = {
    createBiquadFilter: vi.fn(() => {
      const node = new FakeBiquadNode()
      biquadNodes.push(node)
      return node
    }),
  } as unknown as Pick<BaseAudioContext, 'createBiquadFilter'>
  const input = new FakeNode()
  const output = new FakeNode()
  const chain = createPocketEqChain(context, initial)
  chain.setOutput(output as unknown as AudioNode)
  chain.setInput(input as unknown as AudioNode)
  const lowCut = biquadNodes[0]!
  const midFocus = biquadNodes[1]!
  const highCut = biquadNodes[2]!
  return { chain, input, output, lowCut, midFocus, highCut, biquadNodes }
}

describe('Pocket EQ contract', () => {
  it('defines defaults, parameter ranges, steps, and fixed filter semantics', () => {
    expect(POCKET_EQ_DEFAULTS).toEqual({
      lowCutHz: 90,
      midGainDb: 2.5,
      highCutHz: 6500,
      isBypassed: false,
    })
    expect(POCKET_EQ_RANGES).toEqual({
      lowCutHz: { min: 0, max: 200, step: 5 },
      midGainDb: { min: -6, max: 6, step: 0.5 },
      highCutHz: { min: 2500, max: 12000, step: 250 },
    })
    expect(POCKET_EQ_FILTER_Q).toEqual({
      LOW_CUT: 0.707,
      MID_FOCUS: 1,
      HIGH_CUT: 0.707,
    })
    expect(POCKET_EQ_MID_FOCUS_FREQUENCY_HZ).toBe(1000)
  })

  it('validates ranges and step alignment for every band and bypass', () => {
    expect(validatePocketEqLowCut(0)).toBe(0)
    expect(validatePocketEqLowCut(90)).toBe(90)
    expect(validatePocketEqLowCut(200)).toBe(200)
    expect(() => validatePocketEqLowCut(-5)).toThrow(/between 0 and 200/)
    expect(() => validatePocketEqLowCut(205)).toThrow(/between 0 and 200/)
    expect(() => validatePocketEqLowCut(92)).toThrow(/steps of 5/)
    expect(() => validatePocketEqLowCut(Number.NaN)).toThrow(/finite/)

    expect(validatePocketEqMidGain(-6)).toBe(-6)
    expect(validatePocketEqMidGain(2.5)).toBe(2.5)
    expect(validatePocketEqMidGain(6)).toBe(6)
    expect(() => validatePocketEqMidGain(-6.5)).toThrow(/between -6 and 6/)
    expect(() => validatePocketEqMidGain(6.5)).toThrow(/between -6 and 6/)
    expect(() => validatePocketEqMidGain(1.25)).toThrow(/steps of 0.5/)

    expect(validatePocketEqHighCut(2500)).toBe(2500)
    expect(validatePocketEqHighCut(6500)).toBe(6500)
    expect(validatePocketEqHighCut(12000)).toBe(12000)
    expect(() => validatePocketEqHighCut(2250)).toThrow(/between 2500 and 12000/)
    expect(() => validatePocketEqHighCut(12500)).toThrow(/between 2500 and 12000/)
    expect(() => validatePocketEqHighCut(6501)).toThrow(/steps of 250/)

    expect(validatePocketEqSettings({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    })).toEqual({
      lowCutHz: 0,
      midGainDb: -6,
      highCutHz: 12000,
      isBypassed: true,
    })
    expect(() => validatePocketEqSettings({
      lowCutHz: 90,
      midGainDb: 2.5,
      highCutHz: 6500,
      isBypassed: 'yes' as unknown as boolean,
    })).toThrow(/bypass must be a boolean/)
  })

  it('formats values with units for visible and non-visual readouts', () => {
    expect(formatPocketEqLowCut(0)).toBe('0 Hz')
    expect(formatPocketEqLowCut(90)).toBe('90 Hz')
    expect(formatPocketEqLowCut(200)).toBe('200 Hz')
    expect(formatPocketEqMidGain(-6)).toBe('-6.0 dB')
    expect(formatPocketEqMidGain(0)).toBe('0.0 dB')
    expect(formatPocketEqMidGain(2.5)).toBe('+2.5 dB')
    expect(formatPocketEqHighCut(2500)).toBe('2.5 kHz')
    expect(formatPocketEqHighCut(2750)).toBe('2.75 kHz')
    expect(formatPocketEqHighCut(6500)).toBe('6.5 kHz')
    expect(formatPocketEqHighCut(12000)).toBe('12 kHz')
  })

  it('builds a three-node low-cut → mid-focus → high-cut BiquadFilter chain with default curve active', () => {
    const { chain, input, output, lowCut, midFocus, highCut, biquadNodes } = makeChain()

    expect(biquadNodes).toHaveLength(3)
    expect(lowCut.type).toBe('highpass')
    expect(lowCut.frequency.value).toBe(90)
    expect(lowCut.Q.value).toBe(0.707)
    expect(lowCut.gain.value).toBe(0)
    expect(midFocus.type).toBe('peaking')
    expect(midFocus.frequency.value).toBe(1000)
    expect(midFocus.Q.value).toBe(1)
    expect(midFocus.gain.value).toBe(2.5)
    expect(highCut.type).toBe('lowpass')
    expect(highCut.frequency.value).toBe(6500)
    expect(highCut.Q.value).toBe(0.707)
    expect(highCut.gain.value).toBe(0)
    expect(chain.settings).toEqual(POCKET_EQ_DEFAULTS)

    expect(input.connections).toEqual([lowCut])
    expect(lowCut.connections).toEqual([midFocus])
    expect(midFocus.connections).toEqual([highCut])
    expect(highCut.connections).toEqual([output])
  })

  it('removes the low-cut stage at 0 Hz while keeping mid focus and high-cut connected', () => {
    const { chain, input, output, lowCut, midFocus, highCut } = makeChain()

    chain.apply({
      lowCutHz: 0,
      midGainDb: -3,
      highCutHz: 2500,
      isBypassed: false,
    })

    expect(lowCut.frequency.value).toBe(0)
    expect(midFocus.gain.value).toBe(-3)
    expect(highCut.frequency.value).toBe(2500)
    expect(input.connections).toEqual([midFocus])
    expect(lowCut.connections).toEqual([])
    expect(midFocus.connections).toEqual([highCut])
    expect(highCut.connections).toEqual([output])

    chain.apply({
      lowCutHz: 200,
      midGainDb: 6,
      highCutHz: 12000,
      isBypassed: false,
    })
    expect(input.connections).toEqual([lowCut])
    expect(lowCut.connections).toEqual([midFocus])
    expect(midFocus.connections).toEqual([highCut])
    expect(highCut.connections).toEqual([output])
  })

  it('bypasses the whole effect without losing current control values and reconnects on unbypass', () => {
    const { chain, input, output, lowCut, midFocus, highCut } = makeChain()
    const custom: PocketEqSettings = {
      lowCutHz: 125,
      midGainDb: -4.5,
      highCutHz: 4000,
      isBypassed: true,
    }

    chain.apply(custom)

    expect(chain.settings).toEqual(custom)
    expect(lowCut.frequency.value).toBe(125)
    expect(midFocus.gain.value).toBe(-4.5)
    expect(highCut.frequency.value).toBe(4000)
    expect(input.connections).toEqual([output])
    expect(lowCut.connections).toEqual([])
    expect(midFocus.connections).toEqual([])
    expect(highCut.connections).toEqual([])

    chain.apply({ ...custom, isBypassed: false })
    expect(input.connections).toEqual([lowCut])
    expect(lowCut.connections).toEqual([midFocus])
    expect(midFocus.connections).toEqual([highCut])
    expect(highCut.connections).toEqual([output])
    expect(chain.settings).toEqual({ ...custom, isBypassed: false })
  })

  it('rejects invalid settings without mutating the current curve', () => {
    const { chain, input } = makeChain()
    expect(() => chain.apply({
      lowCutHz: 93,
      midGainDb: 2.5,
      highCutHz: 6500,
      isBypassed: false,
    })).toThrow(/steps of 5/)
    expect(chain.settings).toEqual(POCKET_EQ_DEFAULTS)
    expect(input.connections).toHaveLength(1)
  })

  it('disconnects all stages and input when disposed', () => {
    const { chain, input, lowCut, midFocus, highCut } = makeChain()
    chain.disconnect()
    expect(input.connections).toEqual([])
    expect(lowCut.connections).toEqual([])
    expect(midFocus.connections).toEqual([])
    expect(highCut.connections).toEqual([])
  })
})
