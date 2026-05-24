import { describe, it, expect } from 'vitest'
import { scrubSvgForFigma } from './svg-scrubber'

describe('scrubSvgForFigma', () => {
  it('removes <style> blocks', () => {
    const input = '<svg><style>.cls{fill:red}</style><rect class="cls"/></svg>'
    expect(scrubSvgForFigma(input)).not.toContain('<style')
  })

  it('removes <foreignObject>', () => {
    const input = '<svg><foreignObject><p>hi</p></foreignObject></svg>'
    expect(scrubSvgForFigma(input)).not.toContain('<foreignObject')
  })

  it('removes self-closing <foreignObject>', () => {
    const input = '<svg><foreignObject/></svg>'
    expect(scrubSvgForFigma(input)).not.toContain('foreignObject')
  })

  it('removes <filter> elements', () => {
    const input = '<svg><filter id="f"><feGaussianBlur/></filter><rect/></svg>'
    expect(scrubSvgForFigma(input)).not.toContain('<filter')
  })

  it('removes self-closing <filter>', () => {
    const input = '<svg><filter id="f"/></svg>'
    expect(scrubSvgForFigma(input)).not.toContain('<filter')
  })

  it('removes filter="…" attributes', () => {
    const input = '<svg><rect filter="url(#f)"/></svg>'
    expect(scrubSvgForFigma(input)).not.toMatch(/filter\s*=/)
  })

  it("removes filter='…' attributes (single-quoted)", () => {
    const input = "<svg><rect filter='url(#f)'/></svg>"
    expect(scrubSvgForFigma(input)).not.toMatch(/filter\s*=/)
  })

  it('preserves shape geometry', () => {
    const input = '<svg><path d="M0,0 L10,10"/></svg>'
    expect(scrubSvgForFigma(input)).toContain('d="M0,0 L10,10"')
  })

  it('leaves a clean SVG untouched', () => {
    const input = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>'
    expect(scrubSvgForFigma(input)).toBe(input)
  })
})
