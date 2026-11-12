// =============================================================================
// Draw mode — marquee and internal clipboard
// =============================================================================
//
// Registers the 'marquee' tool on the core. Operations act on the marquee
// area when there is one, otherwise on the selected layers:
//
//   cut()        area: pixels to clipboard, area filled   layers: to clipboard, removed
//   copy()       area: pixels copied                      layers: copied
//   paste()      new image layer / layers in the original position, selected
//   duplicate()  new image layer / layers offset 10px, selected
//   deleteSelection()  area: filled with background colour   layers: removed
//
// The fill colour is the most common colour in a 2px ring just outside the
// area. Each operation is one undo step. The clipboard is internal; the
// system clipboard is not touched.
//
// The marquee is experimental: it works on unrotated image layers only.
//

import { watch } from 'vue'
import type { Box, DrawLayer, DrawMarquee, ImageLayer, Point } from './types'
import type { DrawCore } from './use-draw-session'
import type { NewLayer } from './use-draw-scene'
import {
  boxFromPoints,
  clampBox,
  cropToDataUrl,
  fillAreaDataUrl,
  loadImage,
  pixelRectToSceneBox,
  sceneBoxToPixelRect,
  snapBoxToPixels,
  type PixelRect,
} from '../../utils/draw-pixels'

export type DrawClipboard = ReturnType<typeof useDrawClipboard>

type ClipboardContent =
  | { kind: 'pixels'; src: string; box: Box; dpr: number; fromCut: boolean }
  | { kind: 'layers'; layers: DrawLayer[] }

/** Offset of a duplicate, scene px. */
const DUPLICATE_OFFSET = 10
/** On-screen px the pointer must travel before a press becomes a marquee drag. */
const DRAG_THRESHOLD = 3

function cloneLayer<T extends DrawLayer>(layer: T): T {
  return JSON.parse(JSON.stringify(layer)) as T
}

/** Is `p` inside the layer's box, taking its rotation into account? */
function containsPoint(layer: DrawLayer, p: Point): boolean {
  let { x, y } = p
  if (layer.rotation) {
    const cx = layer.x + layer.width / 2
    const cy = layer.y + layer.height / 2
    const rad = (-layer.rotation * Math.PI) / 180
    const dx = p.x - cx
    const dy = p.y - cy
    x = cx + dx * Math.cos(rad) - dy * Math.sin(rad)
    y = cy + dx * Math.sin(rad) + dy * Math.cos(rad)
  }
  return x >= layer.x && x <= layer.x + layer.width && y >= layer.y && y <= layer.y + layer.height
}

