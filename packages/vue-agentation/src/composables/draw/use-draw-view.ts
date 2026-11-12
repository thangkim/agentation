// =============================================================================
// Draw mode — view: zoom and pan of the stage
// =============================================================================
//
// Screen mapping, relative to the stage element's top-left corner:
//   stageX = sceneX * zoom + panX
//   stageY = sceneY * zoom + panY
// Coordinates in the scene never change with the view.
//
// The math lives in pure helpers (fitView, zoomAround, clampZoom, wheelZoomFactor)
// so it can be unit-tested without a DOM.
//

import { ref } from 'vue'
import { DRAW_PANEL_WIDTH, type Point } from './types'

export type DrawView = ReturnType<typeof useDrawView>

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 16

/** Zoom factor of one Z+click or Cmd+= / Cmd+- step. */
export const ZOOM_STEP_FACTOR = 2

export type ViewState = { zoom: number; panX: number; panY: number }

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

/**
 * Initial view: fit the scene to the stage width, or to the height above the
 * bottom gutter when the width fit would run into it. Centred horizontally,
 * top-aligned.
 */
export function fitView(
  stage: { width: number; height: number },
  scene: { width: number; height: number },
  bottomGutter = 0,
): ViewState {
  if (scene.width <= 0 || scene.height <= 0 || stage.width <= 0) return { zoom: 1, panX: 0, panY: 0 }
  const usableHeight = Math.max(1, stage.height - bottomGutter)
  let zoom = stage.width / scene.width
  if (scene.height * zoom > usableHeight) zoom = usableHeight / scene.height
  zoom = clampZoom(zoom)
  return { zoom, panX: (stage.width - scene.width * zoom) / 2, panY: 0 }
}

/** Zoom by `factor`, keeping the scene point under the stage point (sx, sy) fixed. */
export function zoomAround(view: ViewState, sx: number, sy: number, factor: number): ViewState {
  const zoom = clampZoom(view.zoom * factor)
  if (zoom === view.zoom) return { ...view }
  const sceneX = (sx - view.panX) / view.zoom
  const sceneY = (sy - view.panY) / view.zoom
  return { zoom, panX: sx - sceneX * zoom, panY: sy - sceneY * zoom }
}

/**
 * Zoom factor for a zooming wheel event. Trackpad pinch (ctrlKey) sends small
 * pixel deltas; a mouse wheel with Cmd sends ~100 per notch, so its delta is
 * capped and scaled down to keep one notch a moderate step.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  let d = deltaY
  if (deltaMode === 1) d *= 16
  else if (deltaMode === 2) d *= 400
  if (pinch) return Math.exp(-d * 0.01)
  return Math.exp(-Math.max(-50, Math.min(50, d)) * 0.005)
}

export function useDrawView() {
  /** The stage element. DrawStage.vue sets it on mount. */
  const stageEl = ref<HTMLElement | null>(null)
  const zoom = ref(1)
  const panX = ref(0)
  const panY = ref(0)
  /** Space is held: the next drag pans. */
  const spaceHeld = ref(false)
  /** A pan drag is in progress. */
  const panning = ref(false)
  /** Alt is held while the Zoom tool is active: clicks zoom out. */
  const altHeld = ref(false)
  /** Bottom gutter in px kept clear for the toolbar: toolbar height + 16. Set by Agentation.vue. */
  const bottomGutter = ref(0)
  /** True until the user zooms or pans; the stage re-fits on resize while it holds. */
  const autoFit = ref(true)

  function stageRect(): { left: number; top: number; width: number; height: number } {
    const rect = stageEl.value?.getBoundingClientRect()
    if (rect && rect.width > 0) return rect
    // Before the stage mounts: its fixed box is the viewport minus the layers panel.
    return { left: DRAW_PANEL_WIDTH, top: 0, width: window.innerWidth - DRAW_PANEL_WIDTH, height: window.innerHeight }
  }

  function apply(next: ViewState): void {
    zoom.value = next.zoom
    panX.value = next.panX
    panY.value = next.panY
  }

  /** Client (viewport) coordinates → scene px. */
  function screenToScene(clientX: number, clientY: number): Point {
    const rect = stageEl.value?.getBoundingClientRect()
    const left = rect?.left ?? 0
    const top = rect?.top ?? 0
    return { x: (clientX - left - panX.value) / zoom.value, y: (clientY - top - panY.value) / zoom.value }
  }

  /** Scene px → client (viewport) coordinates. */
  function sceneToScreen(p: Point): Point {
    const rect = stageEl.value?.getBoundingClientRect()
    return { x: (rect?.left ?? 0) + p.x * zoom.value + panX.value, y: (rect?.top ?? 0) + p.y * zoom.value + panY.value }
  }

  /** Fit the scene to the stage width (and inside the bottom gutter). Turns auto-fit back on. */
  function fit(sceneWidth: number, sceneHeight: number): void {
    const rect = stageRect()
    apply(fitView(rect, { width: sceneWidth, height: sceneHeight }, bottomGutter.value))
    autoFit.value = true
  }

  /** Show the scene at 1:1 from the stage's top-left: the stage sits exactly over the page it was taken from. */
  function actualSize(): void {
    apply({ zoom: 1, panX: 0, panY: 0 })
    autoFit.value = true
  }

  /** Zoom by `factor` keeping the scene point under (clientX, clientY) fixed. */
  function zoomAt(clientX: number, clientY: number, factor: number): void {
    const rect = stageRect()
    apply(zoomAround({ zoom: zoom.value, panX: panX.value, panY: panY.value }, clientX - rect.left, clientY - rect.top, factor))
    autoFit.value = false
  }

  /** One zoom step in (dir 1) or out (dir -1) around a client point. */
  function zoomStep(clientX: number, clientY: number, dir: 1 | -1): void {
    zoomAt(clientX, clientY, dir > 0 ? ZOOM_STEP_FACTOR : 1 / ZOOM_STEP_FACTOR)
  }

  function panBy(dx: number, dy: number): void {
    panX.value += dx
    panY.value += dy
    autoFit.value = false
  }

  return {
    stageEl, zoom, panX, panY, spaceHeld, panning, altHeld, bottomGutter, autoFit,
    screenToScene, sceneToScreen, fit, actualSize, zoomAt, zoomStep, panBy,
  }
}
