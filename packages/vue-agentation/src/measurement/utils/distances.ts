// =============================================================================
// Distance Calculation — Between measurements and guides
// =============================================================================

import type { Rect, Measurement, Guide, Distance } from '../types'
import { rectEdges, rectCenter } from './geometry'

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
      // Horizontal distance from nearest edge to vertical guide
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
      // Vertical distance from nearest edge to horizontal guide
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

  // Horizontal distance (if not overlapping on X)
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

  // Vertical distance (if not overlapping on Y)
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
