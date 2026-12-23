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

  describe('native Loop Region segment fields', () => {
    // Same latency budget as setup(): context 0.02, engine in 0.03, engine out 0.03 (total 0.08 at rate 1).
    it('projects Pre-roll straight into A and wraps [A, B) with exact B→A boundary', () => {
      let contextTime = 0
      const tracker = new StretchTimeTracker({
        getContextTime: () => contextTime,
        getContextOutputLatencySeconds: () => 0.02,
        engineInputLatencySeconds: 0.03,
        engineOutputLatencySeconds: 0.03,
      })
      tracker.setSegment({
        active: true,
        input: 2,
        output: 1,
        rate: 1,
        loopStart: 4,
        loopEnd: 6,
      })

      // At context 4.02: audible graph 4.0, elapsed 3.0 → source 2 + 3 = 5 (inside loop)
      contextTime = 4.02
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(5, 6)
      // At context 5.12: audible graph 5.1, elapsed 4.1 → unwrapped 6.1 → wraps to 4.1
      contextTime = 5.12
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.1, 6)

      // Pure Pre-roll segment with loop fields already applied: input P=2, A=4, B=6
      tracker.setSegment({
        active: true,
        input: 2,
        output: 10,
        rate: 1,
        loopStart: 4,
        loopEnd: 6,
      })
      contextTime = 11.52 // audible graph 11.5 → unwrapped 2 + 1.5 = 3.5 < A → still Pre-roll, not wrapped
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(3.5, 6)
      contextTime = 12.52 // unwrapped 4.5 → loop phase
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.5, 6)
      contextTime = 14.52 // unwrapped 6.5 → wrapped 4.5
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.5, 6)
    })

    it('accepts wrapped periodic worklet reports across wraps and extrapolates them modulo the loop', () => {
      let contextTime = 1
      const tracker = new StretchTimeTracker({
        getContextTime: () => contextTime,
        getContextOutputLatencySeconds: () => 0.02,
        engineInputLatencySeconds: 0.03,
        engineOutputLatencySeconds: 0.03,
      })
      // Segment input A=4, output graph 1 (context output 1); loop [4, 6), L=2
      tracker.setSegment({
        active: true,
        input: 4,
        output: 1,
        rate: 1,
        loopStart: 4,
        loopEnd: 6,
      })

      // Before any wrap: context 2.05 → unwrapped 4 + (2.03 - 1) = 5.03; raw = 5.03 + 0.08 = 5.11
      contextTime = 2.05
      expect(tracker.acceptWorkletTime(5.11)).toBe(true)
      contextTime = 2.06
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(5.04, 6)

      // After two wraps (worklet seg.input decremented by L per wrap): unwrapped segment origin shifted by -4,
      // audible source at context 4.05 → worklet input 5.05 (one wrap of 5.03 + 2s elapsed? Compute exact):
      // At context 4.05, audible graph = 4.03, elapsed since segment output = 3.03 → unwrapped = 7.03 → wrapped = 5.03.
      // Worklet reports its wrapped-local input at render block (5.03 + 0.06/1) plus input latency 0.03:
      // raw = wrapped audible + engineIn + (engineOut + ctx) * rate = 5.03 + 0.03 + 0.05 = 5.11.
      contextTime = 4.05
      expect(tracker.acceptWorkletTime(5.11)).toBe(true)
      contextTime = 4.06
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(5.04, 6)

      // Reject genuinely unrelated off-phase garbage (100s is not an integer number of 2s loop spans from 5s).
      contextTime = 4.08
      expect(tracker.acceptWorkletTime(100)).toBe(false)
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(5.06, 6)
    })

    it('treats a rate change modulo loop span as continuous for tracker projection', () => {
      let contextTime = 1.2
      const tracker = new StretchTimeTracker({
        getContextTime: () => contextTime,
        getContextOutputLatencySeconds: () => 0.02,
        engineInputLatencySeconds: 0.03,
        engineOutputLatencySeconds: 0.03,
      })
      // Previous loop segment unwrapped input 8 (equivalent to 4 mod 2) at output 1.02, A=4, B=6
      tracker.setSegment({
        active: true,
        input: 8,
        output: 1.02,
        rate: 1,
        loopStart: 4,
        loopEnd: 6,
      })
      // Unwrapped source at context 1.2 (audible 1.18): 8 + (1.18 - 1.02) = 8.16 → wrapped 4.16
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.16, 6)

      // New rate segment starts at audible graph 1.24 (context 1.26) with continuous unwrapped input 8.22
      tracker.setSegment({
        active: true,
        input: 8.22,
        output: 1.24,
        rate: 0.5,
        loopStart: 4,
        loopEnd: 6,
      })
      // Before 1.24 audible graph, still previous segment → wrapped 4.16
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.16, 6)
      contextTime = 1.26 // audible 1.24 → exactly at new segment start (elapsed 0) → 8.22 wrapped = 4.22
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.22, 6)
      contextTime = 1.28 // +0.02s * 0.5 = +0.01 → 4.23
      expect(tracker.getAudibleSourceTime()).toBeCloseTo(4.23, 6)
    })
  })
})
