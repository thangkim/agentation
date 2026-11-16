// =============================================================================
// Draw mode — marquee (pixel selection) and internal clipboard
// =============================================================================
//
// Registers the 'marquee' tool (M) on the core. One rectangle, tied to one
// image layer: the selected raster layer, or the screenshot when no layer is
// selected. Drag to select, drag inside to move the outline, drag a handle to
// resize it, click outside to clear it. It never changes pixels by itself, it
// survives tool changes, and every change is an undo step.
//
// Operations act on the marquee when there is one, otherwise on the selected
// layers:
//
//   cut()          area: pixels to clipboard, hole left    layers: to clipboard, removed
//   copy()         area: pixels copied                      layers: copied
//   paste()        new image layer / layers in the original position, selected
//   copyToLayer()  Cmd+J: area to a new layer on top, in place   layers: duplicated
//   duplicate()    Cmd+D: layers offset 10px, selected
//   deselect()     Cmd+D with a marquee: clears it
//   deleteSelection()  area: hole left   layers: removed
//   lift()         Select-drag inside the marquee: the area becomes a new
//                  layer on top and leaves a hole behind
//
// A hole is filled with the most common colour in a 2px ring just outside the
// area. Each operation is one undo step.
//
// System clipboard: copy and cut also write to it (the area's PNG for pixels,
// plus a text marker that identifies our own content). Cmd+V reads the paste
// event: an image that isn't ours (a screenshot from the OS, another app, a
// browser) becomes a new image layer, centred in view and fitted to the
// screenshot; anything else pastes the internal clipboard.
//
// The marquee works on unrotated image layers only.
//

import { watch } from 'vue'
import type { Box, DrawLayer, DrawMarquee, ImageLayer, Point } from './types'
import type { DrawCore } from './use-draw-session'
import type { NewLayer } from './use-draw-scene'
import {
  HANDLE_HIT,
  handleCursor,
  handleLocal,
  pointInRotatedBox,
  resizeBox,
  visibleHandles,
  type ResizeHandle,
} from './geometry'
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

/** Text written next to our own copies, so a paste can tell them from images copied elsewhere. */
const CLIP_MARKER = 'agentation-draw-clip:'
/** A pasted image is fitted inside this share of the screenshot. */
const PASTE_FIT = 0.8

type ClipboardContent =
  | { kind: 'pixels'; src: string; box: Box; dpr: number; fromCut: boolean }
  | { kind: 'layers'; layers: DrawLayer[] }

/** Offset of a duplicate, scene px. */
const DUPLICATE_OFFSET = 10
/** On-screen px the pointer must travel before a press becomes a marquee drag. */
const DRAG_THRESHOLD = 3

