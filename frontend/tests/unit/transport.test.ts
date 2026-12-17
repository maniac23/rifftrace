import { describe, expect, it } from 'vitest'
import {
  beatsToSeconds,
  clampTimeMs,
  clampTimeToLoopRegion,
  computeBarBeat,
  createDefaultLoopRegion,
  DRIFT_CORRECTION_MS,
  flagMarkerPercent,
  formatTransportClock,
  MIN_LOOP_REGION_MS,
  normalizeLoopRegion,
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

  it('normalizes session-only loop regions with clamping, ordering, and a minimum length', () => {
    expect(normalizeLoopRegion(2000, 1000, 4000)).toEqual({
      startMs: 1000,
      endMs: 2000,
    })
    expect(normalizeLoopRegion(-500, 8000, 4000)).toEqual({
      startMs: 0,
      endMs: 4000,
    })
    expect(normalizeLoopRegion(500, 500 + MIN_LOOP_REGION_MS - 1, 4000)).toBeNull()
    expect(normalizeLoopRegion(500, 500 + MIN_LOOP_REGION_MS, 4000)).toEqual({
      startMs: 500,
      endMs: 500 + MIN_LOOP_REGION_MS,
    })
    expect(normalizeLoopRegion(Number.NaN, 1000, 4000)).toBeNull()
  })

  it('creates a default loop region around the playhead without exceeding the track', () => {
    expect(createDefaultLoopRegion(1000, 4000)).toEqual({
      startMs: 1000,
      endMs: 3000,
    })
    expect(createDefaultLoopRegion(0, 4000)).toEqual({
      startMs: 0,
      endMs: 2000,
    })
    expect(createDefaultLoopRegion(3900, 4000)).toEqual({
      startMs: 2000,
      endMs: 4000,
    })
    expect(createDefaultLoopRegion(500, 800)).toEqual({
      startMs: 0,
      endMs: 800,
    })
    expect(createDefaultLoopRegion(0, MIN_LOOP_REGION_MS - 1)).toBeNull()
  })

  it('clamps outside times to the loop region start while keeping inside times', () => {
    const region = { startMs: 1000, endMs: 2000 }
    expect(clampTimeToLoopRegion(1500, region)).toBe(1500)
    expect(clampTimeToLoopRegion(1000, region)).toBe(1000)
    expect(clampTimeToLoopRegion(500, region)).toBe(1000)
    expect(clampTimeToLoopRegion(2000, region)).toBe(1000)
    expect(clampTimeToLoopRegion(1500, null)).toBe(1500)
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
