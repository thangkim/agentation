// =============================================================================
// Draw mode — tools: select and transform, pen, shapes, text
// =============================================================================
//
// Registers pointer handlers on the core for 'select', 'pen', 'rect',
// 'ellipse', 'line', 'arrow' and 'text'. ('marquee' is registered by the
// clipboard, 'zoom' is handled by the stage.)
//
// With a pixel selection (marquee) on screen, a Select-drag lifts its pixels
// into a new layer and moves that (see 'lift' below).
//
// After a shape or text box is placed, the tool returns to Select with the
// new layer selected. Pen stays on Pen.
//
// The stage also routes hover moves (no button down) to onPointerMove, so
// every handler checks its own `gesture` before acting on a move.
//
// Undo: gestures record lazily, on their first real change, so a click that
// changes nothing leaves no step. Esc mid-gesture restores with
// history.cancel(). A text edit session records once when it starts.
//

import { computed, ref, shallowRef, watch } from 'vue'
import type { Box, DrawLayer, DrawShape, LineLayer, PenLayer, Point, TextLayer } from './types'
import type { DrawCore } from './use-draw-session'
import {
  HANDLE_DIR,
  angleDeg,
  boxCenter,
  boxFromPoints,
  fromLocal,
  ROTATE_CURSOR,
  boxesIntersect,
  chaikin,
  cornerScale,
  curveMidpoints,
  dragBox,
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
  scaleFontSize,
  scalePoints,
  snapAngle,
  snapLineEnd,
  thinPoints,
  toLocal,
  unionBounds,
  visibleHandles,
  type ResizeHandle,
  type TextLayout,
  type TextMeasurer,
  type TransformHandle,
} from './geometry'

export type DrawTools = ReturnType<typeof useDrawTools>

/** Screen px a pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 3
/** Screen px tolerance for hitting strokes. */
const HIT_TOLERANCE = 4
/** Screen px around a line's point or middle dot where a press grabs it. */
const DOT_HIT = 7

const isLineLayer = (l: DrawLayer | null | undefined): l is LineLayer => l?.type === 'line' || l?.type === 'arrow'

// -----------------------------------------------------------------------------
// Text measuring (DOM): one canvas, cached per font and line
// -----------------------------------------------------------------------------

let measureCtx: CanvasRenderingContext2D | null = null
const measureCache = new Map<string, { width: number; ascent: number; descent: number }>()

const canvasMeasure: TextMeasurer = (line, font) => {
  const key = `${font}|${line}`
  const hit = measureCache.get(key)
  if (hit) return hit
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return { width: line.length * 8, ascent: 0, descent: 0 }
  measureCtx.font = font
  const m = measureCtx.measureText(line)
  const result = { width: m.width, ascent: m.fontBoundingBoxAscent ?? 0, descent: m.fontBoundingBoxDescent ?? 0 }
  if (measureCache.size > 2000) measureCache.clear()
  measureCache.set(key, result)
  return result
}

/** Layout of a text layer's text at a font size (used by DrawLayerView too). */
export function measureTextLayout(text: string, fontSize: number): TextLayout {
  return layoutText(text, fontSize, canvasMeasure)
}

// -----------------------------------------------------------------------------

type Gesture =
  | { kind: 'move'; start: Point; ids: string[]; origins: Map<string, Point>; recorded: boolean; moved: boolean; clickedId: string | null }
  | { kind: 'resize'; handle: ResizeHandle; layer0: DrawLayer; recorded: boolean }
  | { kind: 'rotate'; layer0: DrawLayer; startAngle: number; recorded: boolean }
  | { kind: 'band'; start: Point; base: string[]; additive: boolean }
  | { kind: 'lift'; start: Point; down: PointerEvent; started: boolean; latest: Point; latestEvent: PointerEvent; cancelled: boolean }
  | { kind: 'vertex'; layer0: LineLayer; index: number; start: Point; recorded: boolean; moved: boolean }
  | { kind: 'shape'; type: DrawShape; start: Point; layerId: string | null }
  | { kind: 'pen'; raw: Point[]; layerId: string | null }

type EditState = { id: string; text: string; style: string; placed: boolean }

