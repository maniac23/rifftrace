import type { Note, QuantizationSettings } from '~/lib/schemas'

export type QuantizationGrid = QuantizationSettings['grid']

export const QUANTIZATION_GRIDS = [
  { value: '1/16' as const, label: '1/16 grid · 0.25 beat' },
  { value: '1/8' as const, label: '1/8 grid · 0.5 beat' },
]

export const GRID_STEPS: Record<QuantizationGrid, number> = {
  '1/8': 0.5,
  '1/16': 0.25,
}

export function gridStepBeats(grid: QuantizationGrid): number {
  return GRID_STEPS[grid]
}

/** Mirrors the server's floor(value / step + 0.5) * step rounding. */
function snapToGrid(value: number, step: number): number {
  return Math.floor(value / step + 0.5) * step
}

export interface QuantizePreview {
  affectedNotes: number
  movedStarts: number
  movedDurations: number
}

export function previewQuantize(
  notes: Pick<Note, 'startBeat' | 'durationBeats'>[],
  grid: QuantizationGrid,
): QuantizePreview {
  const step = gridStepBeats(grid)
  let movedStarts = 0
  let movedDurations = 0
  let affectedNotes = 0

  for (const note of notes) {
    const startSnapped = Math.max(0, snapToGrid(note.startBeat, step))
    const durationSnapped = Math.max(step, snapToGrid(note.durationBeats, step))
    const isStartMoved = Math.abs(startSnapped - note.startBeat) > 1e-9
    const isDurationMoved = Math.abs(durationSnapped - note.durationBeats) > 1e-9
    if (isStartMoved) movedStarts += 1
    if (isDurationMoved) movedDurations += 1
    if (isStartMoved || isDurationMoved) affectedNotes += 1
  }

  return { affectedNotes, movedStarts, movedDurations }
}

export function isQuantizationGrid(value: unknown): value is QuantizationGrid {
  return value === '1/8' || value === '1/16'
}
