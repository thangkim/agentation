// =============================================================================
// Draw mode — pure geometry helpers (no DOM)
// =============================================================================
//
// Every box is the UNROTATED layer box in scene px; rotation is clockwise
// degrees about the box centre (see types.ts). "Local" points are relative to
// the box's top-left corner in that unrotated frame.
//

import type { Box, DrawLayer, Point } from './types'

/** Text: line height as a multiple of the font size. */
export const TEXT_LINE_HEIGHT = 1.25
export const TEXT_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
export const MIN_FONT_SIZE = 4
export const MAX_FONT_SIZE = 512

/** Transform handles, screen px. */
export const HANDLE_SIZE = 8
export const HANDLE_HIT = 6
/** Screen px around each corner, outside the box, where the pointer rotates. */
export const ROTATE_CORNER_ZONE = 18
export const ROTATE_HANDLE_OFFSET = 20
/** Edge handles hide when that side is shorter than this on screen. */
export const EDGE_HANDLE_MIN_SIDE = 24

// -----------------------------------------------------------------------------
// Points, angles, boxes
// -----------------------------------------------------------------------------

const RAD = Math.PI / 180

export function rotatePoint(p: Point, c: Point, deg: number): Point {
  if (!deg) return { x: p.x, y: p.y }
  const r = deg * RAD
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  const dx = p.x - c.x
  const dy = p.y - c.y
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos }
}

export function boxCenter(b: Box): Point {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Normalise degrees to (-180, 180]. */
export function normalizeDeg(deg: number): number {
  let d = deg % 360
  if (d > 180) d -= 360
  if (d <= -180) d += 360
  return d === 0 ? 0 : d
}

export function snapAngle(deg: number, step: number): number {
  return normalizeDeg(Math.round(deg / step) * step)
}

export function angleDeg(from: Point, to: Point): number {
  return Math.atan2(to.y - from.y, to.x - from.x) / RAD
}

/** Scene point → local point of a rotated box. */
export function toLocal(p: Point, box: Box, rotation: number): Point {
  const q = rotatePoint(p, boxCenter(box), -rotation)
  return { x: q.x - box.x, y: q.y - box.y }
}

/** Local point of a rotated box → scene point. */
export function fromLocal(q: Point, box: Box, rotation: number): Point {
  return rotatePoint({ x: box.x + q.x, y: box.y + q.y }, boxCenter(box), rotation)
}

/** The four corners in scene px: nw, ne, se, sw. */
export function boxCorners(box: Box, rotation: number): Point[] {
  return [
    { x: 0, y: 0 },
    { x: box.width, y: 0 },
    { x: box.width, y: box.height },
    { x: 0, y: box.height },
  ].map(q => fromLocal(q, box, rotation))
}

export function pointsBounds(points: Point[]): Box {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Axis-aligned bounds of a rotated box. */
export function rotatedBounds(box: Box, rotation: number): Box {
  if (!rotation) return { ...box }
  return pointsBounds(boxCorners(box, rotation))
}

export function unionBounds(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null
  return pointsBounds(boxes.flatMap(b => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]))
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
}

/** Normalised box spanning two points. */
export function boxFromPoints(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

export function pointInRotatedBox(p: Point, box: Box, rotation: number, tol = 0): boolean {
  const q = toLocal(p, box, rotation)
  return q.x >= -tol && q.y >= -tol && q.x <= box.width + tol && q.y <= box.height + tol
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function distToPolyline(p: Point, points: Point[]): number {
  if (points.length === 0) return Infinity
  if (points.length === 1) return Math.hypot(p.x - points[0].x, p.y - points[0].y)
  let d = Infinity
  for (let i = 1; i < points.length; i++) d = Math.min(d, distToSegment(p, points[i - 1], points[i]))
  return d
}

// -----------------------------------------------------------------------------
// Drawing constraints
// -----------------------------------------------------------------------------

/** Shift on line/arrow: snap the end to the nearest 45° from the start, keeping length. */
export function snapLineEnd(start: Point, end: Point): Point {
  const len = Math.hypot(end.x - start.x, end.y - start.y)
  const a = Math.round(angleDeg(start, end) / 45) * 45 * RAD
  return { x: start.x + Math.cos(a) * len, y: start.y + Math.sin(a) * len }
}

/** Shift on rect/ellipse: make the end give a square, keeping the drag direction. */
export function squareEnd(start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  return { x: start.x + (dx < 0 ? -side : side), y: start.y + (dy < 0 ? -side : side) }
}

/** Box for a rect/ellipse drag. Alt draws from the start point as the centre. */
export function dragBox(start: Point, end: Point, square: boolean, fromCenter: boolean): Box {
  const e = square ? squareEnd(start, end) : end
  if (!fromCenter) return boxFromPoints(start, e)
  return boxFromPoints({ x: 2 * start.x - e.x, y: 2 * start.y - e.y }, e)
}

/** Scene points → box plus local points (the box is their bounds). */
export function localizePoints(scenePoints: Point[]): Box & { points: Point[] } {
  const b = pointsBounds(scenePoints)
  return { ...b, points: scenePoints.map(p => ({ x: p.x - b.x, y: p.y - b.y })) }
}

// -----------------------------------------------------------------------------
// Pen smoothing
// -----------------------------------------------------------------------------

/** Chaikin corner cutting, endpoints kept. */
export function chaikin(points: Point[], iterations = 2): Point[] {
  let pts = points
  for (let k = 0; k < iterations; k++) {
    if (pts.length < 3) return pts
    const next: Point[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y })
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
    }
    next.push(pts[pts.length - 1])
    pts = next
  }
  return pts
}

/** Drop points closer than `minDist` to the previous kept one (the last point is always kept). */
export function thinPoints(points: Point[], minDist: number): Point[] {
  if (points.length < 3) return points.slice()
  const out = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1]
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) >= minDist) out.push(points[i])
  }
  out.push(points[points.length - 1])
  return out
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** SVG path through points: quadratic curves between midpoints. A single point draws a dot. */
export function smoothPath(points: Point[]): string {
  if (points.length === 0) return ''
  const p0 = points[0]
  if (points.length === 1) return `M${r2(p0.x)} ${r2(p0.y)}L${r2(p0.x)} ${r2(p0.y)}`
  if (points.length === 2) return `M${r2(p0.x)} ${r2(p0.y)}L${r2(points[1].x)} ${r2(points[1].y)}`
  let d = `M${r2(p0.x)} ${r2(p0.y)}`
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]
    const n = points[i + 1]
    d += `Q${r2(p.x)} ${r2(p.y)} ${r2((p.x + n.x) / 2)} ${r2((p.y + n.y) / 2)}`
  }
  const last = points[points.length - 1]
  return `${d}L${r2(last.x)} ${r2(last.y)}`
}

