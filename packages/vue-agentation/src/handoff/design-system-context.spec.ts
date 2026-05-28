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

describe('recognizeSemanticTokens — ring (Tailwind primitive palette)', () => {
  it('emits a box-shadow-color token for ring-{palette}-{shade}', () => {
    const tokens = recognizeSemanticTokens(['ring-blue-50'])
    expect(tokens).toEqual([
      { class: 'ring-blue-50', tokenName: 'Light/Blue/50', cssProperty: 'box-shadow-color' },
    ])
  })

  it('covers every primitive palette and shade combination accepted elsewhere', () => {
    const tokens = recognizeSemanticTokens([
      'ring-gray-700',
      'ring-green-500',
      'ring-red-900',
      'ring-orange-100',
      'ring-purple-300',
    ])
    expect(tokens.map(t => t.tokenName)).toEqual([
      'Light/Gray/700',
      'Light/Green/500',
      'Light/Red/900',
      'Light/Orange/100',
      'Light/Purple/300',
    ])
    expect(tokens.every(t => t.cssProperty === 'box-shadow-color')).toBe(true)
  })

  it('does not match ring utilities without a recognised palette/shade pair', () => {
    expect(recognizeSemanticTokens(['ring-4', 'ring', 'ring-offset-2'])).toEqual([])
  })
})
