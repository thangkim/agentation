import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

vi.mock('../../utils/draw-pixels', async importOriginal => ({
  ...(await importOriginal<typeof import('../../utils/draw-pixels')>()),
  loadImage: async () => ({ naturalWidth: 800, naturalHeight: 600 }),
  cropToDataUrl: () => 'data:crop',
  fillAreaDataUrl: () => 'data:filled',
}))

const { useDrawSession } = await import('./use-draw-session')

type Session = ReturnType<typeof useDrawSession>

function pointer(init: Partial<PointerEvent> = {}): PointerEvent {
  return { button: 0, shiftKey: false, altKey: false, ...init } as PointerEvent
}

function session(): Session {
  const s = useDrawSession()
  s.scene.reset({ src: 'data:screenshot', width: 400, height: 300, dpr: 2 })
  s.setTool('marquee')
  return s
}

type P = { x: number; y: number }

function drag(s: Session, tool: 'marquee' | 'select', from: P, to: P, e = pointer()) {
  const h = s.handlerFor(tool)!
  h.onPointerDown!(e, from)
  h.onPointerMove!(e, to)
  h.onPointerUp!(e, to)
}

function pasted(s: Session) {
  return s.scene.addLayer({ type: 'image', role: 'image', src: 'data:pasted', dpr: 2, x: 100, y: 100, width: 100, height: 80 })
}

const box = (m: Session['marquee']['value']) => m && { x: m.x, y: m.y, width: m.width, height: m.height }

describe('M tool: which layer', () => {
  it('selects on the screenshot when no layer is selected, and leaves the layer selection alone', () => {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    expect(s.marquee.value?.layerId).toBe(s.scene.screenshot.value!.id)
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 50, width: 100, height: 70 })
    expect(s.scene.selection.value).toEqual([])
  })

  it('selects on the selected raster layer, clamped to it', () => {
    const s = session()
    const img = pasted(s)
    s.scene.select([img.id])
    drag(s, 'marquee', { x: 90, y: 90 }, { x: 150, y: 150 })
    expect(s.marquee.value?.layerId).toBe(img.id)
    expect(box(s.marquee.value)).toEqual({ x: 100, y: 100, width: 50, height: 50 })
    expect(s.scene.selection.value).toEqual([img.id])
  })

  it('does nothing when the selected layer is not a raster layer, and shows a blocked cursor', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 10, y: 10, width: 50, height: 50 })
    s.scene.select([rect.id])
    const h = s.handlerFor('marquee')!
    h.onPointerMove!(pointer(), { x: 200, y: 200 })
    expect(h.cursor!()).toBe('not-allowed')
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    expect(s.marquee.value).toBeNull()
  })

  it('does nothing with several layers selected', () => {
    const s = session()
    const a = pasted(s)
    const b = s.scene.addLayer({ type: 'rect', x: 10, y: 10, width: 50, height: 50 })
    s.scene.select([a.id, b.id])
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    expect(s.marquee.value).toBeNull()
  })
})

describe('M tool: move, resize, clear', () => {
  function withMarquee() {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    return s
  }

  it('dragging inside moves the outline and keeps it inside the layer', () => {
    const s = withMarquee()
    drag(s, 'marquee', { x: 90, y: 80 }, { x: 110, y: 90 })
    expect(box(s.marquee.value)).toEqual({ x: 60, y: 60, width: 100, height: 70 })
    drag(s, 'marquee', { x: 100, y: 90 }, { x: 900, y: 900 })
    expect(box(s.marquee.value)).toEqual({ x: 300, y: 230, width: 100, height: 70 })
  })

  it('dragging a corner handle resizes it', () => {
    const s = withMarquee()
    drag(s, 'marquee', { x: 140, y: 120 }, { x: 200, y: 160 })
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 50, width: 160, height: 110 })
  })

  it('dragging an edge handle resizes one side', () => {
    const s = withMarquee()
    drag(s, 'marquee', { x: 90, y: 50 }, { x: 90, y: 20 })
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 20, width: 100, height: 100 })
  })

  it('a click outside clears it, a click inside leaves it', () => {
    const s = withMarquee()
    const h = s.handlerFor('marquee')!
    h.onPointerDown!(pointer(), { x: 90, y: 80 })
    h.onPointerUp!(pointer(), { x: 90, y: 80 })
    expect(s.marquee.value).not.toBeNull()
    h.onPointerDown!(pointer(), { x: 300, y: 250 })
    h.onPointerUp!(pointer(), { x: 300, y: 250 })
    expect(s.marquee.value).toBeNull()
  })

  it('a new drag outside replaces it', () => {
    const s = withMarquee()
    drag(s, 'marquee', { x: 200, y: 200 }, { x: 260, y: 240 })
    expect(box(s.marquee.value)).toEqual({ x: 200, y: 200, width: 60, height: 40 })
  })

  it('hover shows move inside, a resize cursor on a handle, crosshair elsewhere', () => {
    const s = withMarquee()
    const h = s.handlerFor('marquee')!
    h.onPointerMove!(pointer(), { x: 90, y: 80 })
    expect(h.cursor!()).toBe('move')
    h.onPointerMove!(pointer(), { x: 140, y: 120 })
    expect(h.cursor!()).toMatch(/resize/)
    h.onPointerMove!(pointer(), { x: 300, y: 250 })
    expect(h.cursor!()).toBe('crosshair')
  })
})

