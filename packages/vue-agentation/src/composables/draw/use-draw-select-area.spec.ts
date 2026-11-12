import { describe, expect, it } from 'vitest'
import { useDrawSession } from './use-draw-session'
import { ROTATE_CURSOR, handleCursor } from './geometry'

function pointer(init: Partial<PointerEvent> = {}): PointerEvent {
  return { button: 0, shiftKey: false, altKey: false, ...init } as PointerEvent
}

function session() {
  const s = useDrawSession()
  s.scene.reset({ src: 'data:image/png;base64,AA==', width: 400, height: 300, dpr: 2 })
  s.setTool('select')
  return s
}

function drag(s: ReturnType<typeof session>, from: { x: number; y: number }, to: { x: number; y: number }, e = pointer()) {
  const h = s.handlerFor('select')!
  h.onPointerDown!(e, from)
  h.onPointerMove!(e, to)
  h.onPointerUp!(e, to)
}

describe('Select tool: area of an image', () => {
  it('a plain drag over the screenshot selects an area of its pixels', () => {
    const s = session()
    drag(s, { x: 40, y: 50 }, { x: 140, y: 120 })
    const m = s.marquee.value
    expect(m).not.toBeNull()
    expect(m!.layerId).toBe(s.scene.screenshot.value!.id)
    expect(m!.x).toBeCloseTo(40)
    expect(m!.y).toBeCloseTo(50)
    expect(m!.width).toBeCloseTo(100)
    expect(m!.height).toBeCloseTo(70)
    expect(s.scene.selection.value).toEqual([])
    expect(s.tool.value).toBe('select')
  })

  it('a click without a drag clears the area', () => {
    const s = session()
    drag(s, { x: 40, y: 50 }, { x: 140, y: 120 })
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 200, y: 200 })
    h.onPointerUp!(pointer(), { x: 200, y: 200 })
    expect(s.marquee.value).toBeNull()
  })

  it('Shift+drag still band-selects layers instead of taking pixels', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 60, y: 60, width: 40, height: 40 })
    s.scene.clearSelection()
    drag(s, { x: 20, y: 20 }, { x: 200, y: 200 }, pointer({ shiftKey: true }))
    expect(s.marquee.value).toBeNull()
    expect(s.scene.selection.value).toEqual([rect.id])
  })

  it('pressing a mark selects it and drops the pixel area', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 60, y: 60, width: 40, height: 40 })
    s.scene.clearSelection()
    drag(s, { x: 150, y: 150 }, { x: 250, y: 250 })
    expect(s.marquee.value).not.toBeNull()
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 60, y: 80 })
    h.onPointerUp!(pointer(), { x: 60, y: 80 })
    expect(s.scene.selection.value).toEqual([rect.id])
    expect(s.marquee.value).toBeNull()
  })

  it('hovering the screenshot shows a crosshair, hovering a mark does not', () => {
    const s = session()
    const h = s.handlerFor('select')!
    s.scene.addLayer({ type: 'rect', x: 60, y: 60, width: 40, height: 40 })
    h.onPointerMove!(pointer(), { x: 300, y: 200 })
    expect(h.cursor!()).toBe('crosshair')
    h.onPointerMove!(pointer(), { x: 60, y: 80 })
    expect(h.cursor!()).not.toBe('crosshair')
  })
})

describe('rotate cursor', () => {
  it('the rotate handle uses the ⟳ cursor image', () => {
    expect(handleCursor('rotate', 0)).toBe(ROTATE_CURSOR)
    expect(ROTATE_CURSOR).toContain('data:image/svg+xml')
  })
})

describe('system clipboard paste', () => {
  it('with nothing internal and no image there is nothing to paste', () => {
    const s = session()
    const e = { clipboardData: { items: [], getData: () => '' } } as unknown as ClipboardEvent
    expect(s.clipboard.pasteFromEvent(e)).toBe(false)
  })
})
