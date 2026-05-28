// Runs scripts/validate-component-map.ts as part of the test suite so CI
// surfaces any structural issues alongside the unit tests.

import { describe, expect, it } from 'vitest'
import { collectComponentMapErrors } from '../../scripts/validate-component-map'

describe('Component map structural validation', () => {
  it('passes the schema validator with zero errors', () => {
    const errors = collectComponentMapErrors()
    if (errors.length > 0) {
      // Surface every error in the failure message — easier to fix in one pass.
      throw new Error(`${errors.length} validator error(s):\n${errors.map(e => `  - ${e}`).join('\n')}`)
    }
    expect(errors).toEqual([])
  })
})
