import { describe, expect, it } from 'vitest'
import type { DrawLayer, Point } from './types'
import { DEFAULT_DRAW_STYLE } from './types'
import {
  arrowGeometry,
  arrowShape,
  boxCorners,
  chaikin,
  cornerScale,
  curveMidpoints,
  curvePath,
  curveSegments,
  dragBox,
  distToSegment,
  fromLocal,
  handleCursor,
  hitHandle,
  hitLayer,
  layoutText,
  localizePoints,
  normalizeDeg,
  pointInRotatedBox,
  refitLinePoints,
  resizeAnchored,
  resizeBox,
  rotatedBounds,
  sampleCurve,
  scaleFontSize,
  scalePoints,
  smoothPath,
  snapAngle,
  snapLineEnd,
  toLocal,
  visibleHandles,
} from './geometry'

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6)
const closePt = (a: Point, b: Point) => {
  close(a.x, b.x)
  close(a.y, b.y)
}

function layer(partial: Partial<DrawLayer> & Pick<DrawLayer, 'type'>): DrawLayer {
  return {
    id: 'l',
    name: 'L',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    visible: true,
    locked: false,
    style: { ...DEFAULT_DRAW_STYLE },
    ...partial,
  } as DrawLayer
}

describe('angles and rotation', () => {
  it('normalises to (-180, 180]', () => {
    expect(normalizeDeg(190)).toBe(-170)
    expect(normalizeDeg(-180)).toBe(180)
    expect(normalizeDeg(720)).toBe(0)
  })
  it('snaps rotation to 15° steps', () => {
    expect(snapAngle(22, 15)).toBe(15)
    expect(snapAngle(23, 15)).toBe(30)
  })
  it('round-trips local and scene points of a rotated box', () => {
    const box = { x: 10, y: 20, width: 100, height: 40 }
    const p = { x: 37, y: 51 }
    closePt(fromLocal(toLocal(p, box, 33), box, 33), p)
  })
  it('rotates corners about the centre', () => {
    const [nw] = boxCorners({ x: 0, y: 0, width: 100, height: 100 }, 90)
    closePt(nw, { x: 100, y: 0 })
  })
  it('bounds a rotated box', () => {
    const b = rotatedBounds({ x: 0, y: 0, width: 100, height: 20 }, 90)
    close(b.width, 20)
    close(b.height, 100)
    close(b.x, 40)
  })
})

describe('drawing constraints', () => {
  it('snaps lines to 45° keeping length', () => {
    const end = snapLineEnd({ x: 0, y: 0 }, { x: 10, y: 1 })
    close(end.y, 0)
    close(end.x, Math.hypot(10, 1))
    const diag = snapLineEnd({ x: 0, y: 0 }, { x: 10, y: 9 })
    close(diag.x, diag.y)
  })
  it('makes squares with Shift and draws from the centre with Alt', () => {
    expect(dragBox({ x: 0, y: 0 }, { x: -10, y: 4 }, true, false)).toEqual({ x: -10, y: 0, width: 10, height: 10 })
    expect(dragBox({ x: 50, y: 50 }, { x: 60, y: 55 }, false, true)).toEqual({ x: 40, y: 45, width: 20, height: 10 })
  })
  it('localises points to their bounds', () => {
    const r = localizePoints([{ x: 5, y: 10 }, { x: 1, y: 30 }])
    expect(r).toEqual({ x: 1, y: 10, width: 4, height: 20, points: [{ x: 4, y: 0 }, { x: 0, y: 20 }] })
  })
})

describe('pen smoothing', () => {
  it('keeps endpoints and adds corner cuts', () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
    const out = chaikin(pts, 1)
    expect(out[0]).toEqual(pts[0])
    expect(out[out.length - 1]).toEqual(pts[2])
    expect(out.length).toBe(6)
  })
  it('builds a path, a dot for one point', () => {
    expect(smoothPath([{ x: 1, y: 2 }])).toBe('M1 2L1 2')
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }])).toBe('M0 0Q10 0 15 5L20 10')
  })
})

describe('arrow head', () => {
  it('puts the tip at the end and stops the shaft inside the head', () => {
    const g = arrowGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, 4)
    expect(g.head[0]).toEqual({ x: 100, y: 0 })
    expect(g.shaftEnd.x).toBeLessThan(100)
    expect(g.shaftEnd.x).toBeGreaterThan(100 - 14)
    close(g.head[1].y, -g.head[2].y)
  })
  it('handles a zero-length arrow', () => {
    const g = arrowGeometry({ x: 5, y: 5 }, { x: 5, y: 5 }, 4)
    expect(Number.isFinite(g.head[1].x)).toBe(true)
  })
})

