import { describe, expect, it } from 'vitest'
import {
  QUANTIZATION_GRIDS,
  gridStepBeats,
  isQuantizationGrid,
  previewQuantize,
} from '../../app/lib/quantization'

describe('quantization helpers', () => {
  it('reports straight and triplet grid step sizes and labels', () => {
    expect(gridStepBeats('1/8')).toBe(0.5)
    expect(gridStepBeats('1/16')).toBe(0.25)
    expect(gridStepBeats('1/8T')).toBeCloseTo(1 / 3)
    expect(gridStepBeats('1/16T')).toBeCloseTo(1 / 6)
    expect(QUANTIZATION_GRIDS.map((grid) => grid.label)).toEqual([
      '1/16 grid · 0.25 beat',
      '1/8 grid · 0.5 beat',
      '1/8T grid · 1/3 beat',
      '1/16T grid · 1/6 beat',
    ])
  })

  it('previews affected starts and durations with a minimum duration of one step', () => {
    expect(
      previewQuantize(
        [
          { startBeat: 0.25, durationBeats: 0.25 },
          { startBeat: 3.75, durationBeats: 0.25 },
          { startBeat: 1, durationBeats: 1 },
        ],
        '1/8',
      ),
    ).toEqual({ affectedNotes: 2, movedStarts: 2, movedDurations: 2 })
  })

  it('reports no changes for notes already on the grid', () => {
    expect(
      previewQuantize(
        [
          { startBeat: 0.5, durationBeats: 1 },
          { startBeat: 4, durationBeats: 0.5 },
        ],
        '1/8',
      ),
    ).toEqual({ affectedNotes: 0, movedStarts: 0, movedDurations: 0 })
  })

  it('previews triplet grids using rational grid steps and minimum durations', () => {
    expect(
      previewQuantize(
        [
          { startBeat: 1 / 3 + 1 / 6, durationBeats: 1 / 3 },
          { startBeat: 1.38, durationBeats: 0.06 },
        ],
        '1/8T',
      ),
    ).toEqual({ affectedNotes: 2, movedStarts: 2, movedDurations: 1 })
    expect(
      previewQuantize(
        [{ startBeat: 0.1, durationBeats: 0.01 }],
        '1/16T',
      ),
    ).toEqual({ affectedNotes: 1, movedStarts: 1, movedDurations: 1 })
    expect(
      previewQuantize(
        [{ startBeat: 1 / 3, durationBeats: 1 / 3 }],
        '1/8T',
      ),
    ).toEqual({ affectedNotes: 0, movedStarts: 0, movedDurations: 0 })
  })

  it('validates straight and triplet grid values', () => {
    expect(isQuantizationGrid('1/8')).toBe(true)
    expect(isQuantizationGrid('1/16')).toBe(true)
    expect(isQuantizationGrid('1/8T')).toBe(true)
    expect(isQuantizationGrid('1/16T')).toBe(true)
    expect(isQuantizationGrid('1/4')).toBe(false)
    expect(isQuantizationGrid('1/32')).toBe(false)
    expect(isQuantizationGrid(null)).toBe(false)
  })
})
