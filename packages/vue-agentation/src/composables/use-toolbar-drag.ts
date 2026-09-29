// =============================================================================
// Toolbar Drag Composable
// =============================================================================
//
// Draggable toolbar: position state with viewport constraints and localStorage
// persistence. Ported from React source ~lines 594-606, 3217-3363.
//
// Usage: bind handleMouseDown to the toolbar's mousedown event, apply
// toolbarPosition as inline style (left/top) on the toolbar wrapper.
//

import { ref, watch, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'

// ---------------------------------------------------------------------------
// Constants — mirror React source toolbar dimensions
// ---------------------------------------------------------------------------

const DRAG_THRESHOLD = 10
const TOOLBAR_WRAPPER_WIDTH = 337
const TOOLBAR_HEIGHT = 44
const PADDING = 20

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Position = { x: number; y: number }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function constrainPosition(
  pos: Position,
  isActive: boolean,
  /**
   * Live wrapper width when the toolbar trims its content (feedbackMode
   * hides 3 dev buttons, narrowing the pill from 337 to ~210px). Passing
   * the actual measured width lets reviewers drag all the way to the
   * right edge instead of the bounds anchored to the dev-mode width.
   */
  wrapperWidth: number = TOOLBAR_WRAPPER_WIDTH,
): Position {
  const effectiveWrapperWidth = Math.max(44, wrapperWidth)
  const contentWidth = isActive ? Math.min(257, effectiveWrapperWidth) : 44
  const contentOffset = effectiveWrapperWidth - contentWidth

  const minX = PADDING - contentOffset
  const maxX = window.innerWidth - PADDING - effectiveWrapperWidth
  const minY = PADDING
  const maxY = window.innerHeight - TOOLBAR_HEIGHT - PADDING

  return {
    x: Math.max(minX, Math.min(maxX, pos.x)),
    y: Math.max(minY, Math.min(maxY, pos.y)),
  }
}

const POSITION_STORAGE_KEY = 'feedback-toolbar-position'

function loadSavedPosition(): Position | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(POSITION_STORAGE_KEY)
    if (!raw) return null
    const pos = JSON.parse(raw)
    if (typeof pos.x === 'number' && typeof pos.y === 'number') return pos
    return null
  } catch {
    return null
  }
}

function savePosition(pos: Position): void {
  try {
    localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(pos))
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useToolbarDrag(options: {
  isActive: Ref<boolean>
  /**
   * Optional live wrapper-width getter. When the toolbar shrinks (e.g.
   * feedback mode hides dev-only buttons), this lets the drag bounds
   * track the actual rendered width so reviewers aren't blocked from
   * reaching the right edge.
   */
  getWrapperWidth?: () => number
}) {
  const { isActive, getWrapperWidth } = options
  const wrapperWidth = () => getWrapperWidth?.() ?? TOOLBAR_WRAPPER_WIDTH

  const toolbarPosition = ref<Position | null>(null)
  const isDragging = ref(false)

  // Drag session data — not reactive (mutated on every mousemove)
  type DragStart = { mouseX: number; mouseY: number; toolbarX: number; toolbarY: number }
  let dragStart: DragStart | null = null
  let justFinishedDrag = false

  // ---------------------------------------------------------------------------
  // Load saved position on mount
  // ---------------------------------------------------------------------------

  onMounted(() => {
    const saved = loadSavedPosition()
    if (saved) {
      toolbarPosition.value = constrainPosition(saved, isActive.value, wrapperWidth())
    }
  })

  // ---------------------------------------------------------------------------
  // Constrain + save on isActive change and window resize
  // ---------------------------------------------------------------------------

  function constrainCurrent() {
    if (!toolbarPosition.value) return
    const constrained = constrainPosition(toolbarPosition.value, isActive.value, wrapperWidth())
    if (constrained.x !== toolbarPosition.value.x || constrained.y !== toolbarPosition.value.y) {
      toolbarPosition.value = constrained
    }
  }

  watch(isActive, constrainCurrent)

  onMounted(() => window.addEventListener('resize', constrainCurrent))
  onUnmounted(() => window.removeEventListener('resize', constrainCurrent))

  // Save to localStorage when drag ends
  watch(isDragging, (dragging, wasDragging) => {
    if (wasDragging && !dragging && toolbarPosition.value) {
      savePosition(toolbarPosition.value)
    }
  })

  // ---------------------------------------------------------------------------
  // Event handlers — attach to document during an active drag session
  // ---------------------------------------------------------------------------

  function handleDragMouseMove(e: MouseEvent) {
    if (!dragStart) return

    const deltaX = e.clientX - dragStart.mouseX
    const deltaY = e.clientY - dragStart.mouseY
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

    if (!isDragging.value && distance > DRAG_THRESHOLD) {
      isDragging.value = true
    }

    if (isDragging.value || distance > DRAG_THRESHOLD) {
      const raw: Position = {
        x: dragStart.toolbarX + deltaX,
        y: dragStart.toolbarY + deltaY,
      }
      toolbarPosition.value = constrainPosition(raw, isActive.value, wrapperWidth())
    }
  }

  function handleDragMouseUp() {
    if (isDragging.value) {
      justFinishedDrag = true
    }
    isDragging.value = false
    dragStart = null
    document.removeEventListener('mousemove', handleDragMouseMove)
    document.removeEventListener('mouseup', handleDragMouseUp)
  }

  // ---------------------------------------------------------------------------
  // Public: call this from the toolbar's mousedown handler
  // ---------------------------------------------------------------------------

  function handleToolbarMouseDown(e: MouseEvent) {
    // Only drag from background — not from buttons, controls, or the
    // settings panel. Also callable from the anchored Edit panel (dragging
    // it moves the toolbar it's anchored to, keeping the pair together), so
    // this can't assume it's bound directly on the toolbar pill's own
    // mousedown — it isn't in that case.
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, textarea, select, [contenteditable], [data-ag-pointer-gestures], [data-agentation-settings-panel]')) return

    // Determine current toolbar position (from state or from DOM) — looked
    // up by its stable marker attribute rather than via e.currentTarget,
    // since this is invoked from more than one origin element.
    const wrapperEl = document.querySelector('[data-agentation-toolbar]') as HTMLElement | null
    const currentX = toolbarPosition.value?.x ?? (wrapperEl?.getBoundingClientRect().left ?? 0)
    const currentY = toolbarPosition.value?.y ?? (wrapperEl?.getBoundingClientRect().top ?? 0)

    dragStart = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      toolbarX: currentX,
      toolbarY: currentY,
    }

    // Attach drag listeners to document for the duration of this drag session
    document.addEventListener('mousemove', handleDragMouseMove)
    document.addEventListener('mouseup', handleDragMouseUp)
  }

  /**
   * Returns true (and resets the flag) if the last mousedown-mouseup sequence
   * was a drag — the toolbar click handler should ignore click events after a drag.
   */
  function consumeJustFinishedDrag(): boolean {
    if (justFinishedDrag) {
      justFinishedDrag = false
      return true
    }
    return false
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------

  onUnmounted(() => {
    document.removeEventListener('mousemove', handleDragMouseMove)
    document.removeEventListener('mouseup', handleDragMouseUp)
  })

  return {
    toolbarPosition,
    isDragging,
    handleToolbarMouseDown,
    consumeJustFinishedDrag,
  }
}
