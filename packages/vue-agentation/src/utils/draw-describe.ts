// =============================================================================
// Describe drawn marks as text
// =============================================================================
//
// Turns a freehand stroke into a gesture (circle, box, underline, arrow,
// drawing) and writes one line naming the page elements under it. Moved out
// of use-orchestrator-actions.ts copyOutput so Draw mode's list of marks
// reuses the same wording. Element lookup is passed in, so this stays pure.
//

export type DescribePoint = { x: number; y: number }

export type StrokeGesture = 'circle' | 'box' | 'underline' | 'arrow' | 'drawing'

export type StrokeBounds = { minX: number; minY: number; maxX: number; maxY: number }

export function strokeBounds(points: DescribePoint[]): StrokeBounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y)
  }
  return { minX, minY, maxX, maxY }
}

/** Classify a freehand stroke by its shape. */
export function classifyStroke(points: DescribePoint[]): StrokeGesture {
  const { minX, minY, maxX, maxY } = strokeBounds(points)
  const bboxW = maxX - minX, bboxH = maxY - minY
  const bboxDiag = Math.hypot(bboxW, bboxH)
  const start = points[0]
  const end = points[points.length - 1]
  const startEndDist = Math.hypot(end.x - start.x, end.y - start.y)
  const closedLoop = startEndDist < bboxDiag * 0.35
  const aspectRatio = bboxW / Math.max(bboxH, 1)

  if (closedLoop && bboxDiag > 20) {
    const edgeThreshold = Math.max(bboxW, bboxH) * 0.15
    let edgePoints = 0
    for (const p of points) {
      const nearLeft = p.x - minX < edgeThreshold
      const nearRight = maxX - p.x < edgeThreshold
      const nearTop = p.y - minY < edgeThreshold
      const nearBottom = maxY - p.y < edgeThreshold
      if ((nearLeft || nearRight) && (nearTop || nearBottom)) edgePoints++
    }
    return edgePoints > points.length * 0.15 ? 'box' : 'circle'
  }
  if (aspectRatio > 3 && bboxH < 40) return 'underline'
  if (startEndDist > bboxDiag * 0.5) return 'arrow'
  return 'drawing'
}

/** Start, end and up to `count` evenly spaced points between, for hit-testing. */
export function samplePoints(points: DescribePoint[], count = 10): DescribePoint[] {
  if (points.length === 0) return []
  const start = points[0]
  const end = points[points.length - 1]
  const step = Math.max(1, Math.floor(points.length / Math.min(count, points.length)))
  const out = [start]
  for (let i = step; i < points.length - 1; i += step) out.push(points[i])
  if (points.length > 1) out.push(end)
  return out
}

/** Distinct element names under the given points, in order of first hit. */
export function namesAtPoints(points: DescribePoint[], nameAt: (x: number, y: number) => string | null): string[] {
  const names: string[] = []
  for (const p of points) {
    const name = nameAt(p.x, p.y)
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

function regionOf(b: StrokeBounds): string {
  return `${Math.round(b.minX)},${Math.round(b.minY)} → ${Math.round(b.maxX)},${Math.round(b.maxY)}`
}

/**
 * One line for a gesture. `start`/`end` are used for arrows, `bounds` for the
 * region. Wording matches what copyOutput produced for freehand strokes.
 */
export function describeGesture(
  gesture: StrokeGesture,
  names: string[],
  bounds: StrokeBounds,
  start: DescribePoint,
  end: DescribePoint,
): string {
  const region = regionOf(bounds)
  if ((gesture === 'circle' || gesture === 'box') && names.length > 0) {
    const verb = gesture === 'box' ? 'Boxed' : 'Circled'
    return `${verb} **${names[0]}**${names.length > 1 ? ` (and ${names.slice(1).join(', ')})` : ''} (region: ${region})`
  }
  if (gesture === 'underline' && names.length > 0) return `Underlined **${names[0]}** (${region})`
  if (gesture === 'arrow' && names.length >= 2) {
    return `Arrow from **${names[0]}** to **${names[names.length - 1]}** (${Math.round(start.x)},${Math.round(start.y)} → ${Math.round(end.x)},${Math.round(end.y)})`
  }
  if (names.length > 0) return `${gesture === 'arrow' ? 'Arrow' : 'Drawing'} near **${names.join('**, **')}** (region: ${region})`
  return `Drawing at ${region}`
}

/** Describe a freehand stroke given in viewport px. */
export function describeStroke(points: DescribePoint[], nameAt: (x: number, y: number) => string | null): string | null {
  if (points.length < 2) return null
  const gesture = classifyStroke(points)
  const names = namesAtPoints(samplePoints(points), nameAt)
  return describeGesture(gesture, names, strokeBounds(points), points[0], points[points.length - 1])
}