// -----------------------------------------------------------------------------
// Curves through line and arrow points
// -----------------------------------------------------------------------------

/** One cubic Bézier: start, two control points, end. */
export type Bezier = [Point, Point, Point, Point]

const lerpPoint = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/**
 * Cubic segments that pass through every point (Catmull-Rom). Two points give
 * one straight segment; three or more give a smooth curve. The two phantom end
 * points extrapolate the curvature, so three points make a plain arc.
 */
export function curveSegments(points: Point[]): Bezier[] {
  const n = points.length
  if (n < 2) return []
  if (n === 2) return [[points[0], lerpPoint(points[0], points[1], 1 / 3), lerpPoint(points[0], points[1], 2 / 3), points[1]]]
  const phantom = (a: Point, b: Point, c: Point): Point => ({ x: 3 * a.x - 3 * b.x + c.x, y: 3 * a.y - 3 * b.y + c.y })
  const ext = [phantom(points[0], points[1], points[2]), ...points, phantom(points[n - 1], points[n - 2], points[n - 3])]
  const out: Bezier[] = []
  for (let i = 0; i < n - 1; i++) {
    const [p0, p1, p2, p3] = [ext[i], ext[i + 1], ext[i + 2], ext[i + 3]]
    out.push([
      p1,
      { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      p2,
    ])
  }
  return out
}

export function bezierAt(b: Bezier, t: number): Point {
  const u = 1 - t
  const [w0, w1, w2, w3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return {
    x: w0 * b[0].x + w1 * b[1].x + w2 * b[2].x + w3 * b[3].x,
    y: w0 * b[0].y + w1 * b[1].y + w2 * b[2].y + w3 * b[3].y,
  }
}

/** The part of `b` from its start to parameter `t`. */
function bezierHead(b: Bezier, t: number): Bezier {
  const p01 = lerpPoint(b[0], b[1], t)
  const p12 = lerpPoint(b[1], b[2], t)
  const p23 = lerpPoint(b[2], b[3], t)
  const p012 = lerpPoint(p01, p12, t)
  const p123 = lerpPoint(p12, p23, t)
  return [b[0], p01, p012, lerpPoint(p012, p123, t)]
}

/** `b` cut short so it ends about `back` before its real end (straight-line distance). */
function trimBezierEnd(b: Bezier, back: number): Bezier {
  const end = b[3]
  if (back <= 0) return b
  if (Math.hypot(b[0].x - end.x, b[0].y - end.y) <= back) return bezierHead(b, 0)
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const p = bezierAt(b, mid)
    if (Math.hypot(p.x - end.x, p.y - end.y) > back) lo = mid
    else hi = mid
  }
  return bezierHead(b, lo)
}

function bezierPath(segments: Bezier[]): string {
  if (segments.length === 0) return ''
  const a = segments[0][0]
  let d = `M${r2(a.x)} ${r2(a.y)}`
  for (const [, c1, c2, e] of segments) d += `C${r2(c1.x)} ${r2(c1.y)} ${r2(c2.x)} ${r2(c2.y)} ${r2(e.x)} ${r2(e.y)}`
  return d
}

/** SVG path through a line's points. */
export function curvePath(points: Point[]): string {
  return bezierPath(curveSegments(points))
}

/** Points along the curve, for hit testing and for describing it. */
export function sampleCurve(points: Point[], perSegment = 16): Point[] {
  const segs = curveSegments(points)
  if (segs.length === 0) return points.slice()
  const out: Point[] = [segs[0][0]]
  for (const seg of segs) for (let i = 1; i <= perSegment; i++) out.push(bezierAt(seg, i / perSegment))
  return out
}

/** The point halfway along each segment, on the curve: where the "add a point" dots sit. */
export function curveMidpoints(points: Point[]): Point[] {
  return curveSegments(points).map(seg => bezierAt(seg, 0.5))
}

/**
 * Local points changed (moved, added or removed) in the frame of a layer's
 * current box. Returns the new box and points. The points are bounds-fitted
 * again, and the box is placed so that every point stays where it is on screen
 * even when the layer is rotated.
 */
export function refitLinePoints(box: Box, rotation: number, local: Point[]): Box & { points: Point[] } {
  const loc = localizePoints(local.map(p => ({ x: box.x + p.x, y: box.y + p.y })))
  const c = rotatePoint(boxCenter(loc), boxCenter(box), rotation)
  return { x: c.x - loc.width / 2, y: c.y - loc.height / 2, width: loc.width, height: loc.height, points: loc.points }
}

// -----------------------------------------------------------------------------
// Arrow head
// -----------------------------------------------------------------------------

/**
 * Filled triangle at `end`, sized from the stroke width. The shaft stops inside
 * the head. `start` gives the direction and the room the head may take.
 */
export function arrowGeometry(start: Point, end: Point, strokeWidth: number): { shaftEnd: Point; head: [Point, Point, Point] } {
  const len = Math.hypot(end.x - start.x, end.y - start.y)
  const headLen = Math.min(Math.max(10, strokeWidth * 3.5), len)
  const halfWidth = headLen * 0.5
  const ux = len === 0 ? 1 : (end.x - start.x) / len
  const uy = len === 0 ? 0 : (end.y - start.y) / len
  const base = { x: end.x - ux * headLen, y: end.y - uy * headLen }
  const shaftBack = Math.min(headLen * 0.6, len)
  return {
    shaftEnd: { x: end.x - ux * shaftBack, y: end.y - uy * shaftBack },
    head: [
      { x: end.x, y: end.y },
      { x: base.x - uy * halfWidth, y: base.y + ux * halfWidth },
      { x: base.x + uy * halfWidth, y: base.y - ux * halfWidth },
    ],
  }
}

/**
 * Shaft path and head of an arrow through `points`. The head points along the
 * curve's tangent at the end; the shaft is cut short so it stays inside the head.
 */
export function arrowShape(points: Point[], strokeWidth: number): { d: string; head: [Point, Point, Point] } {
  const segs = curveSegments(points)
  if (segs.length === 0) return { d: '', head: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }] }
  const last = segs[segs.length - 1]
  const end = last[3]
  const chord = Math.hypot(end.x - last[0].x, end.y - last[0].y)
  // Tangent at the end: from the last control point, or further back when they coincide.
  const from = [last[2], last[1], last[0]].find(c => Math.hypot(end.x - c.x, end.y - c.y) > 1e-6) ?? last[0]
  const tlen = Math.hypot(end.x - from.x, end.y - from.y)
  const virtualStart = tlen === 0 ? from : { x: end.x - ((end.x - from.x) / tlen) * chord, y: end.y - ((end.y - from.y) / tlen) * chord }
  const g = arrowGeometry(virtualStart, end, strokeWidth)
  const back = Math.hypot(end.x - g.shaftEnd.x, end.y - g.shaftEnd.y)
  return { d: bezierPath([...segs.slice(0, -1), trimBezierEnd(last, back)]), head: g.head }
}