describe('curved lines', () => {
  const A = { x: 0, y: 0 }
  const B = { x: 100, y: 50 }
  const C = { x: 200, y: 0 }

  it('keeps two points straight', () => {
    expect(curvePath([A, C])).toBe('M0 0C66.67 0 133.33 0 200 0')
    expect(curveMidpoints([A, C])).toHaveLength(1)
    closePt(curveMidpoints([A, C])[0], { x: 100, y: 0 })
  })
  it('passes through every point', () => {
    const segs = curveSegments([A, B, C])
    expect(segs).toHaveLength(2)
    expect(segs[0][0]).toEqual(A)
    expect(segs[0][3]).toEqual(B)
    expect(segs[1][0]).toEqual(B)
    expect(segs[1][3]).toEqual(C)
  })
  it('bends three points into a symmetric arc', () => {
    const [m1, m2] = curveMidpoints([A, B, C])
    close(m1.y, m2.y)
    close(m1.x + m2.x, 200)
    expect(m1.y).toBeGreaterThan(0)
    expect(m1.y).toBeLessThan(50)
  })
  it('samples the curve, ends included', () => {
    const pts = sampleCurve([A, B, C], 8)
    expect(pts).toHaveLength(17)
    expect(pts[0]).toEqual(A)
    expect(pts[16]).toEqual(C)
  })
  it('hits a bent arrow on its curve, not on the old chord', () => {
    const arrow = layer({ type: 'arrow', x: 0, y: 0, width: 200, height: 50, points: [A, B, C] })
    expect(hitLayer(arrow, B, 3)).toBe(true)
    expect(hitLayer(arrow, { x: 100, y: 0 }, 3)).toBe(false)
  })
  it('points the head along the curve, and the shaft stops inside it', () => {
    const { d, head } = arrowShape([A, B, C], 4)
    expect(head[0]).toEqual(C)
    // Arriving from above on the right half: the head leans back up-left.
    expect(head[1].y).not.toBeCloseTo(head[2].y, 1)
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(nums[nums.length - 2]).toBeLessThan(200)
    expect(nums[nums.length - 2]).toBeGreaterThan(200 - 14)
  })
  it('draws a straight arrow as before', () => {
    const { head } = arrowShape([A, { x: 100, y: 0 }], 4)
    expect(head[0]).toEqual({ x: 100, y: 0 })
    close(head[1].y, -head[2].y)
  })
})

describe('refitLinePoints', () => {
  it('re-bounds the points and keeps them in place on screen', () => {
    const box = { x: 100, y: 100, width: 200, height: 0 }
    const rotation = 30
    const before = [{ x: 0, y: 0 }, { x: 200, y: 0 }]
    const moved = [{ x: 0, y: 0 }, { x: 100, y: 60 }, { x: 200, y: 0 }]
    const next = refitLinePoints(box, rotation, moved)
    // Every point's screen position is the same as if the old box had grown to hold it.
    moved.forEach((p, i) => {
      const was = fromLocal(p, box, rotation)
      const now = fromLocal(next.points[i], next, rotation)
      close(now.x, was.x)
      close(now.y, was.y)
    })
    expect(before).toHaveLength(2)
    expect(next.width).toBe(200)
    expect(next.height).toBe(60)
  })
})

describe('hit testing', () => {
  it('hits rect and ellipse by area, respecting rotation', () => {
    const r = layer({ type: 'rect', x: 0, y: 0, width: 100, height: 10 })
    expect(hitLayer(r, { x: 50, y: 5 }, 0)).toBe(true)
    expect(hitLayer(r, { x: 50, y: 30 }, 0)).toBe(false)
    const rotated = { ...r, rotation: 90 }
    expect(hitLayer(rotated, { x: 50, y: 40 }, 0)).toBe(true)
    const e = layer({ type: 'ellipse', width: 100, height: 100 })
    expect(hitLayer(e, { x: 50, y: 50 }, 0)).toBe(true)
    expect(hitLayer(e, { x: 2, y: 2 }, 0)).toBe(false)
  })
  it('hits lines near the stroke', () => {
    const l = layer({ type: 'line', width: 100, height: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] })
    expect(hitLayer(l, { x: 50, y: 3 }, 4)).toBe(true)
    expect(hitLayer(l, { x: 50, y: 8 }, 4)).toBe(false)
    expect(distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5)
  })
  it('tests points in rotated boxes with tolerance', () => {
    expect(pointInRotatedBox({ x: 102, y: 5 }, { x: 0, y: 0, width: 100, height: 10 }, 0, 3)).toBe(true)
  })
})

