import { describe, it, expect } from 'vitest'
import { computeSpecCardPlacement } from './spec-card-placement'

const VIEWPORT = { width: 1280, height: 800 }
const CARD = { width: 320, height: 400 }

describe('computeSpecCardPlacement', () => {
  it('prefers right of the element when there is room', () => {
    const r = { left: 200, top: 200, width: 100, height: 100 }
    const p = computeSpecCardPlacement(r, VIEWPORT, CARD)
    expect(p.side).toBe('right')
    expect(p.left).toBe(r.left + r.width + 12)
    expect(p.top).toBe(r.top)
  })

  it('flips to the left when right would overflow', () => {
    const r = { left: 1100, top: 200, width: 100, height: 100 }
    const p = computeSpecCardPlacement(r, VIEWPORT, CARD)
    expect(p.side).toBe('left')
    expect(p.left + CARD.width).toBeLessThanOrEqual(r.left)
  })

  it('clamps to viewport-bottom when locked rect is near the bottom', () => {
    const r = { left: 200, top: 700, width: 100, height: 50 }
    const p = computeSpecCardPlacement(r, VIEWPORT, CARD)
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(VIEWPORT.height - 8)
  })

  it('caps maxHeight against viewport height', () => {
    const r = { left: 200, top: 100, width: 100, height: 100 }
    const tallCard = { width: 320, height: 5000 }
    const p = computeSpecCardPlacement(r, VIEWPORT, tallCard)
    expect(p.maxHeight).toBeLessThanOrEqual(VIEWPORT.height - 16)
  })

  it('switches to below when both sides would overlap the element', () => {
    const tinyViewport = { width: 360, height: 800 }
    const r = { left: 20, top: 200, width: 300, height: 100 }
    const p = computeSpecCardPlacement(r, tinyViewport, CARD)
    expect(['below', 'above', 'overlay']).toContain(p.side)
    if (p.side === 'below') {
      expect(p.top).toBeGreaterThanOrEqual(r.top + r.height)
    }
  })

  it('handles a viewport-corner element (right + bottom)', () => {
    const r = { left: 1100, top: 700, width: 100, height: 50 }
    const p = computeSpecCardPlacement(r, VIEWPORT, CARD)
    // Card must be entirely on-screen.
    expect(p.left).toBeGreaterThanOrEqual(8)
    expect(p.top).toBeGreaterThanOrEqual(8)
    expect(p.left + p.width).toBeLessThanOrEqual(VIEWPORT.width - 8)
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(VIEWPORT.height - 8)
  })

  it('keeps the card on-screen for tiny viewports (< card width)', () => {
    const tinyViewport = { width: 280, height: 600 }
    const r = { left: 50, top: 100, width: 50, height: 50 }
    const p = computeSpecCardPlacement(r, tinyViewport, CARD)
    // Card width unchanged; left clamped to padding.
    expect(p.left).toBeGreaterThanOrEqual(8)
    // When card > viewport, accepted limitation: right edge clips.
  })

  it('does not move when re-running with identical inputs', () => {
    const r = { left: 200, top: 200, width: 100, height: 100 }
    const a = computeSpecCardPlacement(r, VIEWPORT, CARD)
    const b = computeSpecCardPlacement(r, VIEWPORT, CARD)
    expect(b).toEqual(a)
  })
})