function dataUrlToBlob(url: string): Blob | null {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url)
  if (!m) return null
  const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: m[1] })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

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
  let token = ''
  let tokenSeq = 0
  // Operations decode images, so they are async; run them one at a time so a
  // fast Cmd+X, Cmd+V can't interleave.
  let queue: Promise<void> = Promise.resolve()

  /** Keep `next` as the internal clipboard and mirror it to the system clipboard (best effort). */
  function setContent(next: ClipboardContent): void {
    content = next
    token = `${Date.now().toString(36)}-${++tokenSeq}`
    void writeSystemClipboard(next, token)
  }

  async function writeSystemClipboard(c: ClipboardContent, tok: string): Promise<void> {
    try {
      const items: Record<string, Blob> = { 'text/plain': new Blob([CLIP_MARKER + tok], { type: 'text/plain' }) }
      if (c.kind === 'pixels') {
        const png = dataUrlToBlob(c.src)
        if (png) items['image/png'] = png
      }
      await navigator.clipboard.write([new ClipboardItem(items)])
    } catch {
      // Clipboard blocked or unsupported: the internal clipboard still works.
    }
  }

  function run(op: () => Promise<void> | void): Promise<void> {
    queue = queue.then(op).catch(err => {
      console.warn('[agentation] Draw clipboard operation failed', err)
    })
    return queue
  }

  // ---------------------------------------------------------------------------
  // Marquee tool
  // ---------------------------------------------------------------------------

  type MarqueeDrag =
    | { kind: 'new'; layerId: string; start: Point; moved: boolean; recorded: boolean; hadMarquee: boolean }
    | { kind: 'move'; layerId: string; start: Point; origin: Box; recorded: boolean }
    | { kind: 'resize'; layerId: string; handle: ResizeHandle; origin: Box; recorded: boolean }

  let drag: MarqueeDrag | null = null
  let hoverCursor = 'crosshair'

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

  /**
   * The layer a new marquee goes on. With the M tool: the one selected raster
   * layer, or the screenshot when none is selected; null (nothing happens) for
   * several layers, a shape, text or a rotated image. With Select dragging over
   * an image: the topmost unrotated image under the pointer.
   */
  function targetLayer(p: Point): ImageLayer | null {
    let layer: DrawLayer | undefined
    if (core.tool.value === 'marquee') {
      const sel = scene.selectedLayers.value
      layer = sel.length === 0 ? scene.screenshot.value : sel.length === 1 ? sel[0] : undefined
    } else {
      layer = [...scene.layers.value].reverse().find(l => l.type === 'image' && l.visible && containsPoint(l, p))
    }
    return layer && layer.type === 'image' && layer.visible && !layer.rotation ? layer : null
  }

  function handleAt(p: Point, m: Box): ResizeHandle | null {
    const zoom = view.zoom.value
    const r = HANDLE_HIT / zoom
    for (const h of visibleHandles(m, zoom, false)) {
      const at = handleLocal(m, h)
      if (Math.abs(p.x - (m.x + at.x)) <= r && Math.abs(p.y - (m.y + at.y)) <= r) return h
    }
    return null
  }

  function boxOf(m: DrawMarquee): Box {
    return { x: m.x, y: m.y, width: m.width, height: m.height }
  }

  function ensureRecorded(d: { recorded: boolean }): void {
    if (d.recorded) return
    scene.history.record()
    d.recorded = true
  }

  /** Set the marquee to `box` unless it already is there; the first change records the undo step. */
  function applyBox(d: Exclude<MarqueeDrag, { kind: 'new' }>, box: Box): void {
    const m = marquee.value
    if (!m || (m.x === box.x && m.y === box.y && m.width === box.width && m.height === box.height)) return
    ensureRecorded(d)
    marquee.value = { layerId: m.layerId, ...box }
  }

  function updateHover(p: Point): void {
    if (core.tool.value !== 'marquee') return
    const m = marquee.value
    if (m && marqueeLayer(m)) {
      const h = handleAt(p, m)
      if (h) {
        hoverCursor = handleCursor(h, 0)
        return
      }
      if (pointInRotatedBox(p, m, 0, 0)) {
        hoverCursor = 'move'
        return
      }
    }
    hoverCursor = targetLayer(p) ? 'crosshair' : 'not-allowed'
  }

  core.registerTool('marquee', {
    cursor: () => {
      if (drag?.kind === 'move') return 'move'
      if (drag?.kind === 'resize') return handleCursor(drag.handle, 0)
      return hoverCursor
    },
    onPointerDown(e, p) {
      if (e.button !== 0) return
      drag = null
      const m = marquee.value
      const current = marqueeLayer(m)
      if (core.tool.value === 'marquee' && m && current) {
        const handle = handleAt(p, m)
        if (handle) {
          drag = { kind: 'resize', layerId: current.id, handle, origin: boxOf(m), recorded: false }
          return
        }
        if (pointInRotatedBox(p, m, 0, 0)) {
          drag = { kind: 'move', layerId: current.id, start: p, origin: boxOf(m), recorded: false }
          return
        }
      }
      const target = targetLayer(p)
      if (!target) return
      drag = { kind: 'new', layerId: target.id, start: p, moved: false, recorded: false, hadMarquee: !!m }
    },
    onPointerMove(e, p) {
      const d = drag
      if (!d) return updateHover(p)
      const layer = scene.getLayer(d.layerId)
      if (!layer || layer.type !== 'image') return
      const travel = (a: Point) => Math.hypot(p.x - a.x, p.y - a.y) * view.zoom.value

      if (d.kind === 'new') {
        if (!d.moved) {
          if (travel(d.start) < DRAG_THRESHOLD) return
          d.moved = true
          ensureRecorded(d)
        }
        marquee.value = { layerId: layer.id, ...marqueeBox(layer, d.start, p) }
        return
      }

      if (d.kind === 'move') {
        if (!d.recorded && travel(d.start) < DRAG_THRESHOLD) return
        const { width, height } = d.origin
        const x = Math.min(Math.max(d.origin.x + p.x - d.start.x, layer.x), layer.x + layer.width - width)
        const y = Math.min(Math.max(d.origin.y + p.y - d.start.y, layer.y), layer.y + layer.height - height)
        applyBox(d, snapBoxToPixels({ x, y, width, height }, layer, layer.dpr))
        return
      }

      const r = resizeBox(d.origin, 0, d.handle, p, e.shiftKey, e.altKey)
      const box = snapBoxToPixels(clampBox(r.box, layer), layer, layer.dpr)
      if (box.width > 0 && box.height > 0) applyBox(d, box)
    },
    onPointerUp(_e, p) {
      const d = drag
      drag = null
      if (!d || d.kind !== 'new') return
      const layer = scene.getLayer(d.layerId)
      if (!d.moved || !layer || layer.type !== 'image') {
        // A click without a drag clears the marquee.
        if (marquee.value) {
          if (!d.recorded) scene.history.record()
          marquee.value = null
        }
        return
      }
      const box = marqueeBox(layer, d.start, p)
      if (box.width > 0 && box.height > 0) {
        marquee.value = { layerId: layer.id, ...box }
        return
      }
      if (!d.hadMarquee) scene.history.dropLast()
      marquee.value = null
    },
    onCancel() {
      const d = drag
      drag = null
      if (!d) return false
      if (d.recorded) scene.history.cancel()
      return true
    },
  })

  // The marquee is tied to one layer: picking any other layer drops it.
  watch(scene.selection, sel => {
    const m = marquee.value
    if (m && sel.length > 0 && !(sel.length === 1 && sel[0] === m.layerId)) marquee.value = null
  })

  // Undo can remove or rotate the marquee's layer out from under it.
  watch(scene.layers, () => {
    if (marquee.value && !marqueeLayer(marquee.value)) marquee.value = null
  })

  // ---------------------------------------------------------------------------
  // Pixel operations on the marquee area
  // ---------------------------------------------------------------------------

  type Area = { layer: ImageLayer; img: HTMLImageElement; rect: PixelRect; box: Box; scale: number }

  let decoded: { src: string; img: HTMLImageElement } | null = null

  async function decode(src: string): Promise<HTMLImageElement> {
    if (decoded?.src === src) return decoded.img
    const img = await loadImage(src)
    decoded = { src, img }
    return img
  }

  /** Decode the marquee's layer and map the marquee to its pixels. Null if there's nothing to act on. */
  async function readArea(): Promise<Area | null> {
    await scene.whenShotReady()
    const layer = marqueeLayer(marquee.value)
    const m = marquee.value
    if (!layer || !m) return null
    const img = await decode(layer.src)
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
        setContent(pixelsOf(area, true))
        fillArea(area)
        return
      }
      const layers = selectedInOrder()
      if (layers.length === 0) return
      setContent({ kind: 'layers', layers: layers.map(cloneLayer) })
      scene.removeLayers(layers.map(l => l.id))
    })
  }

  function copy(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (area) setContent(pixelsOf(area, false))
        return
      }
      const layers = selectedInOrder()
      if (layers.length > 0) setContent({ kind: 'layers', layers: layers.map(cloneLayer) })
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

  /** An image from outside (OS screenshot, another app) as a new image layer. */
  async function pasteImage(blob: Blob): Promise<void> {
    const src = await blobToDataUrl(blob)
    const img = await loadImage(src)
    const nw = img.naturalWidth
    const nh = img.naturalHeight
    const shot = scene.screenshot.value
    if (!nw || !nh || !shot) return
    const dpr = window.devicePixelRatio || 1
    const fit = Math.min(1, (shot.width * PASTE_FIT) / (nw / dpr), (shot.height * PASTE_FIT) / (nh / dpr))
    const width = (nw / dpr) * fit
    const height = (nh / dpr) * fit
    const rect = view.stageEl.value?.getBoundingClientRect()
    const centre = rect
      ? view.screenToScene(rect.left + rect.width / 2, rect.top + rect.height / 2)
      : { x: shot.x + shot.width / 2, y: shot.y + shot.height / 2 }
    addPixels({ src, dpr: nw / width, box: { x: centre.x - width / 2, y: centre.y - height / 2, width, height } }, 'image')
  }

  /**
   * Cmd+V from the browser's paste event. Returns false when it has nothing to
   * paste, so the caller can leave the event alone.
   */
  function pasteFromEvent(e: ClipboardEvent): boolean {
    const data = e.clipboardData
    const file = Array.from(data?.items ?? [])
      .find(item => item.kind === 'file' && item.type.startsWith('image/'))
      ?.getAsFile()
    const ours = !!token && (data?.getData('text/plain') ?? '') === CLIP_MARKER + token
    if (file && !ours) {
      void run(() => pasteImage(file))
      return true
    }
    if (!content) return false
    void paste()
    return true
  }

  /** Cmd+D: copies of the selected layers, offset a little. */
  function duplicate(): Promise<void> {
    return run(() => {
      addLayerCopies(selectedInOrder(), DUPLICATE_OFFSET, DUPLICATE_OFFSET)
    })
  }

  /** Cmd+J: the marquee area as a new layer on top, exactly where it is; without a marquee, duplicate the layers. */
  function copyToLayer(): Promise<void> {
    return run(async () => {
      if (marquee.value) {
        const area = await readArea()
        if (!area) return
        addPixels({ src: cropToDataUrl(area.img, area.rect), dpr: area.scale, box: area.box }, 'image')
        return
      }
      addLayerCopies(selectedInOrder(), DUPLICATE_OFFSET, DUPLICATE_OFFSET)
    })
  }

  /** Cmd+D with a marquee: clear it. Returns false when there was none. */
  function deselect(): boolean {
    if (!marquee.value) return false
    scene.history.record()
    marquee.value = null
    return true
  }

  /**
   * Take the marquee's pixels out of its layer into a new layer on top, in the
   * same place, and leave a hole (ring colour) behind. The marquee is spent and
   * the new layer is selected. One undo step. Resolves with the new layer's id.
   */
  function lift(): Promise<string | null> {
    let id: string | null = null
    return run(async () => {
      const area = await readArea()
      if (!area) return
      const current = scene.getLayer(area.layer.id)
      if (!current || current.type !== 'image' || current.src !== area.layer.src) return
      scene.history.record()
      scene.updateLayer(area.layer.id, { src: fillAreaDataUrl(area.img, area.rect) })
      const layer = scene.addLayer<ImageLayer>(
        { type: 'image', role: 'cut', src: cropToDataUrl(area.img, area.rect), dpr: area.scale, ...area.box } as NewLayer & { type: 'image' },
        { record: false },
      )
      marquee.value = null
      scene.select([layer.id])
      id = layer.id
    }).then(() => id)
  }
  core.registerLifter(lift)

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

  return { cut, copy, paste, pasteFromEvent, duplicate, copyToLayer, deselect, lift, deleteSelection }
}
