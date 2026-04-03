// =============================================================================
// Draw Mode Composable
// =============================================================================
//
// Manages freehand drawing state: strokes, canvas ref, hover tracking, and
// undo. Stroke recording lifecycle: mousedown → mousemove → mouseup on the
// draw canvas. Ported from React source ~lines 486-499, 2910-2916.
//
// DrawCanvas.vue owns the actual canvas element and calls the handlers
// exposed here.
//

import { ref } from 'vue'
import type { Ref } from 'vue'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DrawPoint = { x: number; y: number }

export type DrawStroke = {
  id: string
  points: DrawPoint[]
  color: string
  /** true = stroke was recorded when element was fixed-positioned (viewport coords) */
  fixed: boolean
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useDrawMode() {
  // Public state
  const isDrawMode = ref(false)
  const drawStrokes = ref<DrawStroke[]>([])
  const hoveredDrawingIdx = ref<number | null>(null)

  // Canvas element ref — set by DrawCanvas.vue via provide/inject or prop
  const drawCanvasRef: Ref<HTMLCanvasElement | null> = ref(null)

  // Internal refs (avoid reactive overhead on hot paths)
  const isDrawingRef = { current: false }
  const currentStrokeRef: { current: DrawPoint[] } = { current: [] }

  // ---------------------------------------------------------------------------
  // Canvas rendering helpers
  // ---------------------------------------------------------------------------

  function getCtx(): CanvasRenderingContext2D | null {
    const canvas = drawCanvasRef.value
    if (!canvas) return null
    return canvas.getContext('2d')
  }

  /**
   * Redraw all strokes on the canvas from scratch.
   * Called after a stroke is added or removed.
   */
  function redrawCanvas(color: string) {
    const canvas = drawCanvasRef.value
    const ctx = getCtx()
    if (!canvas || !ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    for (let i = 0; i < drawStrokes.value.length; i++) {
      const stroke = drawStrokes.value[i]
      if (stroke.points.length < 2) continue

      const scrollY = window.scrollY
      // Fixed strokes are already in viewport coords; scroll-based strokes
      // need to be offset by current scroll position.
      const toViewport = (p: DrawPoint) =>
        stroke.fixed ? p : { x: p.x, y: p.y - scrollY }

      ctx.beginPath()
      ctx.strokeStyle = hoveredDrawingIdx.value === i ? '#FF383C' : (stroke.color || color)
      ctx.lineWidth = hoveredDrawingIdx.value === i ? 4 : 3
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalAlpha = 1

      const first = toViewport(stroke.points[0])
      ctx.moveTo(first.x, first.y)
      for (let j = 1; j < stroke.points.length; j++) {
        const pt = toViewport(stroke.points[j])
        ctx.lineTo(pt.x, pt.y)
      }
      ctx.stroke()
    }
  }

  // ---------------------------------------------------------------------------
  // Stroke recording (called from DrawCanvas.vue event handlers)
  // ---------------------------------------------------------------------------

  /**
   * Begin a new stroke at the given viewport coordinates.
   */
  function startStroke(x: number, y: number, isFixed: boolean, color: string) {
    if (!isDrawMode.value) return

    const scrollY = window.scrollY
    // Store in document coords for non-fixed, viewport coords for fixed
    const point: DrawPoint = isFixed ? { x, y } : { x, y: y + scrollY }

    isDrawingRef.current = true
    currentStrokeRef.current = [point]

    const ctx = getCtx()
    if (ctx) {
      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalAlpha = 1
      ctx.moveTo(x, y)
    }
  }

  /**
   * Extend the current stroke as the pointer moves.
   */
  function continueStroke(x: number, y: number, isFixed: boolean, color: string) {
    if (!isDrawingRef.current || !isDrawMode.value) return

    const scrollY = window.scrollY
    const point: DrawPoint = isFixed ? { x, y } : { x, y: y + scrollY }
    currentStrokeRef.current.push(point)

    const ctx = getCtx()
    if (ctx) {
      ctx.strokeStyle = color
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalAlpha = 1
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  }

  /**
   * Finish the current stroke and commit it to drawStrokes.
   * Strokes with fewer than 2 points are discarded.
   */
  function endStroke(isFixed: boolean, color: string) {
    if (!isDrawingRef.current) return
    isDrawingRef.current = false

    const points = currentStrokeRef.current
    currentStrokeRef.current = []

    if (points.length < 2) return

    const newStroke: DrawStroke = {
      id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      points,
      color,
      fixed: isFixed,
    }

    drawStrokes.value = [...drawStrokes.value, newStroke]
    // Redraw to apply consistent styling (hovered state etc.)
    redrawCanvas(color)
  }

  // ---------------------------------------------------------------------------
  // Stroke deletion / undo
  // ---------------------------------------------------------------------------

  /**
   * Delete a stroke by its list index.
   */
  function deleteStroke(idx: number, color: string) {
    drawStrokes.value = drawStrokes.value.filter((_, i) => i !== idx)
    if (hoveredDrawingIdx.value === idx) hoveredDrawingIdx.value = null
    redrawCanvas(color)
  }

  /**
   * Undo the last stroke (remove the most recently added one).
   */
  function undoLastStroke(color: string) {
    if (drawStrokes.value.length === 0) return
    drawStrokes.value = drawStrokes.value.slice(0, -1)
    redrawCanvas(color)
  }

  /**
   * Clear all strokes and wipe the canvas.
   */
  function clearStrokes() {
    drawStrokes.value = []
    hoveredDrawingIdx.value = null
    const canvas = drawCanvasRef.value
    const ctx = getCtx()
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  // ---------------------------------------------------------------------------
  // Hover detection — called from Agentation.vue on mousemove when NOT drawing
  // ---------------------------------------------------------------------------

  /**
   * Test whether a viewport point (x, y) is within tolerance of any stroke.
   * Returns stroke index or null.
   */
  function hitTestStrokes(x: number, y: number, tolerance = 12): number | null {
    const scrollY = window.scrollY
    for (let i = drawStrokes.value.length - 1; i >= 0; i--) {
      const stroke = drawStrokes.value[i]
      for (const point of stroke.points) {
        const vx = stroke.fixed ? point.x : point.x
        const vy = stroke.fixed ? point.y : point.y - scrollY
        const dx = x - vx
        const dy = y - vy
        if (dx * dx + dy * dy <= tolerance * tolerance) return i
      }
    }
    return null
  }

  function setHoveredDrawingIdx(idx: number | null) {
    hoveredDrawingIdx.value = idx
  }

  return {
    isDrawMode,
    drawStrokes,
    hoveredDrawingIdx,
    drawCanvasRef,
    // Stroke lifecycle
    startStroke,
    continueStroke,
    endStroke,
    // Deletion / undo
    deleteStroke,
    undoLastStroke,
    clearStrokes,
    // Hover
    hitTestStrokes,
    setHoveredDrawingIdx,
    // Canvas utility (exposed so DrawCanvas.vue can redraw on scroll/resize)
    redrawCanvas,
  }
}
