import { describe, expect, it } from 'vitest'
import {
  beatsToSeconds,
  clampTimeMs,
  computeBarBeat,
  DRIFT_CORRECTION_MS,
  flagMarkerPercent,
  formatTransportClock,
  shouldCorrectDrift,
} from '../../app/lib/transport'

describe('transport helpers', () => {
  it('formats the transport clock in minute:tenths with fixed width seconds', () => {
    expect(formatTransportClock(0)).toBe('0:00.0')
    expect(formatTransportClock(16900)).toBe('0:16.9')
    expect(formatTransportClock(60000)).toBe('1:00.0')
    expect(formatTransportClock(-100)).toBe('0:00.0')
    expect(formatTransportClock(Number.NaN)).toBe('0:00.0')
  })

  it('corrects drift only once it exceeds the ~80ms threshold', () => {
    expect(DRIFT_CORRECTION_MS).toBe(80)
    expect(shouldCorrectDrift(1000, 1080)).toBe(false)
    expect(shouldCorrectDrift(1000, 1081)).toBe(true)
    expect(shouldCorrectDrift(1081, 1000)).toBe(true)
    expect(shouldCorrectDrift(1000, Number.NaN)).toBe(false)
  })

  it('clamps times to the score duration', () => {
    expect(clampTimeMs(-50, 2000)).toBe(0)
    expect(clampTimeMs(500, 2000)).toBe(500)
    expect(clampTimeMs(2500, 2000)).toBe(2000)
    expect(clampTimeMs(500, Number.NaN)).toBe(0)
  })

  it('maps beats to seconds and flag markers using the project tempo', () => {
    expect(beatsToSeconds(2, 120)).toBe(1)
    expect(beatsToSeconds(0, 120)).toBe(0)
    expect(beatsToSeconds(2, 0)).toBe(0)
    expect(flagMarkerPercent(2, 120, 2)).toBe(50)
    expect(flagMarkerPercent(2, 240, 2)).toBe(25)
    expect(flagMarkerPercent(2, 120, 0)).toBe(0)
    expect(flagMarkerPercent(100, 120, 1)).toBe(100)
  })

  it('computes 1-based bar and beat labels for 4/4 and compound meters', () => {
    expect(computeBarBeat(0, { numerator: 4, denominator: 4 })).toEqual({
      bar: 1,
      beat: 1,
      label: '1.1',
    })
    expect(computeBarBeat(2, { numerator: 4, denominator: 4 }).label).toBe('1.3')
    expect(computeBarBeat(4, { numerator: 4, denominator: 4 }).label).toBe('2.1')
    expect(computeBarBeat(2, { numerator: 6, denominator: 8 }).label).toBe('1.5')
    expect(computeBarBeat(3, { numerator: 6, denominator: 8 }).label).toBe('2.1')
  })
})
