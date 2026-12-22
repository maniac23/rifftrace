import { describe, expect, it } from 'vitest'
import { StretchTimeTracker } from '~/lib/audio/stretch-time-tracker'

describe('StretchTimeTracker', () => {
  function setup() {
    let contextTime = 1.05
    const tracker = new StretchTimeTracker({
      getContextTime: () => contextTime,
      getContextOutputLatencySeconds: () => 0.02,
      engineInputLatencySeconds: 0.03,
      engineOutputLatencySeconds: 0.03,
    })
    tracker.setSegment({
      active: true,
      input: 2,
      output: 1.02,
      rate: 1,
    })
    return {
      tracker,
      setContextTime: (value: number) => {
        contextTime = value
      },
    }
  }

  it('ignores immediate schedule reports, normalizes periodic reports, and extrapolates audibly', () => {
    const { tracker, setContextTime } = setup()
    tracker.noteScheduleDispatched()
    expect(tracker.acceptWorkletTime(0)).toBe(false)

    // Periodic report raw time includes stretch output latency ahead of the
    // audible source position plus the input latency.
    expect(tracker.acceptWorkletTime(2.09)).toBe(true)
    expect(tracker.getAudibleSourceTime(1.05)).toBeCloseTo(2.01, 6)

    setContextTime(1.08)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.04, 6)
  })

  it('rejects stale, early, and regressive reports without moving backwards', () => {
    const { tracker, setContextTime } = setup()
    expect(tracker.acceptWorkletTime(2.09)).toBe(true)
    setContextTime(1.08)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.04, 6)

    expect(tracker.acceptWorkletTime(1.5)).toBe(false)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.04, 6)

    setContextTime(1.09)
    expect(tracker.acceptWorkletTime(2.08)).toBe(false)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.05, 6)
  })

  it('projects from the committed segment before the first accepted periodic report', () => {
    const { tracker, setContextTime } = setup()
    setContextTime(1)
    expect(tracker.getAudibleSourceTime()).toBe(2)
    expect(tracker.acceptWorkletTime(2.04)).toBe(false)

    setContextTime(1.32)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.28, 6)
  })

  it('scales only worklet output latency by playback speed', () => {
    let contextTime = 1
    const tracker = new StretchTimeTracker({
      getContextTime: () => contextTime,
      getContextOutputLatencySeconds: () => 0.02,
      engineInputLatencySeconds: 0.03,
      engineOutputLatencySeconds: 0.03,
    })
    tracker.setSegment({ active: true, input: 2, output: 0.5, rate: 0.5 })
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.24, 6)

    // Raw report = 2.24 source + 0.03 input latency + (0.03 output + 0.02 context) * 0.5.
    expect(tracker.acceptWorkletTime(2.295)).toBe(true)
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.24, 6)

    contextTime = 1.1
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.29, 6)
  })

  it('projects continuously across a queued rate change until the new segment is audible', () => {
    const { tracker, setContextTime } = setup()
    setContextTime(1.2)
    // Previous segment at audible graph 1.18 is source 2 + (1.18 - 1.02) = 2.16.
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.16, 6)
    tracker.setSegment({ active: true, input: 2.2, output: 1.22, rate: 0.5 })
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.16, 6)
    setContextTime(1.23)
    // Audible graph 1.21, still before the rate change at 1.22.
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.19, 6)
    setContextTime(1.25)
    // Audible graph 1.23, 0.01 s into the 0.5x segment.
    expect(tracker.getAudibleSourceTime()).toBeCloseTo(2.205, 6)
  })

  it('holds an inactive segment at its exact source position and clears all state', () => {
    const { tracker } = setup()
    tracker.setSegment({ active: false, input: 4.5, output: 2, rate: 1 })
    expect(tracker.acceptWorkletTime(4.5)).toBe(false)
    expect(tracker.getAudibleSourceTime()).toBe(4.5)
    tracker.clear()
    expect(tracker.getAudibleSourceTime()).toBe(0)
  })
})
