// =============================================================================
// Bands geometry — pure functions for box-model band overlay (phase 7b)
//
// Two consumers:
//   - Interactive mode → computeBandSet(el) returns a single BandSet, re-derived
//     per RAF tick to track scroll/resize.
//   - Capture mode → buildBandTree(root) walks the subtree once, applies the
//     inclusion rule (no inline, ≥ minSize, has spec OR is root), caps depth.
//
// No Vue, no window beyond getComputedStyle / getBoundingClientRect. SSR-safe
// only by virtue of never being called on the server (callers must guard).
// =============================================================================

import type { BoxEdges, Rect } from '../measurement/types'
import { isHtmlElement } from '../utils/frame-pierce'

export type BandSides = BoxEdges

export type BandSet = {
  /** Live reference; not serialized. Callers re-invoke compute on RAF tick. */
  el: HTMLElement
  /** Element's bounding box (the border rect — what `getBoundingClientRect` returns). */
  rect: Rect
  /** Rect extended outward by margins. Equals `rect` when all margins are 0. */
  marginRect: Rect
  /** Same coords as `rect`; kept for symmetry with marginRect / paddingRect. */
  borderRect: Rect
  /** Rect shrunk inward by border + padding. Equals `rect` when both are 0. */
  paddingRect: Rect
  margin: BandSides
  border: BandSides
  padding: BandSides
  /** Gap zones between adjacent flex/grid children. Empty otherwise. */
  gapRects: Rect[]
  /** Resolved gap value (used for the label). 0 when not flex/grid or gap is 0. */
  gapValue: number
}

export type BandTreeNode = {
  bandSet: BandSet
  /** 0 = root passed to `buildBandTree`. */
  depth: number
  children: BandTreeNode[]
}

export type BuildBandTreeOpts = {
  /** Hard cap on recursion depth. Default 4. */
  maxDepth?: number
  /** Minimum width AND height in px for a descendant to be included. Default 24. */
  minSize?: number
}

// -----------------------------------------------------------------------------
// Internals
// -----------------------------------------------------------------------------

const parseEdge = (value: string) => Number.parseFloat(value) || 0

const readSides = (
  style: CSSStyleDeclaration,
  prop: 'padding' | 'margin' | 'borderWidth'
): BandSides => {
  if (prop === 'borderWidth') {
    return {
      top: parseEdge(style.borderTopWidth),
      right: parseEdge(style.borderRightWidth),
      bottom: parseEdge(style.borderBottomWidth),
      left: parseEdge(style.borderLeftWidth),
    }
  }
  return {
    top: parseEdge(style[`${prop}Top` as 'paddingTop' | 'marginTop']),
    right: parseEdge(style[`${prop}Right` as 'paddingRight' | 'marginRight']),
    bottom: parseEdge(style[`${prop}Bottom` as 'paddingBottom' | 'marginBottom']),
    left: parseEdge(style[`${prop}Left` as 'paddingLeft' | 'marginLeft']),
  }
}

const rectFromDom = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

// Inclusion rule helpers — kept pure for testability.
const isMeasurable = (
  el: HTMLElement,
  style: CSSStyleDeclaration,
  rect: Rect,
  minSize: number
): boolean => {
  if (style.display === 'inline') return false
  if (rect.width < minSize || rect.height < minSize) return false
  return true
}

const hasSpec = (
  padding: BandSides,
  border: BandSides
): boolean => {
  const padTotal = padding.top + padding.right + padding.bottom + padding.left
  const borderTotal = border.top + border.right + border.bottom + border.left
  return padTotal > 0 || borderTotal > 0
}

// -----------------------------------------------------------------------------
// Gap detection (flex / grid)
// -----------------------------------------------------------------------------

const FLEX_OR_GRID = /^(flex|inline-flex|grid|inline-grid)$/

/**
 * Compute gap zones between adjacent direct children of a flex/grid container.
 *
 * Covers the common case (no wrap, no auto-flow dense). For grids we emit both
 * column and row gap zones when present. Wrapped flex / sparse grid fall back
 * to no gap indicator (v1 scope — see phase plan §"Gap detection").
 */
