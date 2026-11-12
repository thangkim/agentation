// =============================================================================
// Distance Calculation — Ported from mesurer (REPLACES old distances.ts)
// =============================================================================

import { clamp, denormalizeRect, getViewportSize, normalizeRect, rectEdges, rectCenter } from './geometry'
import { createId } from './helpers'
import type { DistanceOverlay, Rect, Measurement, Guide, Distance } from '../types'
import { getTopRect, isInPage } from '../../utils/frame-pierce'

// =============================================================================
// New mesurer-style distance overlay (for alt+hover distances)
// =============================================================================

export const getDistanceOverlay = (
  rectA: Rect,
  rectB: Rect,
  elementRefA?: HTMLElement | null,
  elementRefB?: HTMLElement | null
): DistanceOverlay => {
  const viewport = getViewportSize()
  const normalizedRectA = normalizeRect(rectA, viewport)
  const normalizedRectB = normalizeRect(rectB, viewport)
  const rightA = rectA.left + rectA.width
  const bottomA = rectA.top + rectA.height
  const rightB = rectB.left + rectB.width
  const bottomB = rectB.top + rectB.height
  const centerAX = rectA.left + rectA.width / 2
  const centerAY = rectA.top + rectA.height / 2

  let horizontal: DistanceOverlay['horizontal'] = null
  let vertical: DistanceOverlay['vertical'] = null
  const connectors: DistanceOverlay['connectors'] = []

  const separatedX = rightA <= rectB.left || rightB <= rectA.left
  const separatedY = bottomA <= rectB.top || bottomB <= rectA.top

  if (separatedX) {
    const aIsLeft = rightA <= rectB.left
    const x1 = aIsLeft ? rightA : rightB
    const x2 = aIsLeft ? rectB.left : rectA.left
    const y = centerAY
    horizontal = { x1, x2, y, value: Math.abs(x2 - x1) }

    const edgeBX = aIsLeft ? rectB.left : rightB
    if (y < rectB.top) {
      connectors.push({ x1: edgeBX, y1: y, x2: edgeBX, y2: rectB.top })
    } else if (y > bottomB) {
      connectors.push({ x1: edgeBX, y1: y, x2: edgeBX, y2: bottomB })
    }
  }

  if (separatedY) {
    const aIsTop = bottomA <= rectB.top
    const y1 = aIsTop ? bottomA : bottomB
    const y2 = aIsTop ? rectB.top : rectA.top
    const x = centerAX
    vertical = { y1, y2, x, value: Math.abs(y2 - y1) }

    const edgeBY = aIsTop ? rectB.top : bottomB
    if (x < rectB.left) {
      connectors.push({ x1: x, y1: edgeBY, x2: rectB.left, y2: edgeBY })
    } else if (x > rightB) {
      connectors.push({ x1: x, y1: edgeBY, x2: rightB, y2: edgeBY })
    }
  }

  const normalizedConnectors = connectors
    .map((segment) => ({
      x1: clamp(segment.x1, 0, window.innerWidth),
      y1: clamp(segment.y1, 0, window.innerHeight),
      x2: clamp(segment.x2, 0, window.innerWidth),
      y2: clamp(segment.y2, 0, window.innerHeight),
    }))
    .filter(
      (segment) =>
        Math.abs(segment.x1 - segment.x2) > 0.5 ||
        Math.abs(segment.y1 - segment.y2) > 0.5
    )

  return {
    id: createId(),
    rectA,
    rectB,
    normalizedRectA,
    normalizedRectB,
    elementRefA,
    elementRefB,
    horizontal,
    vertical,
    connectors: normalizedConnectors,
  }
}

