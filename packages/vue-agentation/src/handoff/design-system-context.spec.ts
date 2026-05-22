import { describe, it, expect } from 'vitest'
import { recognizeSemanticTokens } from './design-system-context'

describe('recognizeSemanticTokens — shadow utilities', () => {
  it('recognises HDS shadow utilities', () => {
    const tokens = recognizeSemanticTokens(['shadow-md', 'p-4', 'shadow-sm'])
    const shadows = tokens.filter(t => t.cssProperty === 'box-shadow')
    expect(shadows.map(t => t.tokenName).sort()).toEqual(['shadow-md', 'shadow-sm'])
  })

  it('recognises the bare `shadow` utility', () => {
    const tokens = recognizeSemanticTokens(['shadow'])
    expect(tokens).toHaveLength(1)
    expect(tokens[0]!.cssProperty).toBe('box-shadow')
  })

  it('does not flag arbitrary shadow-* extensions', () => {
    expect(
      recognizeSemanticTokens(['shadow-blue-500', 'shadow-glow']),
    ).toEqual([])
  })

  it('handles directional + responsive shadow modifiers', () => {
    const tokens = recognizeSemanticTokens(['shadow-left', 'md:shadow-top'])
    expect(tokens.map(t => t.cssProperty)).toEqual(['box-shadow', 'box-shadow'])
    expect(tokens.map(t => t.tokenName)).toEqual(['shadow-left', 'md:shadow-top'])
  })
})

describe('recognizeSemanticTokens — typography utilities', () => {
  it('still recognises text-{role}-{size} utilities', () => {
    const tokens = recognizeSemanticTokens(['text-heading-page', 'text-body-sm'])
    expect(tokens.every(t => t.cssProperty === 'font')).toBe(true)
    expect(tokens.map(t => t.tokenName).sort()).toEqual([
      'text-body-sm',
      'text-heading-page',
    ])
  })
})