describe('selection and undo', () => {
  it('each change is one undo step', () => {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    drag(s, 'marquee', { x: 90, y: 80 }, { x: 110, y: 90 })
    expect(box(s.marquee.value)).toEqual({ x: 60, y: 60, width: 100, height: 70 })
    s.scene.undo()
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 50, width: 100, height: 70 })
    s.scene.undo()
    expect(s.marquee.value).toBeNull()
    s.scene.redo()
    expect(s.marquee.value).not.toBeNull()
  })

  it('a click that changes nothing leaves no undo step', () => {
    const s = session()
    const h = s.handlerFor('marquee')!
    h.onPointerDown!(pointer(), { x: 100, y: 100 })
    h.onPointerUp!(pointer(), { x: 100, y: 100 })
    expect(s.scene.history.canUndo.value).toBe(false)
  })

  it('Esc mid-drag restores the selection it had', () => {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    const h = s.handlerFor('marquee')!
    h.onPointerDown!(pointer(), { x: 90, y: 80 })
    h.onPointerMove!(pointer(), { x: 130, y: 100 })
    expect(h.onCancel!()).toBe(true)
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 50, width: 100, height: 70 })
  })

  it('survives switching tools, and Cmd+D clears it', () => {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    s.setTool('select')
    s.setTool('zoom')
    s.setTool('marquee')
    expect(s.marquee.value).not.toBeNull()
    expect(s.clipboard.deselect()).toBe(true)
    expect(s.marquee.value).toBeNull()
    expect(s.clipboard.deselect()).toBe(false)
    s.scene.undo()
    expect(s.marquee.value).not.toBeNull()
  })

  it('picking another layer drops it, picking the same layer keeps it', async () => {
    const s = session()
    const a = pasted(s)
    const b = s.scene.addLayer({ type: 'rect', x: 10, y: 10, width: 50, height: 50 })
    s.scene.select([a.id])
    drag(s, 'marquee', { x: 110, y: 110 }, { x: 150, y: 150 })
    s.scene.select([a.id])
    await nextTick()
    expect(s.marquee.value).not.toBeNull()
    s.scene.select([b.id])
    await nextTick()
    expect(s.marquee.value).toBeNull()
  })
})

describe('Cmd+J: new layer from the area', () => {
  it('copies exactly the area to a new layer on top and leaves the pixels underneath', async () => {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    await s.clipboard.copyToLayer()
    const top = s.scene.layers.value.at(-1)!
    expect(top).toMatchObject({ type: 'image', role: 'image', src: 'data:crop', x: 40, y: 50, width: 100, height: 70 })
    expect(s.scene.screenshot.value!.src).toBe('data:screenshot')
    expect(s.scene.selection.value).toEqual([top.id])
  })
})

describe('V: drag the selected area', () => {
  async function lifted() {
    const s = session()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    s.setTool('select')
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 90, y: 80 })
    h.onPointerMove!(pointer(), { x: 130, y: 100 })
    await vi.waitFor(() => expect(s.scene.layers.value).toHaveLength(2))
    return { s, h }
  }

  it('lifts the pixels into a new layer, leaves a filled hole, and moves the new layer', async () => {
    const { s, h } = await lifted()
    h.onPointerMove!(pointer(), { x: 150, y: 110 })
    h.onPointerUp!(pointer(), { x: 150, y: 110 })
    const top = s.scene.layers.value.at(-1)!
    expect(top).toMatchObject({ type: 'image', role: 'cut', src: 'data:crop', width: 100, height: 70 })
    expect(top.x).toBeCloseTo(100)
    expect(top.y).toBeCloseTo(80)
    expect(s.scene.screenshot.value!.src).toBe('data:filled')
    expect(s.marquee.value).toBeNull()
    expect(s.scene.selection.value).toEqual([top.id])
  })

  it('lift and move are one undo step', async () => {
    const { s, h } = await lifted()
    h.onPointerUp!(pointer(), { x: 130, y: 100 })
    s.scene.undo()
    expect(s.scene.layers.value).toHaveLength(1)
    expect(s.scene.screenshot.value!.src).toBe('data:screenshot')
    expect(box(s.marquee.value)).toEqual({ x: 40, y: 50, width: 100, height: 70 })
    // Only the step that made the selection is left.
    s.scene.undo()
    expect(s.marquee.value).toBeNull()
    expect(s.scene.history.canUndo.value).toBe(false)
  })

  it('Esc mid-drag puts everything back', async () => {
    const { s } = await lifted()
    expect(s.tools.cancel()).toBe(true)
    expect(s.scene.layers.value).toHaveLength(1)
    expect(s.scene.screenshot.value!.src).toBe('data:screenshot')
    expect(s.marquee.value).not.toBeNull()
  })

  it('a click without dragging picks the layer under it and drops the area', () => {
    const s = session()
    const rect = s.scene.addLayer({ type: 'rect', x: 200, y: 200, width: 40, height: 40 })
    s.scene.clearSelection()
    drag(s, 'marquee', { x: 40, y: 50 }, { x: 140, y: 120 })
    s.setTool('select')
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 210, y: 210 })
    h.onPointerUp!(pointer(), { x: 210, y: 210 })
    expect(s.scene.selection.value).toEqual([rect.id])
    expect(s.marquee.value).toBeNull()
    expect(s.scene.layers.value).toHaveLength(2)
  })

  it('works on the selected raster layer', async () => {
    const s = session()
    const img = pasted(s)
    s.scene.select([img.id])
    drag(s, 'marquee', { x: 110, y: 110 }, { x: 150, y: 150 })
    s.setTool('select')
    const h = s.handlerFor('select')!
    h.onPointerDown!(pointer(), { x: 120, y: 120 })
    h.onPointerMove!(pointer(), { x: 140, y: 120 })
    await vi.waitFor(() => expect(s.scene.layers.value).toHaveLength(3))
    h.onPointerUp!(pointer(), { x: 140, y: 120 })
    expect(s.scene.getLayer(img.id)).toMatchObject({ src: 'data:filled' })
    expect(s.scene.layers.value.at(-1)).toMatchObject({ role: 'cut', x: 130, y: 110 })
  })
})
