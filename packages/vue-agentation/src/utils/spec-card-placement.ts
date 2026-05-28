// =============================================================================
// Spec-card placement — viewport-aware geometry for HandoffInspectOverlay.
//
// Pure function: given the locked element rect, viewport size, and the card's
// measured natural size, returns absolute `left`/`top` plus `maxHeight` to
// apply in `position: fixed`. Called from inside a `computed` so it re-runs
// whenever any input changes (locked rect via rAF tracker, card size via
// ResizeObserver, viewport via resize listener).
//
// Placement rules:
//   - Prefer right of element; flip to left when right doesn't fit; clamp
//     horizontally when neither side fits cleanly.
//   - Prefer top-aligned with element; flip to bottom-aligned when card
//     would extend past viewport bottom; clamp vertically against measured
//     card height (not an arbitrary constant).
//   - When the chosen rect would overlap the element AND there's room above
//     or below, switch to above/below placement so the card doesn't cover
//     what the designer is inspecting.
// =============================================================================

export type PlacementRect = { left: number; top: number; width: number; height: number }
export type PlacementSize = { width: number; height: number }
export type Placement = {
  left: number
  top: number
  width: number
  maxHeight: number
  /** Which side of the element the card landed on — useful for future tail/arrow styling. */
  side: 'right' | 'left' | 'below' | 'above' | 'overlay'
}

export type PlacementOptions = {
  /** Pixel offset between the element and the card. Defaults to 12. */
  offset?: number
  /** Min padding from viewport edges. Defaults to 8. */
  padding?: number
}

export function computeSpecCardPlacement(
  rect: PlacementRect,
  viewport: { width: number; height: number },
  cardSize: PlacementSize,
  opts: PlacementOptions = {},
): Placement {
  const offset = opts.offset ?? 12
  const pad = opts.padding ?? 8
  const cardW = cardSize.width
  // Cap the card height against viewport so we never overflow vertically —
  // inner content scrolls via the card's overflow-y: auto.
  const maxCardH = Math.max(120, viewport.height - 2 * pad)
  const cardH = Math.min(cardSize.height, maxCardH)

  // ── Horizontal ────────────────────────────────────────────────────────
  let left: number
  let side: Placement['side']
  const rightRoom = viewport.width - (rect.left + rect.width) - offset - pad
  const leftRoom = rect.left - offset - pad
  if (rightRoom >= cardW) {
    left = rect.left + rect.width + offset
    side = 'right'
  } else if (leftRoom >= cardW) {
    left = rect.left - cardW - offset
    side = 'left'
  } else {
    // Neither side fits cleanly — pick the larger side and clamp.
    if (rightRoom >= leftRoom) {
      left = Math.min(rect.left + rect.width + offset, viewport.width - cardW - pad)
      side = 'right'
    } else {
      left = Math.max(pad, rect.left - cardW - offset)
      side = 'left'
    }
  }
  left = Math.max(pad, Math.min(left, viewport.width - cardW - pad))

  // ── Vertical ──────────────────────────────────────────────────────────
  // Prefer top-aligned with element top. If the card would extend past
  // viewport bottom, flip to bottom-aligned with element bottom; if that
  // also doesn't fit, clamp top so the card stays on-screen.
  let top = rect.top
  if (top + cardH > viewport.height - pad) {
    const alt = rect.top + rect.height - cardH
    top = alt >= pad ? alt : pad
  }
  top = Math.max(pad, Math.min(top, viewport.height - cardH - pad))

  // If the chosen rect actually overlaps the element AND there's room
  // above/below, switch to above/below placement so the card doesn't
  // cover what the designer is inspecting.
  const overlapsHorizontally = left < rect.left + rect.width && left + cardW > rect.left
  const overlapsVertically = top < rect.top + rect.height && top + cardH > rect.top
  if (overlapsHorizontally && overlapsVertically) {
    const belowRoom = viewport.height - (rect.top + rect.height) - offset - pad
    const aboveRoom = rect.top - offset - pad
    if (belowRoom >= cardH) {
      top = rect.top + rect.height + offset
      left = Math.max(pad, Math.min(rect.left, viewport.width - cardW - pad))
      side = 'below'
    } else if (aboveRoom >= cardH) {
      top = rect.top - cardH - offset
      left = Math.max(pad, Math.min(rect.left, viewport.width - cardW - pad))
      side = 'above'
    } else {
      side = 'overlay'
    }
  }

  return { left, top, width: cardW, maxHeight: cardH, side }
}
