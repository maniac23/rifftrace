import { describe, expect, it } from 'vitest'
import { errorEnvelopeSchema, tuningSchema } from '../../app/lib/schemas'

describe('shared schemas', () => {
  it('parses the API error envelope', () => {
    expect(
      errorEnvelopeSchema.parse({
        error: { code: 'VALIDATION_ERROR', message: 'Bad input', details: ['name required'] },
      }),
    ).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Bad input', details: ['name required'] },
    })
    expect(errorEnvelopeSchema.safeParse({ error: { code: '', message: 'Bad' } }).success).toBe(false)
  })

  it('requires tuning strings ordered from string 6 down to string 1', () => {
    const strings = [
      { string: 6, openPitch: 40 },
      { string: 5, openPitch: 45 },
      { string: 4, openPitch: 50 },
      { string: 3, openPitch: 55 },
      { string: 2, openPitch: 59 },
      { string: 1, openPitch: 64 },
    ]
    expect(tuningSchema.safeParse({ id: 'standard', name: 'Standard E', strings }).success).toBe(true)
    expect(
      tuningSchema.safeParse({ id: 'standard', name: 'Standard E', strings: [...strings].reverse() })
        .success,
    ).toBe(false)
  })
})
