import { describe, expect, it } from 'vitest'
import {
  formatDecimal,
  formatDuration,
  formatTempo,
  formatTimestamp,
  midiToNoteName,
} from '../../app/lib/format'

describe('format helpers', () => {
  it('formats duration and tempo for the UI', () => {
    expect(formatDuration(1)).toBe('1 s')
    expect(formatDuration(12.4)).toBe('12.4 s')
    expect(formatDuration(-3)).toBe('0 s')
    expect(formatDuration(Number.NaN)).toBe('0 s')
    expect(formatTempo(120)).toBe('120 BPM')
    expect(formatTempo(92.5)).toBe('92.5 BPM')
  })

  it('formats decimals and MIDI pitch names', () => {
    expect(formatDecimal(12.5)).toBe('12.5')
    expect(formatDecimal(120)).toBe('120')
    expect(formatDecimal(1.234, 3)).toBe('1.234')
    expect(midiToNoteName(40)).toBe('E2')
    expect(midiToNoteName(64)).toBe('E4')
  })

  it('formats valid timestamps and leaves unparseable values unchanged', () => {
    expect(formatTimestamp('2026-12-16T10:00:00.000Z')).not.toBe('')
    expect(formatTimestamp('not-a-date')).toBe('not-a-date')
  })
})