export function useDrawClipboard(core: DrawCore) {
  const { scene, view, marquee } = core
  let content: ClipboardContent | null = null
  // Operations decode images, so they are async; run them one at a time so a
  // fast Cmd+X, Cmd+V can't interleave.
  let queue: Promise<void> = Promise.resolve()

  function run(op: () => Promise<void> | void): Promise<void> {
    queue = queue.then(op).catch(err => {
      console.warn('[agentation] Draw clipboard operation failed', err)
    })
    return queue
  }

  // ---------------------------------------------------------------------------
  // Marquee tool
  // ---------------------------------------------------------------------------

  let drag: { layerId: string; start: Point; moved: boolean } | null = null

  /** The image layer a marquee can act on, or null if it is gone, hidden or rotated. */
  function marqueeLayer(m: DrawMarquee | null): ImageLayer | null {
    if (!m) return null
    const layer = scene.getLayer(m.layerId)
    if (!layer || layer.type !== 'image' || !layer.visible || layer.rotation) return null
    return layer
  }

  function marqueeBox(layer: ImageLayer, start: Point, p: Point): Box {
    const box = clampBox(boxFromPoints(start, p), layer)
    return snapBoxToPixels(box, layer, layer.dpr)
  }

  core.registerTool('marquee', {
    cursor: () => 'crosshair',
    onPointerDown(e, p) {
      if (e.button !== 0) return
      drag = null
      marquee.value = null
      const target = [...scene.layers.value].reverse().find(l => l.type === 'image' && l.visible && containsPoint(l, p))
      // Experimental: rotated image layers aren't supported.
      if (!target || target.rotation) return
      scene.clearSelection()
      drag = { layerId: target.id, start: p, moved: false }
    },
    onPointerMove(_e, p) {
      if (!drag) return
      const layer = scene.getLayer(drag.layerId)
      if (!layer || layer.type !== 'image') return
      if (!drag.moved) {
        const travel = Math.hypot(p.x - drag.start.x, p.y - drag.start.y) * view.zoom.value
        if (travel < DRAG_THRESHOLD) return
        drag.moved = true
      }
      marquee.value = { layerId: layer.id, ...marqueeBox(layer, drag.start, p) }
    },
    onPointerUp(_e, p) {
      if (!drag) return
      const { layerId, start, moved } = drag
      drag = null
      const layer = scene.getLayer(layerId)
      // A click without a drag clears the marquee.
      if (!moved || !layer || layer.type !== 'image') {
        marquee.value = null
        return
      }
      const box = marqueeBox(layer, start, p)
      marquee.value = box.width > 0 && box.height > 0 ? { layerId, ...box } : null
    },
  })

  // Undo can remove or rotate the marquee's layer out from under it.
  watch(scene.layers, () => {
    if (marquee.value && !marqueeLayer(marquee.value)) marquee.value = null
  })

  // ---------------------------------------------------------------------------
  // Pixel operations on the marquee area
  // ---------------------------------------------------------------------------

  type Area = { layer: ImageLayer; img: HTMLImageElement; rect: PixelRect; box: Box; scale: number }

  /** Decode the marquee's layer and map the marquee to its pixels. Null if there's nothing to act on. */
  async function readArea(): Promise<Area | null> {
    const layer = marqueeLayer(marquee.value)
    const m = marquee.value
    if (!layer || !m) return null
    const img = await loadImage(layer.src)
    const w = img.naturalWidth
    const h = img.naturalHeight
    const rect = sceneBoxToPixelRect(m, layer, w, h)
    if (rect.width === 0 || rect.height === 0) return null
    return { layer, img, rect, box: pixelRectToSceneBox(rect, layer, w, h), scale: w / layer.width }
  }

  /** Fill the area with its ring colour. One undo step. Skipped if the layer changed meanwhile. */
  function fillArea(area: Area): void {
    const src = fillAreaDataUrl(area.img, area.rect)
    const current = scene.getLayer(area.layer.id)
    if (!current || current.type !== 'image' || current.src !== area.layer.src) return
    scene.history.record()
    scene.updateLayer(area.layer.id, { src })
  }

  function pixelsOf(area: Area, fromCut: boolean): ClipboardContent {
    return { kind: 'pixels', src: cropToDataUrl(area.img, area.rect), box: area.box, dpr: area.scale, fromCut }
  }

  /** Add an image layer of clipboard pixels at `box`, select it and go back to Select. */
  function addPixels(pixels: { src: string; box: Box; dpr: number }, role: 'cut' | 'image'): void {
    const partial = { type: 'image' as const, role, src: pixels.src, dpr: pixels.dpr, ...pixels.box }
    const layer = scene.addLayer<ImageLayer>(partial as NewLayer & { type: 'image' })
    scene.select([layer.id])
    core.setTool('select')
  }

  // ---------------------------------------------------------------------------
  // Layer operations on the selection
  // ---------------------------------------------------------------------------

  /** Selected layers in stacking order (bottom first), never the screenshot. */
  function selectedInOrder(): DrawLayer[] {
    const ids = new Set(scene.selection.value)
    const shotId = scene.screenshot.value?.id
    return scene.layers.value.filter(l => ids.has(l.id) && l.id !== shotId)
  }

  /** Re-add copies of `layers` shifted by (dx, dy), selected. One undo step. */
  function addLayerCopies(layers: DrawLayer[], dx: number, dy: number): void {
    if (layers.length === 0) return
    scene.history.record()
    const ids: string[] = []
    for (const source of layers) {
      // Fresh id and name: addLayer numbers it ("Rectangle 3"); text layers keep their text.
      const { id: _id, name: _name, renamed: _renamed, ...rest } = cloneLayer(source)
      const partial = { ...rest, x: rest.x + dx, y: rest.y + dy, visible: true, locked: false }
      ids.push(scene.addLayer(partial as NewLayer & { type: DrawLayer['type'] }, { record: false }).id)
    }
    scene.select(ids)
  }

  // ---------------------------------------------------------------------------
  // Public operations
  // ---------------------------------------------------------------------------

  function cut(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (!area) return
        content = pixelsOf(area, true)
        fillArea(area)
        return
      }
      const layers = selectedInOrder()
      if (layers.length === 0) return
      content = { kind: 'layers', layers: layers.map(cloneLayer) }
      scene.removeLayers(layers.map(l => l.id))
    })
  }

  function copy(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (area) content = pixelsOf(area, false)
        return
      }
      const layers = selectedInOrder()
      if (layers.length > 0) content = { kind: 'layers', layers: layers.map(cloneLayer) }
    })
  }

  function paste(): Promise<void> {
    return run(() => {
      const c = content
      if (!c) return
      if (c.kind === 'pixels') {
        addPixels(c, c.fromCut ? 'cut' : 'image')
        return
      }
      addLayerCopies(c.layers, 0, 0)
    })
  }

  function duplicate(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (!area) return
        const box = { ...area.box, x: area.box.x + DUPLICATE_OFFSET, y: area.box.y + DUPLICATE_OFFSET }
        addPixels({ src: cropToDataUrl(area.img, area.rect), dpr: area.scale, box }, 'image')
        return
      }
      addLayerCopies(selectedInOrder(), DUPLICATE_OFFSET, DUPLICATE_OFFSET)
    })
  }

  function deleteSelection(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (area) fillArea(area)
        return
      }
      if (scene.selection.value.length > 0) scene.removeLayers([...scene.selection.value])
    })
  }

  return { cut, copy, paste, duplicate, deleteSelection }
}