// -----------------------------------------------------------------------------
// Hit testing
// -----------------------------------------------------------------------------

/**
 * Is `p` (scene px) on the layer? `tol` is the scene-px tolerance for strokes
 * (4 screen px / zoom). Filled and unfilled rect/ellipse hit by area.
 */
export function hitLayer(layer: DrawLayer, p: Point, tol: number): boolean {
  const q = toLocal(p, layer, layer.rotation)
  const { width: w, height: h } = layer
  switch (layer.type) {
    case 'image':
    case 'text':
    case 'rect':
      return q.x >= -tol && q.y >= -tol && q.x <= w + tol && q.y <= h + tol
    case 'ellipse': {
      const rx = w / 2 + tol
      const ry = h / 2 + tol
      const dx = q.x - w / 2
      const dy = q.y - h / 2
      return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1
    }
    case 'line':
    case 'arrow':
      return distToPolyline(q, sampleCurve(layer.points)) <= Math.max(layer.style.strokeWidth / 2, tol)
    case 'pen':
      return distToPolyline(q, layer.points) <= Math.max(layer.style.strokeWidth / 2, tol)
  }
}

// -----------------------------------------------------------------------------
// Transform handles
// -----------------------------------------------------------------------------

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type TransformHandle = ResizeHandle | 'rotate'

