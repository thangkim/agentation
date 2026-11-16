import { describe, expect, it } from 'vitest'
import type { LineLayer } from './types'
import { useDrawSession } from './use-draw-session'

type Session = ReturnType<typeof useDrawSession>
type P = { x: number; y: number }

function pointer(init: Partial<PointerEvent> = {}): PointerEvent {
  return { button: 0, shiftKey: false, altKey: false, ...init } as PointerEvent
}

/** A horizontal arrow from (100, 100) to (300, 100), selected tool = select. */
function setup(type: 'arrow' | 'line' = 'arrow') {
  const s = useDrawSession()
  s.scene.reset({ src: 'data:screenshot', width: 400, height: 300, dpr: 1 })
  s.setTool('select')
  const layer = s.scene.addLayer<LineLayer>({
    type,
    x: 100,
    y: 100,
    width: 200,
    height: 0,
    points: [{ x: 0, y: 0 }, { x: 200, y: 0 }],
  })
  s.scene.select([layer.id])
  return { s, id: layer.id }
}

const line = (s: Session, id: string) => s.scene.getLayer(id) as LineLayer
const select = (s: Session) => s.handlerFor('select')!
const sceneOf = (l: LineLayer) => l.points.map(p => ({ x: l.x + p.x, y: l.y + p.y }))

function drag(s: Session, from: P, to: P, e = pointer()) {
  const h = select(s)
  h.onPointerDown!(e, from)
  h.onPointerMove!(e, to)
  h.onPointerUp!(e, to)
}

describe('line and arrow points', () => {
  it('shows a dot at the middle of a selected arrow, and none for other layers', () => {
    const { s } = setup()
    expect(s.tools.lineDots.value?.points).toEqual([{ x: 100, y: 100 }, { x: 300, y: 100 }])
    expect(s.tools.lineDots.value?.mids).toHaveLength(1)
    expect(s.tools.lineDots.value?.mids[0].x).toBeCloseTo(200)
    const rect = s.scene.addLayer({ type: 'rect', x: 0, y: 0, width: 10, height: 10 })
    s.scene.select([rect.id])
    expect(s.tools.lineDots.value).toBeNull()
  })

  it('shows the dots on hover when the arrow is not selected', () => {
    const { s } = setup()
    s.scene.clearSelection()
    expect(s.tools.lineDots.value).toBeNull()
    select(s).onPointerMove!(pointer(), { x: 150, y: 100 })
    expect(s.tools.lineDots.value?.mids).toHaveLength(1)
    select(s).onPointerMove!(pointer(), { x: 150, y: 250 })
    expect(s.tools.lineDots.value).toBeNull()
  })

  it('has no box handles or rotate handle, and no outline', () => {
    const { s } = setup()
    const frame = s.tools.frame.value!
    expect(frame.bare).toBe(true)
    expect(frame.handles).toEqual([])
    expect(frame.rotate).toBe(false)
  })

  it('adds a point by dragging the middle dot, and the line passes through it', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    const l = line(s, id)
    expect(l.points).toHaveLength(3)
    expect(sceneOf(l)[1].x).toBeCloseTo(200)
    expect(sceneOf(l)[1].y).toBeCloseTo(160)
    expect(sceneOf(l)[0]).toEqual({ x: 100, y: 100 })
    expect(sceneOf(l)[2]).toEqual({ x: 300, y: 100 })
    expect(s.scene.selection.value).toEqual([id])
  })

  it('keeps the added point after the drag, and offers a new middle dot on each side', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    expect(line(s, id).points).toHaveLength(3)
    expect(s.tools.lineDots.value?.mids).toHaveLength(2)
  })

  it('adds a second point on the right half, then bends it again', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    const [, right] = s.tools.lineDots.value!.mids
    drag(s, right, { x: right.x, y: right.y - 70 })
    expect(line(s, id).points).toHaveLength(4)
    expect(sceneOf(line(s, id))[2].y).toBeCloseTo(right.y - 70)
  })

  it('moves an existing point and an end point', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    drag(s, { x: 200, y: 160 }, { x: 230, y: 180 })
    expect(sceneOf(line(s, id))[1]).toEqual({ x: 230, y: 180 })
    drag(s, { x: 300, y: 100 }, { x: 320, y: 60 })
    const pts = sceneOf(line(s, id))
    expect(pts[2]).toEqual({ x: 320, y: 60 })
    expect(pts[0]).toEqual({ x: 100, y: 100 })
  })

  it('removes an inner point on double-click, never an end point', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    select(s).onDoubleClick!({} as MouseEvent, { x: 100, y: 100 })
    expect(line(s, id).points).toHaveLength(3)
    select(s).onDoubleClick!({} as MouseEvent, { x: 200, y: 160 })
    expect(line(s, id).points).toHaveLength(2)
  })

  it('undoes an added point in one step', () => {
    const { s, id } = setup()
    drag(s, { x: 200, y: 100 }, { x: 200, y: 160 })
    drag(s, { x: 200, y: 160 }, { x: 210, y: 170 })
    s.scene.undo()
    expect(sceneOf(line(s, id))[1]).toEqual({ x: 200, y: 160 })
    s.scene.undo()
    expect(line(s, id).points).toHaveLength(2)
  })

  it('Esc mid-drag drops the new point', () => {
    const { s, id } = setup()
    const h = select(s)
    h.onPointerDown!(pointer(), { x: 200, y: 100 })
    h.onPointerMove!(pointer(), { x: 200, y: 150 })
    expect(line(s, id).points).toHaveLength(3)
    expect(s.tools.cancel()).toBe(true)
    expect(line(s, id).points).toHaveLength(2)
  })

  it('a click on empty canvas near no dot still deselects, and a body drag still moves the arrow', () => {
    const { s, id } = setup()
    drag(s, { x: 150, y: 100 }, { x: 170, y: 130 })
    expect(line(s, id).points).toHaveLength(2)
    expect(line(s, id).x).toBe(120)
    expect(line(s, id).y).toBe(130)
  })

  it('works the same on a plain line', () => {
    const { s, id } = setup('line')
    drag(s, { x: 200, y: 100 }, { x: 200, y: 60 })
    expect(line(s, id).points).toHaveLength(3)
  })

  it('keeps points in place on a rotated arrow', () => {
    const { s, id } = setup()
    s.scene.updateLayer(id, { rotation: 90 })
    const before = s.tools.lineDots.value!
    // Rotated 90° about (200, 100): the arrow now runs vertically, mid dot at (200, 100).
    drag(s, before.mids[0], { x: 260, y: 100 })
    const after = s.tools.lineDots.value!
    expect(after.points[0].x).toBeCloseTo(before.points[0].x)
    expect(after.points[0].y).toBeCloseTo(before.points[0].y)
    expect(after.points[2].x).toBeCloseTo(before.points[1].x)
    expect(after.points[2].y).toBeCloseTo(before.points[1].y)
    expect(after.points[1].x).toBeCloseTo(260)
    expect(after.points[1].y).toBeCloseTo(100)
  })
})