export const updateDistanceForResize = (
  distance: DistanceOverlay,
  viewport = getViewportSize()
): DistanceOverlay => {
  const normalizedRectA =
    distance.normalizedRectA ?? normalizeRect(distance.rectA)
  const normalizedRectB =
    distance.normalizedRectB ?? normalizeRect(distance.rectB)

  let rectA = distance.rectA
  let rectB = distance.rectB

  if (distance.elementRefA && isInPage(distance.elementRefA)) {
    rectA = getTopRect(distance.elementRefA)
  } else {
    rectA = denormalizeRect(normalizedRectA, viewport)
  }

  if (distance.elementRefB && isInPage(distance.elementRefB)) {
    rectB = getTopRect(distance.elementRefB)
  } else {
    rectB = denormalizeRect(normalizedRectB, viewport)
  }

  const updated = getDistanceOverlay(
    rectA,
    rectB,
    distance.elementRefA,
    distance.elementRefB
  )

  return {
    ...updated,
    id: distance.id,
  }
}

// =============================================================================
// Legacy distance calculation (for backwards compatibility with export format)
// =============================================================================

/** Calculate distances between a measurement and all guides */
export function calculateDistancesToGuides(
  measurement: Measurement,
  guides: Guide[],
): Distance[] {
  const distances: Distance[] = []
  const edges = rectEdges(measurement.rect)
  const center = rectCenter(measurement.rect)

  for (const guide of guides) {
    if (guide.orientation === 'vertical') {
      const leftDist = Math.abs(edges.left - guide.position)
      const rightDist = Math.abs(edges.right - guide.position)
      const nearestEdge = leftDist < rightDist ? edges.left : edges.right
      const distance = Math.abs(nearestEdge - guide.position)

      if (distance > 0) {
        const x1 = Math.min(nearestEdge, guide.position)
        const x2 = Math.max(nearestEdge, guide.position)
        distances.push({
          id: `${measurement.id}-${guide.id}-x`,
          fromId: measurement.id,
          toId: guide.id,
          distance: Math.round(distance),
          axis: 'x',
          line: { x1, y1: center.y, x2, y2: center.y },
        })
      }
    } else {
      const topDist = Math.abs(edges.top - guide.position)
      const bottomDist = Math.abs(edges.bottom - guide.position)
      const nearestEdge = topDist < bottomDist ? edges.top : edges.bottom
      const distance = Math.abs(nearestEdge - guide.position)

      if (distance > 0) {
        const y1 = Math.min(nearestEdge, guide.position)
        const y2 = Math.max(nearestEdge, guide.position)
        distances.push({
          id: `${measurement.id}-${guide.id}-y`,
          fromId: measurement.id,
          toId: guide.id,
          distance: Math.round(distance),
          axis: 'y',
          line: { x1: center.x, y1, x2: center.x, y2 },
        })
      }
    }
  }

  return distances
}

/** Calculate distance between two measurements (nearest edges) */
export function calculateDistanceBetween(a: Measurement, b: Measurement): Distance[] {
  const distances: Distance[] = []
  const ae = rectEdges(a.rect)
  const be = rectEdges(b.rect)
  const ac = rectCenter(a.rect)
  const bc = rectCenter(b.rect)

  if (ae.right <= be.left || be.right <= ae.left) {
    const x1 = ae.right <= be.left ? ae.right : be.right
    const x2 = ae.right <= be.left ? be.left : ae.left
    const midY = (ac.y + bc.y) / 2
    distances.push({
      id: `${a.id}-${b.id}-x`,
      fromId: a.id,
      toId: b.id,
      distance: Math.round(Math.abs(x2 - x1)),
      axis: 'x',
      line: { x1: Math.min(x1, x2), y1: midY, x2: Math.max(x1, x2), y2: midY },
    })
  }

  if (ae.bottom <= be.top || be.bottom <= ae.top) {
    const y1 = ae.bottom <= be.top ? ae.bottom : be.bottom
    const y2 = ae.bottom <= be.top ? be.top : ae.top
    const midX = (ac.x + bc.x) / 2
    distances.push({
      id: `${a.id}-${b.id}-y`,
      fromId: a.id,
      toId: b.id,
      distance: Math.round(Math.abs(y2 - y1)),
      axis: 'y',
      line: { x1: midX, y1: Math.min(y1, y2), x2: midX, y2: Math.max(y1, y2) },
    })
  }

  return distances
}