/** Direction of each handle from the centre: -1, 0 or 1 on each axis. */
export const HANDLE_DIR: Record<ResizeHandle, { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }> = {
  nw: { hx: -1, hy: -1 },
  n: { hx: 0, hy: -1 },
  ne: { hx: 1, hy: -1 },
  e: { hx: 1, hy: 0 },
  se: { hx: 1, hy: 1 },
  s: { hx: 0, hy: 1 },
  sw: { hx: -1, hy: 1 },
  w: { hx: -1, hy: 0 },
}

const CORNERS: ResizeHandle[] = ['nw', 'ne', 'se', 'sw']

/**
 * Handles shown for a box at `zoom`: text gets corners only; others get
 * corners plus edges where the side is long enough on screen. Corners first,
 * so they win hit tests on small boxes.
 */
export function visibleHandles(box: Box, zoom: number, text: boolean): ResizeHandle[] {
  if (text) return CORNERS
  const out = [...CORNERS]
  if (box.width * zoom >= EDGE_HANDLE_MIN_SIDE) out.push('n', 's')
  if (box.height * zoom >= EDGE_HANDLE_MIN_SIDE) out.push('e', 'w')
  return out
}

/** Local position of a resize handle. */
export function handleLocal(box: Box, h: ResizeHandle): Point {
  const { hx, hy } = HANDLE_DIR[h]
  return { x: (box.width / 2) * (1 + hx), y: (box.height / 2) * (1 + hy) }
}

/** Which handle (if any) is under `p`. Sizes are screen px, converted with `zoom`. */
export function hitHandle(p: Point, box: Box, rotation: number, zoom: number, text: boolean): TransformHandle | null {
  const r = HANDLE_HIT / zoom
  const rotateAt = fromLocal({ x: box.width / 2, y: -ROTATE_HANDLE_OFFSET / zoom }, box, rotation)
  if (Math.hypot(p.x - rotateAt.x, p.y - rotateAt.y) <= r + 2 / zoom) return 'rotate'
  for (const h of visibleHandles(box, zoom, text)) {
    const at = fromLocal(handleLocal(box, h), box, rotation)
    if (Math.abs(p.x - at.x) <= r && Math.abs(p.y - at.y) <= r) return h
  }
  // Just outside a corner, as in Figma: the resize handle above wins on the corner itself
  const q = toLocal(p, box, rotation)
  const outside = q.x < 0 || q.y < 0 || q.x > box.width || q.y > box.height
  if (outside) {
    const zone = ROTATE_CORNER_ZONE / zoom
    for (const h of CORNERS) {
      const c = handleLocal(box, h)
      if (Math.hypot(q.x - c.x, q.y - c.y) <= zone) return 'rotate'
    }
  }
  return null
}

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']

