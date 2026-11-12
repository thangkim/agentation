// =============================================================================
// Draw mode — view: zoom and pan of the stage (contract; phase 2 implements)
// =============================================================================
//
// Screen mapping, relative to the stage element's top-left corner:
//   stageX = sceneX * zoom + panX
//   stageY = sceneY * zoom + panY
// Coordinates in the scene never change with the view.
//

import { ref } from 'vue'
import type { Point } from './types'

export type DrawView = ReturnType<typeof useDrawView>

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 16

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

  /** Fit the scene to the stage width (and inside the bottom gutter). Phase 2 implements. */
  function fit(_sceneWidth: number, _sceneHeight: number): void {}

  /** Zoom by `factor` keeping the scene point under (clientX, clientY) fixed. Phase 2 implements. */
  function zoomAt(_clientX: number, _clientY: number, _factor: number): void {}

  /** One zoom step in (dir 1) or out (dir -1) around a client point. Phase 2 implements. */
  function zoomStep(clientX: number, clientY: number, dir: 1 | -1): void {
    zoomAt(clientX, clientY, dir > 0 ? 2 : 0.5)
  }

  function panBy(dx: number, dy: number): void {
    panX.value += dx
    panY.value += dy
  }

  return {
    stageEl, zoom, panX, panY, spaceHeld, panning, altHeld, bottomGutter,
    screenToScene, sceneToScreen, fit, zoomAt, zoomStep, panBy,
  }
}
