import { describe, expect, it } from 'vitest'
import { BUILTIN_TUNINGS } from '../../app/lib/tunings'

describe('tuning definitions', () => {
  it('offers the five built-in tunings in display order', () => {
    expect(BUILTIN_TUNINGS.map((tuning) => [tuning.id, tuning.name])).toEqual([
      ['standard', 'Standard E'],
      ['drop-d', 'Drop D'],
      ['half-step-down', 'Half-step down'],
      ['dadgad', 'DADGAD'],
      ['open-g', 'Open G'],
    ])
  })
})