/** What DrawTransformBox draws around the selection, in scene px. */
export type SelectionFrame = {
  box: Box
  rotation: number
  /** Text layers get a dashed outline. */
  dashed: boolean
  handles: ResizeHandle[]
  rotate: boolean
  /** Lines and arrows are edited through their points: no outline, no box handles. */
  bare: boolean
}

/** The points of a line or arrow on show, and the dots between them, in scene px. */
export type LineDots = { id: string; points: Point[]; mids: Point[] }

type DotHit = { layer: LineLayer; kind: 'point' | 'mid'; index: number }

export function useDrawTools(core: DrawCore) {
  const { scene, view, editingTextId } = core

  /** A pointer gesture (draw, move, resize, rotate) is in progress. */
  const gesturing = ref(false)
  /** Box-select rubber band, scene px. */
  const band = ref<Box | null>(null)
  /** Layer under the pointer with the Select tool (for a hover outline). */
  const hoverId = ref<string | null>(null)
  /** Line or arrow under the pointer, selected or not: its points show. */
  const hoverLineId = ref<string | null>(null)

  let gesture: Gesture | null = null
  let hoverCursor = 'default'
  const editState = shallowRef<EditState | null>(null)

  const tol = () => HIT_TOLERANCE / view.zoom.value
  const dragged = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y) * view.zoom.value >= DRAG_THRESHOLD

  function setGesture(g: Gesture | null): void {
    gesture = g
    gesturing.value = !!g
  }

  // ---------------------------------------------------------------------------
  // Selection frame and hit testing
  // ---------------------------------------------------------------------------

  const frame = computed<SelectionFrame | null>(() => {
    const selected = scene.selectedLayers.value
    if (selected.length === 0) return null
    if (selected.length > 1) {
      const box = unionBounds(selected.map(l => rotatedBounds(l, l.rotation)))
      return box ? { box, rotation: 0, dashed: false, handles: [], rotate: false, bare: false } : null
    }
    const layer = selected[0]
    const editing = editingTextId.value === layer.id
    const interactive = core.tool.value === 'select' && !editing
    const isText = layer.type === 'text'
    const isLine = isLineLayer(layer)
    return {
      box: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
      rotation: layer.rotation,
      dashed: isText,
      handles: interactive && !isLine ? visibleHandles(layer, view.zoom.value, isText) : [],
      rotate: interactive && !isLine,
      bare: isLine,
    }
  })

  /** The line or arrow whose points are on show: the one selected alone, else the one under the pointer. */
  function dotsLayer(): LineLayer | null {
    if (core.tool.value !== 'select' || editingTextId.value) return null
    const sel = scene.selectedLayers.value
    if (sel.length === 1 && isLineLayer(sel[0])) return sel[0]
    const hovered = hoverLineId.value ? scene.getLayer(hoverLineId.value) : undefined
    return isLineLayer(hovered) && hovered.visible && scene.isEditable(hovered) ? hovered : null
  }

  const lineDots = computed<LineDots | null>(() => {
    const layer = dotsLayer()
    if (!layer) return null
    const toScene = (q: Point) => fromLocal(q, layer, layer.rotation)
    return {
      id: layer.id,
      points: layer.points.map(toScene),
      // The dots between points hide while one is being dragged.
      mids: gesturing.value ? [] : curveMidpoints(layer.points).map(toScene),
    }
  })

  /** A point or middle dot of the line on show under `p`. Points win over dots. */
  function dotAt(p: Point): DotHit | null {
    const layer = dotsLayer()
    if (!layer) return null
    const r = DOT_HIT / view.zoom.value
    const q = toLocal(p, layer, layer.rotation)
    const near = (a: Point) => Math.hypot(q.x - a.x, q.y - a.y) <= r
    const pi = layer.points.findIndex(near)
    if (pi >= 0) return { layer, kind: 'point', index: pi }
    const mi = curveMidpoints(layer.points).findIndex(near)
    return mi >= 0 ? { layer, kind: 'mid', index: mi } : null
  }

  /** Grab a point, or insert a new one at a middle dot and grab that. */
  function startDot(hit: DotHit, p: Point): void {
    const layer0 = JSON.parse(JSON.stringify(hit.layer)) as LineLayer
    scene.select([layer0.id])
    if (hit.kind === 'point') {
      setGesture({ kind: 'vertex', layer0, index: hit.index, start: p, recorded: false, moved: false })
      return
    }
    const g: Extract<Gesture, { kind: 'vertex' }> = { kind: 'vertex', layer0, index: hit.index + 1, start: p, recorded: false, moved: true }
    ensureRecorded(g)
    const points = [...layer0.points]
    points.splice(g.index, 0, curveMidpoints(layer0.points)[hit.index])
    const patch = refitLinePoints(layer0, layer0.rotation, points)
    scene.updateLayer(layer0.id, patch)
    g.layer0 = { ...layer0, ...patch }
    setGesture(g)
  }

  function removePoint(hit: DotHit): void {
    const { layer } = hit
    if (hit.kind !== 'point' || hit.index === 0 || hit.index === layer.points.length - 1) return
    scene.history.record()
    core.marquee.value = null
    scene.updateLayer(layer.id, refitLinePoints(layer, layer.rotation, layer.points.filter((_, i) => i !== hit.index)))
  }

  /**
   * Topmost selectable mark under `p`. Image layers (the screenshot, pasted or
   * lifted pixels) are never picked from the stage: Select reaches an image
   * only through a pixel selection (the Marquee tool), via the lift below, or
   * through the layers panel.
   */
  function layerAt(p: Point): DrawLayer | null {
    const layers = scene.layers.value
    for (let i = layers.length - 1; i >= 1; i--) {
      const layer = layers[i]
      if (layer.type !== 'image' && scene.isEditable(layer) && hitLayer(layer, p, tol())) return layer
    }
    return null
  }

  function handleAt(p: Point): TransformHandle | null {
    const f = frame.value
    if (!f || (f.handles.length === 0 && !f.rotate)) return null
    const layer = scene.selectedLayers.value[0]
    const h = hitHandle(p, f.box, f.rotation, view.zoom.value, layer.type === 'text')
    if (h && h !== 'rotate' && !f.handles.includes(h)) return null
    return h
  }

  function inSelectionFrame(p: Point): boolean {
    const f = frame.value
    return !!f && pointInRotatedBox(p, f.box, f.rotation, tol())
  }

  // ---------------------------------------------------------------------------
  // Text
  // ---------------------------------------------------------------------------

  /** Box that fits `text` at `fontSize`, keeping the layer's top-left corner where it is. */
  function fittedBox(layer: TextLayer, text = layer.text, fontSize = layer.style.fontSize): Box {
    const lay = measureTextLayout(text, fontSize)
    return resizeAnchored(layer, layer.rotation, lay.width, lay.height, 0, 0)
  }

  /** Font size changes from the toolbar, undo and redo can leave a text box off its text: refit. */
  watch(scene.layers, layers => {
    for (const layer of layers) {
      if (layer.type !== 'text') continue
      const box = fittedBox(layer)
      if (Math.abs(box.width - layer.width) > 0.5 || Math.abs(box.height - layer.height) > 0.5) {
        scene.updateLayer(layer.id, box)
      }
    }
  })

  // Session reset clears editingTextId directly; drop the edit state with it.
  watch(editingTextId, id => {
    if (!id) editState.value = null
  })

  function startEditing(id: string, placed: boolean): void {
    const layer = scene.getLayer(id)
    if (!layer || layer.type !== 'text') return
    editState.value = { id, text: layer.text, style: JSON.stringify(layer.style), placed }
    scene.select([id])
    editingTextId.value = id
  }

  /** Start editing a text layer in place (double-click, or right after placing). */
  function editText(id: string): void {
    if (editingTextId.value === id) return
    finishEditing()
    const layer = scene.getLayer(id)
    if (!layer || layer.type !== 'text' || !scene.isEditable(layer)) return
    scene.history.record()
    startEditing(id, false)
  }

  /** The editor's text changed. */
  function onEditorInput(id: string, text: string): void {
    if (editingTextId.value !== id) return
    const layer = scene.getLayer(id)
    if (!layer || layer.type !== 'text') return
    scene.updateLayer(id, { text, ...fittedBox(layer, text) })
  }

  /**
   * Leave text editing. An empty text layer is removed. One undo step per
   * session: none when a new box stays empty or an existing text is unchanged.
   */
  function finishEditing(): boolean {
    const id = editingTextId.value
    if (!id) return false
    const st = editState.value
    editingTextId.value = null
    editState.value = null
    const active = document.activeElement as HTMLElement | null
    if (active?.closest?.('[data-draw-text-editor]')) active.blur()

    const layer = scene.getLayer(id)
    if (!st || st.id !== id || !layer || layer.type !== 'text') return true
    // A style change made while editing recorded its own step on top of ours;
    // then only remove, never pop, so the history stays consistent.
    const clean = JSON.stringify(layer.style) === st.style
    const empty = layer.text.trim() === ''
    if (empty) {
      if (st.placed && clean) {
        scene.history.cancel()
        scene.pruneSelection()
      } else {
        scene.removeLayers([id], { record: false })
      }
    } else if (!st.placed && clean && layer.text === st.text) {
      scene.history.dropLast()
    }
    return true
  }

  function placeText(p: Point): void {
    const fontSize = core.style.value.fontSize
    const lay = measureTextLayout('', fontSize)
    const layer = scene.addLayer<TextLayer>({
      type: 'text',
      text: '',
      x: p.x,
      y: p.y - lay.lineHeight / 2,
      width: lay.width,
      height: lay.height,
    })
    core.setTool('select')
    startEditing(layer.id, true)
  }

  // ---------------------------------------------------------------------------
  // Select tool: click, box select, move, resize, rotate
  // ---------------------------------------------------------------------------

  function startMove(p: Point, clickedId: string | null): void {
    const ids = scene.selection.value.slice()
    const origins = new Map<string, Point>()
    for (const id of ids) {
      const l = scene.getLayer(id)
      if (l) origins.set(id, { x: l.x, y: l.y })
    }
    setGesture({ kind: 'move', start: p, ids, origins, recorded: false, moved: false, clickedId })
  }

  function selectDown(e: PointerEvent, p: Point): void {
    const handle = scene.selectedLayers.value.length === 1 ? handleAt(p) : null
    if (handle) {
      const layer0 = JSON.parse(JSON.stringify(scene.selectedLayers.value[0])) as DrawLayer
      if (handle === 'rotate') {
        setGesture({ kind: 'rotate', layer0, startAngle: angleDeg(boxCenter(layer0), p), recorded: false })
      } else {
        setGesture({ kind: 'resize', handle, layer0, recorded: false })
      }
      return
    }

    const dot = dotAt(p)
    if (dot) {
      startDot(dot, p)
      return
    }

    // With a pixel selection, dragging anywhere lifts its pixels, like Photoshop's Move tool.
    // A click that never drags falls through to the normal click below.
    if (core.marquee.value && !e.shiftKey && !handle) {
      setGesture({ kind: 'lift', start: p, down: e, started: false, latest: p, latestEvent: e, cancelled: false })
      return
    }

    const hit = layerAt(p)
    if (hit) {
      core.marquee.value = null
      if (e.shiftKey) {
        scene.select([hit.id], true)
        return
      }
      const inSelection = scene.selection.value.includes(hit.id)
      if (!inSelection) scene.select([hit.id])
      startMove(p, inSelection ? hit.id : null)
      return
    }
    if (!e.shiftKey && inSelectionFrame(p)) {
      startMove(p, null)
      return
    }
    const base = e.shiftKey ? scene.selection.value.slice() : []
    if (!e.shiftKey) {
      scene.clearSelection()
      core.marquee.value = null
    }
    setGesture({ kind: 'band', start: p, base, additive: e.shiftKey })
  }

  function ensureRecorded(g: { recorded: boolean }): void {
    if (g.recorded) return
    scene.history.record()
    g.recorded = true
    // Moving, resizing or rotating a layer leaves a pixel selection on it misplaced.
    core.marquee.value = null
  }

  function selectMove(e: PointerEvent, p: Point): void {
    const g = gesture
    if (!g) return selectHover(p)

    if (g.kind === 'move') {
      if (!g.moved && !dragged(g.start, p)) return
      g.moved = true
      ensureRecorded(g)
      let dx = p.x - g.start.x
      let dy = p.y - g.start.y
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      for (const [id, o] of g.origins) scene.updateLayer(id, { x: o.x + dx, y: o.y + dy })
      return
    }

    if (g.kind === 'vertex') {
      if (!g.moved) {
        if (!dragged(g.start, p)) return
        g.moved = true
      }
      ensureRecorded(g)
      const l0 = g.layer0
      let q = toLocal(p, l0, l0.rotation)
      const last = l0.points.length - 1
      // Shift on an end point snaps it to 45° from its neighbour, as when drawing.
      const neighbour = g.index === 0 ? l0.points[1] : g.index === last ? l0.points[last - 1] : null
      if (e.shiftKey && neighbour) q = snapLineEnd(neighbour, q)
      scene.updateLayer(l0.id, refitLinePoints(l0, l0.rotation, l0.points.map((pt, i) => (i === g.index ? q : pt))))
      return
    }

    if (g.kind === 'lift') {
      g.latest = p
      g.latestEvent = e
      if (g.started || !dragged(g.start, p)) return
      g.started = true
      void core.lift().then(id => finishLift(g, id))
      return
    }

    if (g.kind === 'rotate') {
      ensureRecorded(g)
      const delta = angleDeg(boxCenter(g.layer0), p) - g.startAngle
      const raw = g.layer0.rotation + delta
      scene.updateLayer(g.layer0.id, { rotation: e.shiftKey ? snapAngle(raw, 15) : normalizeDeg(raw) })
      return
    }

    if (g.kind === 'resize') {
      ensureRecorded(g)
      const l0 = g.layer0
      if (l0.type === 'text') {
        const s = cornerScale(l0, l0.rotation, g.handle, p, e.altKey)
        const fontSize = scaleFontSize(l0.style.fontSize, s)
        const lay = measureTextLayout(l0.text, fontSize)
        const { hx, hy } = HANDLE_DIR[g.handle]
        const ax = e.altKey ? 0.5 : hx === 1 ? 0 : 1
        const ay = e.altKey ? 0.5 : hy === 1 ? 0 : 1
        const box = resizeAnchored(l0, l0.rotation, lay.width, lay.height, ax, ay)
        scene.updateLayer(l0.id, { ...box, style: { ...l0.style, fontSize } })
        return
      }
      const r = resizeBox(l0, l0.rotation, g.handle, p, e.shiftKey, e.altKey)
      const patch: Partial<DrawLayer> = { ...r.box }
      if (l0.type === 'line' || l0.type === 'arrow') {
        ;(patch as Partial<LineLayer>).points = scalePoints(l0.points, l0.width, l0.height, r)
      } else if (l0.type === 'pen') {
        ;(patch as Partial<PenLayer>).points = scalePoints(l0.points, l0.width, l0.height, r)
      }
      scene.updateLayer(l0.id, patch)
      return
    }

    if (g.kind === 'band') {
      const box = boxFromPoints(g.start, p)
      band.value = box
      const hits = scene.layers.value
        .slice(1)
        .filter(l => l.type !== 'image' && scene.isEditable(l) && boxesIntersect(rotatedBounds(l, l.rotation), box))
        .map(l => l.id)
      scene.select(g.additive ? [...new Set([...g.base, ...hits])] : hits)
    }
  }

  function selectHover(p: Point): void {
    if (dotAt(p)) {
      hoverId.value = null
      hoverCursor = 'move'
      return
    }
    const handle = scene.selectedLayers.value.length === 1 ? handleAt(p) : null
    if (handle) {
      hoverId.value = null
      hoverLineId.value = null
      hoverCursor = handleCursor(handle, frame.value?.rotation ?? 0)
      return
    }
    if (core.marquee.value) {
      hoverId.value = null
      hoverLineId.value = null
      hoverCursor = 'move'
      return
    }
    const hit = layerAt(p)
    hoverLineId.value = isLineLayer(hit) ? hit.id : null
    hoverId.value = hit && !scene.selection.value.includes(hit.id) ? hit.id : null
    hoverCursor = hit && scene.selection.value.includes(hit.id) ? 'move' : 'default'
  }

  /**
   * The lift is done (it decodes the image, so it lands a moment after the
   * drag starts): the new layer is already selected. Catch it up to the pointer
   * and carry on as a move whose undo step is the lift's own.
   */
  function finishLift(g: Extract<Gesture, { kind: 'lift' }>, id: string | null): void {
    const layer = id ? scene.getLayer(id) : undefined
    if (!id || !layer) {
      if (gesture === g) setGesture(null)
      return
    }
    if (g.cancelled) {
      scene.history.cancel()
      scene.pruneSelection()
      return
    }
    const origin = { x: layer.x, y: layer.y }
    let dx = g.latest.x - g.start.x
    let dy = g.latest.y - g.start.y
    if (g.latestEvent.shiftKey) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0
      else dx = 0
    }
    scene.updateLayer(id, { x: origin.x + dx, y: origin.y + dy })
    if (gesture === g) {
      setGesture({ kind: 'move', start: g.start, ids: [id], origins: new Map([[id, origin]]), recorded: true, moved: true, clickedId: null })
    }
  }

  function selectUp(e?: PointerEvent, p?: Point): void {
    const g = gesture
    setGesture(null)
    band.value = null
    if (!g) return
    if (g.kind === 'lift') {
      if (g.started) return
      // Never dragged: an ordinary click. It picks a layer or clears the selection.
      core.marquee.value = null
      selectDown(g.down, g.start)
      selectUp(e, p)
      return
    }
    // Clicking one layer of a multi-selection without dragging selects just it.
    if (g.kind === 'move' && !g.moved && g.clickedId && scene.selection.value.length > 1) {
      scene.select([g.clickedId])
    }
    if (g.kind === 'rotate') hoverCursor = ROTATE_CURSOR
  }

  function selectDoubleClick(_e: MouseEvent, p: Point): void {
    const dot = dotAt(p)
    if (dot) return removePoint(dot)
    const hit = layerAt(p)
    if (hit?.type === 'text') editText(hit.id)
  }

  // ---------------------------------------------------------------------------
  // Shapes
  // ---------------------------------------------------------------------------

  function shapeGeometry(type: DrawShape, start: Point, p: Point, e: PointerEvent) {
    if (type === 'rect' || type === 'ellipse') return dragBox(start, p, e.shiftKey, e.altKey)
    const end = e.shiftKey ? snapLineEnd(start, p) : p
    const loc = localizePoints([start, end])
    return loc
  }

  function shapeMove(type: DrawShape, e: PointerEvent, p: Point): void {
    const g = gesture
    if (!g || g.kind !== 'shape') return
    if (!g.layerId && !dragged(g.start, p)) return
    const geo = shapeGeometry(type, g.start, p, e)
    if (!g.layerId) {
      const layer = type === 'rect' || type === 'ellipse'
        ? scene.addLayer({ type, ...geo })
        : scene.addLayer({ type, ...(geo as Box & { points: Point[] }) })
      g.layerId = layer.id
    } else {
      scene.updateLayer(g.layerId, geo)
    }
  }

  function shapeUp(type: DrawShape, e: PointerEvent, p: Point): void {
    const g = gesture
    if (!g || g.kind !== 'shape') return setGesture(null)
    shapeMove(type, e, p)
    setGesture(null)
    if (!g.layerId) return
    core.setTool('select')
    scene.select([g.layerId])
  }

  // ---------------------------------------------------------------------------
  // Pen
  // ---------------------------------------------------------------------------

  function penMove(p: Point): void {
    const g = gesture
    if (!g || g.kind !== 'pen') return
    const last = g.raw[g.raw.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) * view.zoom.value < 1) return
    g.raw.push(p)
    const loc = localizePoints(g.raw)
    if (!g.layerId) g.layerId = scene.addLayer({ type: 'pen', ...loc }).id
    else scene.updateLayer(g.layerId, loc)
  }

  function penUp(p: Point): void {
    const g = gesture
    setGesture(null)
    if (!g || g.kind !== 'pen') return
    if (!g.layerId) {
      // A click draws a dot.
      scene.addLayer({ type: 'pen', x: p.x, y: p.y, width: 0, height: 0, points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] })
      return
    }
    penMove(p)
    const smoothed = chaikin(thinPoints(g.raw, 2 / view.zoom.value), 2)
    scene.updateLayer(g.layerId, localizePoints(smoothed))
  }

  // ---------------------------------------------------------------------------
  // Registration
  // ---------------------------------------------------------------------------

  /** A press that arrives while a gesture is still open (its release was lost) ends it first. */
  function beginPress(): void {
    if (gesture) {
      const g = gesture
      setGesture(null)
      band.value = null
      if (g.kind === 'shape' && g.layerId) scene.select([g.layerId])
    }
  }

  core.registerTool('select', {
    onPointerDown: (e, p) => {
      beginPress()
      finishEditing()
      selectDown(e, p)
    },
    onPointerMove: selectMove,
    onPointerUp: (e, p) => selectUp(e, p),
    onDoubleClick: selectDoubleClick,
    cursor: () => {
      const g = gesture
      if (g?.kind === 'move' && g.moved) return 'move'
      if (g?.kind === 'lift' && g.started) return 'move'
      if (g?.kind === 'vertex') return 'move'
      if (g?.kind === 'rotate') return ROTATE_CURSOR
      if (g?.kind === 'resize') return handleCursor(g.handle, g.layer0.rotation)
      return hoverCursor
    },
  })

  core.registerTool('pen', {
    onPointerDown: (_e, p) => {
      beginPress()
      finishEditing()
      setGesture({ kind: 'pen', raw: [p], layerId: null })
    },
    onPointerMove: (_e, p) => penMove(p),
    onPointerUp: (_e, p) => penUp(p),
    cursor: () => 'crosshair',
  })

  for (const type of ['rect', 'ellipse', 'line', 'arrow'] as const) {
    core.registerTool(type, {
      onPointerDown: (_e, p) => {
        beginPress()
        finishEditing()
        setGesture({ kind: 'shape', type, start: p, layerId: null })
      },
      onPointerMove: (e, p) => shapeMove(type, e, p),
      onPointerUp: (e, p) => shapeUp(type, e, p),
      cursor: () => 'crosshair',
    })
  }

  core.registerTool('text', {
    onPointerDown: (_e, p) => {
      beginPress()
      // A click outside the box being edited only ends editing.
      if (finishEditing()) return
      const hit = layerAt(p)
      if (hit?.type === 'text') {
        core.setTool('select')
        editText(hit.id)
        return
      }
      placeText(p)
    },
    onDoubleClick: selectDoubleClick,
    cursor: () => 'text',
  })

  // ---------------------------------------------------------------------------
  // Keyboard entry points (use-draw-keys.ts)
  // ---------------------------------------------------------------------------

  /** Move the selected layers by (dx, dy) scene px — arrow keys. One undo step per key press. */
  function nudge(dx: number, dy: number): void {
    if (gesture || editingTextId.value) return
    const targets = scene.selectedLayers.value.filter(l => scene.isEditable(l))
    if (targets.length === 0) return
    scene.history.record()
    core.marquee.value = null
    for (const l of targets) scene.updateLayer(l.id, { x: l.x + dx, y: l.y + dy })
  }

  /** Enter: finish text editing or the current transform. Returns true if it did something. */
  function commit(): boolean {
    if (finishEditing()) return true
    if (gesture) return false
    if (scene.selection.value.length === 0) return false
    scene.clearSelection()
    return true
  }

  /**
   * Esc, first step: cancel an in-progress gesture (restoring the layers), or
   * leave text editing. Returns true if it did something; the caller then
   * stops the Esc chain.
   */
  function cancel(): boolean {
    const g = gesture
    if (g) {
      setGesture(null)
      band.value = null
      switch (g.kind) {
        case 'band':
          scene.select(g.base)
          break
        case 'lift':
          // Before the lift lands there is nothing to undo; once it has, finishLift undoes it.
          g.cancelled = true
          break
        case 'shape':
        case 'pen':
          if (g.layerId) scene.history.cancel()
          break
        default:
          if (g.recorded) scene.history.cancel()
      }
      scene.pruneSelection()
      hoverCursor = 'default'
      return true
    }
    if (core.handlerFor('marquee')?.onCancel?.()) return true
    return finishEditing()
  }

  return {
    gesturing,
    nudge,
    commit,
    cancel,
    editText,
    // For DrawLayerView (text editor) and DrawTransformBox.
    finishEditing,
    onEditorInput,
    band,
    hoverId,
    frame,
    lineDots,
  }
}
