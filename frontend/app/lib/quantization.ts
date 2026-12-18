import type { Note, QuantizationSettings } from '~/lib/schemas'

export type QuantizationGrid = QuantizationSettings['grid']

export const DEFAULT_QUANTIZATION: QuantizationSettings = {
  enabled: true,
  grid: '1/16',
}

export const QUANTIZATION_GRIDS = [
  { value: '1/16', step: 0.25, label: '1/16 grid · 0.25 beat' },
  { value: '1/8', step: 0.5, label: '1/8 grid · 0.5 beat' },
  { value: '1/8T', step: 1 / 3, label: '1/8T grid · 1/3 beat' },
  { value: '1/16T', step: 1 / 6, label: '1/16T grid · 1/6 beat' },
] as const satisfies readonly {
  value: QuantizationGrid
  step: number
  label: string
}[]

export function gridStepBeats(grid: QuantizationGrid): number {
  const option = QUANTIZATION_GRIDS.find((entry) => entry.value === grid)
  if (!option) throw new Error(`Unsupported quantization grid: ${grid}`)
  return option.step
}

export function isQuantizationGrid(value: unknown): value is QuantizationGrid {
  return QUANTIZATION_GRIDS.some((option) => option.value === value)
}

const SNAP_ROUNDING_OFFSET = 0.5
const QUANTIZE_EPSILON = 1e-9

/** Mirrors the server's floor(value / step + 0.5) * step rounding. */
function snapToGrid(value: number, step: number): number {
  return Math.floor(value / step + SNAP_ROUNDING_OFFSET) * step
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
    const isStartMoved = Math.abs(startSnapped - note.startBeat) > QUANTIZE_EPSILON
    const isDurationMoved =
      Math.abs(durationSnapped - note.durationBeats) > QUANTIZE_EPSILON
    if (isStartMoved) movedStarts += 1
    if (isDurationMoved) movedDurations += 1
    if (isStartMoved || isDurationMoved) affectedNotes += 1
  }

  return { affectedNotes, movedStarts, movedDurations }
}

export function quantizationStatus(quantization: QuantizationSettings): string {
  return `${quantization.enabled ? 'On' : 'Off'} · ${quantization.grid}`
}

function pluralizeCount(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`
}

export function formatQuantizationPreviewSummary(
  counts: QuantizePreview,
  grid: QuantizationGrid,
): string {
  return `${pluralizeCount(counts.affectedNotes, 'note')} affected on the ${grid} grid · ${pluralizeCount(counts.movedStarts, 'start')} / ${pluralizeCount(counts.movedDurations, 'duration')}`
}

export function formatQuantizationConfirmation(
  counts: QuantizePreview,
  grid: QuantizationGrid,
): string {
  if (counts.affectedNotes === 0) {
    return `No starts or durations are off the ${grid} grid. Confirming records this grid preference and leaves every note where it is.`
  }
  return `${pluralizeCount(counts.affectedNotes, 'note')} will snap to the ${grid} grid: ${pluralizeCount(counts.movedStarts, 'start')} and ${pluralizeCount(counts.movedDurations, 'duration')} move. Pitches stay the same, and any automatic string and fret choices are made again.`
}

export function formatQuantizationCompletion(
  counts: QuantizePreview,
  grid: QuantizationGrid,
): string {
  if (counts.affectedNotes === 0) {
    return `Quantized to ${grid} grid · Every note was already on the grid. The grid preference is saved.`
  }
  return `Quantized to ${grid} grid · ${pluralizeCount(counts.movedStarts, 'start')} and ${pluralizeCount(counts.movedDurations, 'duration')} snapped across ${pluralizeCount(counts.affectedNotes, 'note')}.`
}
