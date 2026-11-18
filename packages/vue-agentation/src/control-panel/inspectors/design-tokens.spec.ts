// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { resolveToken } from './design-tokens'

// jsdom ships no utility CSS, so every probe reads as a page that does not
// define the class — the situation on any website that isn't built with these tokens.
describe('resolveToken without the page defining the class', () => {
  it('derives spacing from the Tailwind scale', () => {
    expect(resolveToken('p-4', ['padding'])).toEqual({ padding: '16px' })
    expect(resolveToken('pt-0.5', ['padding-top'])).toEqual({ 'padding-top': '2px' })
    expect(resolveToken('-mt-2', ['margin-top'])).toEqual({ 'margin-top': '-8px' })
  })

  it('gives both sides of an axis token the same value', () => {
    expect(resolveToken('px-3', ['padding-left', 'padding-right'])).toEqual({
      'padding-left': '12px',
      'padding-right': '12px',
    })
  })

  it('derives radius and border width', () => {
    expect(resolveToken('rounded-md', ['border-radius'])).toEqual({ 'border-radius': '6px' })
    expect(resolveToken('rounded', ['border-radius'])).toEqual({ 'border-radius': '4px' })
    expect(resolveToken('border-2', ['border-width'])).toEqual({ 'border-width': '2px' })
    expect(resolveToken('border', ['border-width'])).toEqual({ 'border-width': '1px' })
  })

  it('keeps a zero step at zero', () => {
    expect(parseFloat(resolveToken('p-0', ['padding']).padding)).toBe(0)
  })
})