const ROTATE_CURSOR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
  '<g stroke="#fff" stroke-width="4.5"><path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4.5v3.75h-3.75"/></g>' +
  '<g stroke="#111" stroke-width="2"><path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4.5v3.75h-3.75"/></g></svg>'

/** Clockwise arrow ⟳ for the rotate handle: dark stroke with a white halo so it reads on any screenshot. */
export const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(ROTATE_CURSOR_SVG)}") 12 12, alias`

/** Resize cursor for a handle on a box rotated by `rotation`. */
export function handleCursor(h: TransformHandle, rotation: number): string {
  if (h === 'rotate') return ROTATE_CURSOR
  const { hx, hy } = HANDLE_DIR[h]
  const a = Math.atan2(hy, hx) / RAD + rotation
  const i = Math.round((((a % 180) + 180) % 180) / 45) % 4
  return RESIZE_CURSORS[i]
}

// -----------------------------------------------------------------------------
// Resize
// -----------------------------------------------------------------------------

/**
 * Place a box given in the local frame of `box0` (same rotation, pivot at
 * box0's centre) back in scene px. Used whenever a rotated box changes size.
 */
export function placeFromLocal(box0: Box, rotation: number, local: Box): Box {
  const c0 = boxCenter(box0)
  const lc = { x: local.x + local.width / 2 - box0.width / 2, y: local.y + local.height / 2 - box0.height / 2 }
  const c = rotatePoint({ x: c0.x + lc.x, y: c0.y + lc.y }, c0, rotation)
  return { x: c.x - local.width / 2, y: c.y - local.height / 2, width: local.width, height: local.height }
}

/**
 * Resize keeping the anchor at relative position (ax, ay) of the box fixed
 * (0 = left/top, 1 = right/bottom, 0.5 = centre). For text that regrows.
 */
export function resizeAnchored(box0: Box, rotation: number, width: number, height: number, ax = 0, ay = 0): Box {
  const local = { x: ax * box0.width - ax * width, y: ay * box0.height - ay * height, width, height }
  return placeFromLocal(box0, rotation, local)
}

export type ResizeResult = {
  box: Box
  /** Scale of the content (always ≥ 0). 1 on an axis whose original size is 0. */
  sx: number
  sy: number
  /** The drag crossed the anchor: content mirrors on that axis. */
  flipX: boolean
  flipY: boolean
}

/**
 * Resize by dragging handle `h` to scene point `p`. `keepRatio` (Shift) keeps
 * the proportions; `fromCenter` (Alt) resizes about the centre. An axis whose
 * original size is 0 (a flat line) stays 0.
 */
