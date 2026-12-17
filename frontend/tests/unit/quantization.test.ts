import { describe, expect, it } from 'vitest'
import { gridStepBeats, isQuantizationGrid, previewQuantize } from '../../app/lib/quantization'

describe('quantization helpers', () => {
  it('reports grid step sizes', () => {
    expect(gridStepBeats('1/8')).toBe(0.5)
    expect(gridStepBeats('1/16')).toBe(0.25)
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

  it('validates grid values', () => {
    expect(isQuantizationGrid('1/8')).toBe(true)
    expect(isQuantizationGrid('1/16')).toBe(true)
    expect(isQuantizationGrid('1/4')).toBe(false)
    expect(isQuantizationGrid(null)).toBe(false)
  })
})
