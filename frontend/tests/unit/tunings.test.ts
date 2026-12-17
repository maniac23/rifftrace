import { describe, expect, it } from 'vitest'
import {
  BUILTIN_TUNINGS,
  CUSTOM_TUNING_DEFAULT_NAME,
  draftFromTuning,
  formatOpenPitchPreview,
  isBuiltinTuningId,
  parseOpenPitchInput,
  validateCustomTuning,
} from '../../app/lib/tunings'
import type { Tuning } from '../../app/lib/schemas'

const standardTuning: Tuning = {
  id: 'standard',
  name: 'Standard E',
  strings: [
    { string: 6, openPitch: 40 },
    { string: 5, openPitch: 45 },
    { string: 4, openPitch: 50 },
    { string: 3, openPitch: 55 },
    { string: 2, openPitch: 59 },
    { string: 1, openPitch: 64 },
  ],
}

describe('tuning definitions and custom tuning validation', () => {
  it('offers the five built-in tunings in display order', () => {
    expect(BUILTIN_TUNINGS.map((tuning) => [tuning.id, tuning.name])).toEqual([
      ['standard', 'Standard E'],
      ['drop-d', 'Drop D'],
      ['half-step-down', 'Half-step down'],
      ['dadgad', 'DADGAD'],
      ['open-g', 'Open G'],
    ])
    expect(isBuiltinTuningId('drop-d')).toBe(true)
    expect(isBuiltinTuningId('custom')).toBe(false)
    expect(isBuiltinTuningId('unknown')).toBe(false)
  })

  it('builds a trimmed custom tuning ordered from string 6 to string 1', () => {
    const result = validateCustomTuning({
      name: '  Low C tuning  ',
      openPitches: {
        6: '36',
        5: '43',
        4: '48',
        3: '53',
        2: '57',
        1: '62',
      },
    })

    expect(result).toEqual({
      ok: true,
      tuning: {
        id: 'custom',
        name: 'Low C tuning',
        strings: [
          { string: 6, openPitch: 36 },
          { string: 5, openPitch: 43 },
          { string: 4, openPitch: 48 },
          { string: 3, openPitch: 53 },
          { string: 2, openPitch: 57 },
          { string: 1, openPitch: 62 },
        ],
      },
    })
  })

  it('accepts boundary MIDI pitches and rejects non-integers or out-of-range values', () => {
    expect(parseOpenPitchInput('0')).toBe(0)
    expect(parseOpenPitchInput(' 127 ')).toBe(127)
    expect(parseOpenPitchInput('-1')).toBeNull()
    expect(parseOpenPitchInput('128')).toBeNull()
    expect(parseOpenPitchInput('60.5')).toBeNull()
    expect(parseOpenPitchInput('4e1')).toBeNull()
    expect(parseOpenPitchInput('')).toBeNull()
    expect(parseOpenPitchInput('abc')).toBeNull()
  })

  it('rejects an empty or overlong custom name and reports each invalid string', () => {
    const blankName = validateCustomTuning({
      name: '   ',
      openPitches: { 6: '40', 5: '45', 4: '50', 3: '55', 2: '59', 1: '64' },
    })
    expect(blankName.ok).toBe(false)
    if (!blankName.ok) {
      expect(blankName.errors.name).toBe('Enter a tuning name.')
      expect(blankName.errors.openPitches).toEqual({})
    }

    const longName = validateCustomTuning({
      name: 'a'.repeat(81),
      openPitches: { 6: '40', 5: '45', 4: '50', 3: '55', 2: '59', 1: '64' },
    })
    expect(longName.ok).toBe(false)
    if (!longName.ok) {
      expect(longName.errors.name).toBe('Tuning name must be 80 characters or fewer.')
    }

    const badPitches = validateCustomTuning({
      name: 'Custom',
      openPitches: { 6: '-1', 5: '128', 4: '50.5', 3: '55', 2: '59', 1: '64' },
    })
    expect(badPitches.ok).toBe(false)
    if (!badPitches.ok) {
      expect(Object.keys(badPitches.errors.openPitches).sort()).toEqual(['4', '5', '6'])
      expect(badPitches.errors.openPitches[6]).toBe('Enter a whole number from 0 to 127.')
    }
  })

  it('prefills a draft from the active tuning and previews MIDI note names', () => {
    expect(draftFromTuning(standardTuning)).toEqual({
      name: CUSTOM_TUNING_DEFAULT_NAME,
      openPitches: { 6: '40', 5: '45', 4: '50', 3: '55', 2: '59', 1: '64' },
    })
    expect(
      draftFromTuning({
        ...standardTuning,
        id: 'custom',
        name: 'My tuning',
      }),
    ).toMatchObject({ name: 'My tuning' })
    expect(formatOpenPitchPreview('40')).toBe('E2')
    expect(formatOpenPitchPreview('128')).toBe('—')
  })
})
