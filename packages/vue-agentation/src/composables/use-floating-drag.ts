// =============================================================================
// Floating Drag Composable
// =============================================================================
//
// Generic click-and-hold-to-reposition offset for a floating panel/popup.
// Unlike use-toolbar-drag.ts (which owns an absolute position with viewport
// clamping), this just accumulates an { x, y } pixel offset on top of
// whatever position the caller already computed (anchored popover, marker-
// relative popup, etc.) — callers add the offset to their own left/top/
// transform. No persistence: each mount starts back at { x: 0, y: 0 }.
//
// createFloatingDrag() is the lifecycle-free core, for state that outlives a
// single component (see use-popup-pair.ts, where two panels share one drag).
//

import { ref, onUnmounted } from 'vue'

const DRAG_THRESHOLD = 4

/** Selector for descendants that own their own pointer gesture (buttons,
 *  inputs, sliders, links, breadcrumb chips, …) — mousedown on these should
 *  never start a panel drag. */
const NON_DRAG_SELECTOR =
  'button, a, input, textarea, select, [contenteditable], [contenteditable="true"], [data-ag-pointer-gestures]'

export function createFloatingDrag() {
  const offset = ref({ x: 0, y: 0 })
  const isDragging = ref(false)

  let start: { mouseX: number; mouseY: number; offsetX: number; offsetY: number } | null = null

  function handleMouseMove(e: MouseEvent) {
    if (!start) return
    const deltaX = e.clientX - start.mouseX
    const deltaY = e.clientY - start.mouseY
    if (!isDragging.value && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return
    isDragging.value = true
    offset.value = { x: start.offsetX + deltaX, y: start.offsetY + deltaY }
  }

  function handleMouseUp() {
    start = null
    isDragging.value = false
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
  }

  function handleMouseDown(e: MouseEvent) {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (target.closest(NON_DRAG_SELECTOR)) return
    start = { mouseX: e.clientX, mouseY: e.clientY, offsetX: offset.value.x, offsetY: offset.value.y }
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  function reset() {
    offset.value = { x: 0, y: 0 }
  }

  return { offset, isDragging, handleMouseDown, reset, stop: handleMouseUp }
}

export function useFloatingDrag() {
  const drag = createFloatingDrag()
  onUnmounted(drag.stop)
  return drag
}