export const detectGapRects = (
  parent: HTMLElement,
  style: CSSStyleDeclaration
): { rects: Rect[]; gap: number } => {
  if (!FLEX_OR_GRID.test(style.display)) return { rects: [], gap: 0 }

  const columnGap = parseEdge(style.columnGap || style.gap || '0')
  const rowGap = parseEdge(style.rowGap || style.gap || '0')
  const gap = Math.max(columnGap, rowGap)
  if (gap < 1) return { rects: [], gap: 0 }

  const children = Array.from(parent.children).filter(
    (c): c is HTMLElement => isHtmlElement(c)
  )
  if (children.length < 2) return { rects: [], gap: 0 }

  const isGrid = /^(grid|inline-grid)$/.test(style.display)
  const isColumnDirection = !isGrid && /^column/.test(style.flexDirection)

  const childRects = children.map(c => rectFromDom(c))
  const rects: Rect[] = []

  if (isGrid) {
    // Group children into rows / columns by their visible position, derive gap rects between adjacent groups.
    if (columnGap >= 1) {
      // Sort by left edge, take unique columns, derive horizontal gap rects.
      const sortedX = [...childRects].sort((a, b) => a.left - b.left)
      for (let i = 0; i < sortedX.length - 1; i++) {
        const a = sortedX[i]
        const b = sortedX[i + 1]
        const xGap = b.left - (a.left + a.width)
        if (xGap < 1) continue
        // Only emit when items are horizontally adjacent (similar vertical span).
        const verticalOverlap = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
        if (verticalOverlap <= 0) continue
        rects.push({
          left: a.left + a.width,
          top: Math.max(a.top, b.top),
          width: xGap,
          height: verticalOverlap,
        })
      }
    }
    if (rowGap >= 1) {
      const sortedY = [...childRects].sort((a, b) => a.top - b.top)
      for (let i = 0; i < sortedY.length - 1; i++) {
        const a = sortedY[i]
        const b = sortedY[i + 1]
        const yGap = b.top - (a.top + a.height)
        if (yGap < 1) continue
        const horizontalOverlap = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
        if (horizontalOverlap <= 0) continue
        rects.push({
          left: Math.max(a.left, b.left),
          top: a.top + a.height,
          width: horizontalOverlap,
          height: yGap,
        })
      }
    }
  } else if (isColumnDirection) {
    // Flex column → gap on Y axis.
    const sorted = [...childRects].sort((a, b) => a.top - b.top)
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i]
      const b = sorted[i + 1]
      const yGap = b.top - (a.top + a.height)
      if (yGap < 1) continue
      rects.push({
        left: Math.min(a.left, b.left),
        top: a.top + a.height,
        width: Math.max(a.width, b.width),
        height: yGap,
      })
    }
  } else {
    // Flex row (default) → gap on X axis.
    const sorted = [...childRects].sort((a, b) => a.left - b.left)
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i]
      const b = sorted[i + 1]
      const xGap = b.left - (a.left + a.width)
      if (xGap < 1) continue
      rects.push({
        left: a.left + a.width,
        top: Math.min(a.top, b.top),
        width: xGap,
        height: Math.max(a.height, b.height),
      })
    }
  }

  return { rects, gap }
}

// -----------------------------------------------------------------------------
// Public API — single element
// -----------------------------------------------------------------------------

/**
 * Compute a complete BandSet for a single element. Pure: same inputs → same
 * outputs. Intended to run inside a RAF tick callback in interactive mode.
 */
export const computeBandSet = (el: HTMLElement): BandSet => {
  const rect = rectFromDom(el)
  const style = window.getComputedStyle(el)

  const padding = readSides(style, 'padding')
  const margin = readSides(style, 'margin')
  const border = readSides(style, 'borderWidth')

  const marginRect: Rect = {
    left: rect.left - margin.left,
    top: rect.top - margin.top,
    width: rect.width + margin.left + margin.right,
    height: rect.height + margin.top + margin.bottom,
  }

  const innerLeft = rect.left + border.left + padding.left
  const innerTop = rect.top + border.top + padding.top
  const innerWidth = Math.max(
    0,
    rect.width - border.left - border.right - padding.left - padding.right
  )
  const innerHeight = Math.max(
    0,
    rect.height - border.top - border.bottom - padding.top - padding.bottom
  )
  const paddingRect: Rect = {
    left: innerLeft,
    top: innerTop,
    width: innerWidth,
    height: innerHeight,
  }

  const { rects: gapRects, gap: gapValue } = detectGapRects(el, style)

  return {
    el,
    rect,
    marginRect,
    borderRect: rect,
    paddingRect,
    margin,
    border,
    padding,
    gapRects,
    gapValue,
  }
}

// -----------------------------------------------------------------------------
// Public API — recursive tree (capture mode)
// -----------------------------------------------------------------------------

/**
 * One-shot recursive walk producing the full BandTree for a captured spec
 * sheet. Run only at capture time — never per-RAF — because it touches every
 * descendant.
 *
 * Inclusion rule per node (root excepted):
 *   - `display: inline` → skip (not a box).
 *   - `rect.width < minSize` or `rect.height < minSize` → skip (no room for labels).
 *   - No padding AND no border → skip (nothing to show).
 *   - `depth > maxDepth` → skip.
 *
 * Root is always included as depth 0 even when it has no padding/border,
 * because the caller explicitly nominated it as the spec target.
 */
export const buildBandTree = (
  root: HTMLElement,
  opts: BuildBandTreeOpts = {}
): BandTreeNode => {
  const maxDepth = opts.maxDepth ?? 4
  const minSize = opts.minSize ?? 24

  const walk = (el: HTMLElement, depth: number): BandTreeNode | null => {
    if (depth > maxDepth) return null

    const bandSet = computeBandSet(el)
    const style = window.getComputedStyle(el)

    if (depth > 0) {
      if (!isMeasurable(el, style, bandSet.rect, minSize)) return null
      if (!hasSpec(bandSet.padding, bandSet.border)) return null
    }

    const children: BandTreeNode[] = []
    for (const child of Array.from(el.children)) {
      if (!(isHtmlElement(child))) continue
      const node = walk(child, depth + 1)
      if (node) children.push(node)
    }

    return { bandSet, depth, children }
  }

  const tree = walk(root, 0)
  // Root always rendered — even if computeBandSet falls outside isMeasurable
  // (e.g. portal placeholder). Fall through with an empty-children node.
  if (tree) return tree
  return { bandSet: computeBandSet(root), depth: 0, children: [] }
}