describe('handles', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 }
  it('hits corners and the rotate handle at constant screen size', () => {
    expect(hitHandle({ x: 100, y: 100 }, box, 0, 1, false)).toBe('se')
    expect(hitHandle({ x: 50, y: -20 }, box, 0, 1, false)).toBe('rotate')
    expect(hitHandle({ x: 50, y: -10 }, box, 0, 2, false)).toBe('rotate')
    expect(hitHandle({ x: 50, y: 50 }, box, 0, 1, false)).toBe(null)
  })
  it('rotates from just outside a corner, as in Figma', () => {
    expect(hitHandle({ x: 110, y: 110 }, box, 0, 1, false)).toBe('rotate')
    expect(hitHandle({ x: -8, y: -8 }, box, 0, 1, false)).toBe('rotate')
    expect(hitHandle({ x: 130, y: 130 }, box, 0, 1, false)).toBe(null)
    expect(hitHandle({ x: 90, y: 90 }, box, 0, 1, false)).toBe(null)
    expect(hitHandle({ x: 100, y: 112 }, box, 90, 1, false)).toBe('rotate')
  })
  it('gives text corners only and drops edges on short sides', () => {
    expect(visibleHandles(box, 1, true)).toEqual(['nw', 'ne', 'se', 'sw'])
    expect(visibleHandles({ x: 0, y: 0, width: 100, height: 0 }, 1, false)).toEqual(['nw', 'ne', 'se', 'sw', 'n', 's'])
  })
  it('turns cursors with the rotation', () => {
    expect(handleCursor('e', 0)).toBe('ew-resize')
    expect(handleCursor('e', 90)).toBe('ns-resize')
    expect(handleCursor('se', 0)).toBe('nwse-resize')
  })
})

describe('resize', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 }
  it('drags a corner with the opposite corner fixed', () => {
    const r = resizeBox(box, 0, 'se', { x: 150, y: 100 }, false, false)
    expect(r.box).toEqual({ x: 0, y: 0, width: 150, height: 100 })
    close(r.sx, 1.5)
    close(r.sy, 2)
  })
  it('keeps the ratio with Shift', () => {
    const r = resizeBox(box, 0, 'se', { x: 200, y: 60 }, true, false)
    expect(r.box.width / r.box.height).toBeCloseTo(2, 6)
    close(r.box.width, 200)
  })
  it('resizes from the centre with Alt', () => {
    const r = resizeBox(box, 0, 'e', { x: 120, y: 25 }, false, true)
    expect(r.box).toEqual({ x: -20, y: 0, width: 140, height: 50 })
  })
  it('flips when dragged past the anchor', () => {
    const r = resizeBox(box, 0, 'e', { x: -50, y: 25 }, false, false)
    expect(r.flipX).toBe(true)
    expect(r.box).toEqual({ x: -50, y: 0, width: 50, height: 50 })
    expect(scalePoints([{ x: 0, y: 0 }], 100, 50, r)).toEqual([{ x: 50, y: 0 }])
  })
  it('keeps the anchor corner fixed on a rotated box', () => {
    const before = boxCorners(box, 30)[0]
    const r = resizeBox(box, 30, 'se', fromLocal({ x: 160, y: 90 }, box, 30), false, false)
    closePt(boxCorners(r.box, 30)[0], before)
    close(r.box.width, 160)
    close(r.box.height, 90)
  })
  it('never grows a zero-height axis', () => {
    const flat = { x: 0, y: 0, width: 100, height: 0 }
    const r = resizeBox(flat, 0, 'se', { x: 200, y: 40 }, false, false)
    expect(r.box.height).toBe(0)
    expect(r.sy).toBe(1)
    close(r.box.width, 200)
  })
  it('regrows text with its top-left fixed when rotated', () => {
    const before = boxCorners(box, 45)[0]
    const next = resizeAnchored(box, 45, 180, 70)
    closePt(boxCorners(next, 45)[0], before)
  })
})

describe('text scaling', () => {
  it('scales by the projection on the diagonal and rounds font size to 0.5', () => {
    const box = { x: 0, y: 0, width: 100, height: 50 }
    close(cornerScale(box, 0, 'se', { x: 200, y: 100 }, false), 2)
    expect(scaleFontSize(20, 1.33)).toBe(26.5)
    expect(scaleFontSize(20, 0.01)).toBe(4)
  })
})

describe('text layout', () => {
  const measure = (line: string) => ({ width: line.length * 10, ascent: 16, descent: 4 })
  it('fits the widest line and one line box per line', () => {
    const t = layoutText('ab\nabcd\n', 20, measure)
    expect(t.lines).toEqual(['ab', 'abcd', ''])
    expect(t.width).toBe(40)
    expect(t.height).toBe(75)
    close(t.baseline, (25 - 20) / 2 + 16)
  })
  it('leaves room for a caret when empty', () => {
    expect(layoutText('', 20, measure).width).toBe(10)
  })
})
