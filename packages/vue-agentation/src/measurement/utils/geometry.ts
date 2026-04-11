// =============================================================================
// Geometry Utilities — Rect math for measurement mode
// =============================================================================

import type { Rect } from '../types'

/** Get center point of a rect */
export function rectCenter(rect: Rect): { x: number; y: number } {
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  }
}

/** Get edges of a rect */
export function rectEdges(rect: Rect) {
  return {
    left: rect.left,
    right: rect.left + rect.width,
    top: rect.top,
    bottom: rect.top + rect.height,
  }
}

/** Check if two rects overlap */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  const ae = rectEdges(a)
  const be = rectEdges(b)
  return ae.left < be.right && ae.right > be.left && ae.top < be.bottom && ae.bottom > be.top
}

/** Normalize a rect from DOMRect */
export function fromDOMRect(domRect: DOMRect): Rect {
  return {
    left: domRect.left,
    top: domRect.top,
    width: domRect.width,
    height: domRect.height,
  }
}

/** Clamp a value to a range */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
