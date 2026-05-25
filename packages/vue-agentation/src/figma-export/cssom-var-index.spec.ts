import { describe, it, expect } from 'vitest'
import { varNameToTokenName } from './cssom-var-index'

describe('varNameToTokenName', () => {
  it('translates primitive palette vars to Figma variable paths', () => {
    expect(varNameToTokenName('color-gray-600')).toBe('Light/Gray/600')
    expect(varNameToTokenName('color-blue-50')).toBe('Light/Blue/50')
    expect(varNameToTokenName('color-green-900')).toBe('Light/Green/900')
    expect(varNameToTokenName('color-red-500')).toBe('Light/Red/500')
    expect(varNameToTokenName('color-orange-300')).toBe('Light/Orange/300')
    expect(varNameToTokenName('color-purple-100')).toBe('Light/Purple/100')
  })

  it('returns null for vars that are not `--color-{palette}-{shade}` primitives', () => {
    // Semantic tokens — handled by class-based recognition, not this path.
    expect(varNameToTokenName('color-text-default')).toBeNull()
    expect(varNameToTokenName('color-background-strong')).toBeNull()
    // Palette not in PRIMITIVE_PALETTE_NAMES.
    expect(varNameToTokenName('color-pink-500')).toBeNull()
    expect(varNameToTokenName('color-yellow-200')).toBeNull()
    // Shade outside the canonical 50…900 stops.
    expect(varNameToTokenName('color-blue-150')).toBeNull()
    expect(varNameToTokenName('color-gray-950')).toBeNull()
  })

  it('returns null for vars outside the color namespace', () => {
    expect(varNameToTokenName('tw-ring-color')).toBeNull()
    expect(varNameToTokenName('shadow-md')).toBeNull()
    expect(varNameToTokenName('')).toBeNull()
  })

  it('expects the leading `--` to be stripped by the caller', () => {
    // The caller (cssom-var-index's captureStyleRule) strips `--` before
    // calling this helper. Passing it in would mis-parse.
    expect(varNameToTokenName('--color-gray-600')).toBeNull()
  })
})