export function resizeBox(box0: Box, rotation: number, h: ResizeHandle, p: Point, keepRatio: boolean, fromCenter: boolean): ResizeResult {
  const { hx, hy } = HANDLE_DIR[h]
  const w0 = box0.width
  const h0 = box0.height
  const q = toLocal(p, box0, rotation)

  // Anchor per axis, and the signed extent from it along the handle's direction.
  const ax = fromCenter ? w0 / 2 : hx === 1 ? 0 : w0
  const ay = fromCenter ? h0 / 2 : hy === 1 ? 0 : h0
  let dx = hx === 0 ? 0 : (q.x - ax) * hx
  let dy = hy === 0 ? 0 : (q.y - ay) * hy
  const fullX = fromCenter ? w0 / 2 : w0
  const fullY = fromCenter ? h0 / 2 : h0

  let sx = hx === 0 ? 1 : fullX > 0 ? dx / fullX : 1
  let sy = hy === 0 ? 1 : fullY > 0 ? dy / fullY : 1

  if (keepRatio && w0 > 0 && h0 > 0) {
    if (hx !== 0 && hy !== 0) {
      const s = Math.max(Math.abs(sx), Math.abs(sy))
      sx = Math.sign(sx || 1) * s
      sy = Math.sign(sy || 1) * s
    } else if (hx !== 0) {
      sy = Math.abs(sx)
    } else {
      sx = Math.abs(sy)
    }
  }

  const flipX = sx < 0
  const flipY = sy < 0
  const minX = w0 > 0 ? 1 / w0 : 0
  const minY = h0 > 0 ? 1 / h0 : 0
  const ksx = w0 > 0 ? Math.max(Math.abs(sx), minX) : 1
  const ksy = h0 > 0 ? Math.max(Math.abs(sy), minY) : 1
  const width = w0 * ksx
  const height = h0 * ksy
  dx = width * (flipX ? -1 : 1)
  dy = height * (flipY ? -1 : 1)

  // Local box per axis: edge handles (h = 0) keep the centre on that axis.
  const span = (dir: number, anchor: number, size0: number, size: number, d: number) => {
    if (dir === 0) return size0 / 2 - size / 2
    if (fromCenter) return anchor - size / 2
    const far = anchor + d * dir
    return Math.min(anchor, far)
  }
  const local = {
    x: span(hx, ax, w0, width, dx),
    y: span(hy, ay, h0, height, dy),
    width,
    height,
  }
  return { box: placeFromLocal(box0, rotation, local), sx: ksx, sy: ksy, flipX, flipY }
}

/** Scale local points from a box of size (w0, h0) by (sx, sy), mirroring when flipped. */
export function scalePoints(points: Point[], w0: number, h0: number, r: Pick<ResizeResult, 'sx' | 'sy' | 'flipX' | 'flipY'>): Point[] {
  return points.map(p => ({
    x: (r.flipX ? w0 - p.x : p.x) * r.sx,
    y: (r.flipY ? h0 - p.y : p.y) * r.sy,
  }))
}

/**
 * Text corner drag: the uniform scale factor from dragging corner `h` to `p`,
 * by projection onto the box diagonal (keeps proportions).
 */
export function cornerScale(box0: Box, rotation: number, h: ResizeHandle, p: Point, fromCenter: boolean): number {
  const q = toLocal(p, box0, rotation)
  const corner = handleLocal(box0, h)
  const anchor = fromCenter ? { x: box0.width / 2, y: box0.height / 2 } : { x: box0.width - corner.x, y: box0.height - corner.y }
  const d = { x: corner.x - anchor.x, y: corner.y - anchor.y }
  const len2 = d.x * d.x + d.y * d.y
  if (len2 === 0) return 1
  return Math.max(0.05, ((q.x - anchor.x) * d.x + (q.y - anchor.y) * d.y) / len2)
}

export function scaleFontSize(fontSize: number, scale: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(fontSize * scale * 2) / 2))
}

// -----------------------------------------------------------------------------
// Text layout
// -----------------------------------------------------------------------------

export type TextMetricsLike = { width: number; ascent: number; descent: number }

/** Measures one line of text at a CSS font. The DOM implementation lives in use-draw-tools.ts. */
export type TextMeasurer = (line: string, font: string) => TextMetricsLike

export type TextLayout = {
  lines: string[]
  width: number
  height: number
  lineHeight: number
  /** Distance from the top of each line box to its baseline. */
  baseline: number
}

export function textFont(fontSize: number): string {
  return `${fontSize}px ${TEXT_FONT_FAMILY}`
}

/**
 * Lay out text the way a CSS box with `white-space: pre` and line-height 1.25
 * does: width of the widest line (at least a caret's room), one line box per
 * line, baseline centred by half-leading.
 */
export function layoutText(text: string, fontSize: number, measure: TextMeasurer): TextLayout {
  const font = textFont(fontSize)
  const lines = text.split('\n')
  const lineHeight = fontSize * TEXT_LINE_HEIGHT
  let width = 0
  let ascent = fontSize * 0.92
  let descent = fontSize * 0.24
  for (const line of lines) {
    const m = measure(line, font)
    width = Math.max(width, m.width)
    if (m.ascent > 0) ascent = m.ascent
    if (m.descent > 0) descent = m.descent
  }
  return {
    lines,
    width: Math.ceil(Math.max(width, fontSize * 0.5)),
    height: Math.ceil(lines.length * lineHeight),
    lineHeight,
    baseline: (lineHeight - (ascent + descent)) / 2 + ascent,
  }
}
