import { describe, expect, it } from 'vitest'
import { PROJECT_TITLE_MAX_LENGTH, validateProjectTitle } from '../../app/lib/project'

describe('project title validation', () => {
  it('trims and accepts a non-empty title within the limit', () => {
    expect(validateProjectTitle('  Practice set  ')).toEqual({ ok: true, value: 'Practice set' })
    expect(validateProjectTitle('a'.repeat(PROJECT_TITLE_MAX_LENGTH))).toEqual({
      ok: true,
      value: 'a'.repeat(PROJECT_TITLE_MAX_LENGTH),
    })
  })

  it('rejects empty and overlong titles', () => {
    expect(validateProjectTitle('   ')).toEqual({ ok: false, message: 'Enter a practice project name.' })
    expect(validateProjectTitle('a'.repeat(PROJECT_TITLE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      message: `Practice project name must be ${PROJECT_TITLE_MAX_LENGTH} characters or fewer.`,
    })
  })
})
