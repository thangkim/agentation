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

describe('Select tool: layers, not images', () => {
  it('a plain drag over the screenshot takes no pixels and selects nothing', () => {
    const s = session()
    drag(s, { x: 40, y: 50 }, { x: 140, y: 120 })
    expect(s.marquee.value).toBeNull()
    expect(s.scene.selection.value).toEqual([])
    expect(s.tool.value).toBe('select')
  })

  it('a click on the screenshot does not select it', () => {
    const s = session()
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 200, y: 200 })
    h.onPointerUp!(pointer(), { x: 200, y: 200 })
    expect(s.scene.selection.value).toEqual([])
  })

  it('a click on a pasted image does not select it either', () => {
    const s = session()
    const img = s.scene.addLayer({ type: 'image', src: 'data:image/png;base64,AA==', x: 50, y: 50, width: 80, height: 80 } as never)
    s.scene.clearSelection()
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 60, y: 60 })
    h.onPointerUp!(pointer(), { x: 60, y: 60 })
    expect(s.scene.selection.value).not.toContain(img.id)
  })

  it('a click on a mark selects the mark', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 60, y: 60, width: 40, height: 40 })
    s.scene.clearSelection()
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 60, y: 80 })
    h.onPointerUp!(pointer(), { x: 60, y: 80 })
    expect(s.scene.selection.value).toEqual([rect.id])
  })

  it('a drag band-selects marks and skips images', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 60, y: 60, width: 40, height: 40 })
    s.scene.addLayer({ type: 'image', src: 'data:image/png;base64,AA==', x: 20, y: 20, width: 200, height: 200 } as never)
    s.scene.clearSelection()
    drag(s, { x: 10, y: 10 }, { x: 300, y: 250 })
    expect(s.scene.selection.value).toEqual([rect.id])
  })

  it('with a pixel selection from the Marquee tool, dragging with Select lifts it', () => {
    const s = session()
    s.setTool('marquee')
    const m = s.handlerFor('marquee')!
    m.onPointerDown!(pointer(), { x: 40, y: 50 })
    m.onPointerMove!(pointer(), { x: 140, y: 120 })
    m.onPointerUp!(pointer(), { x: 140, y: 120 })
    expect(s.marquee.value).not.toBeNull()
    s.setTool('select')
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 80, y: 80 })
    h.onPointerMove!(pointer(), { x: 100, y: 100 })
    expect(h.cursor!()).not.toBe('crosshair')
  })

  it('hovering the screenshot never shows the crosshair', () => {
    const s = session()
    const h = s.handlerFor('select')!
    h.onPointerMove!(pointer(), { x: 300, y: 200 })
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
