// =============================================================================
// Overlay Interaction Composable
// =============================================================================
//
// Encapsulates hover tracking, drag-selection, and click-to-annotate logic
// for the AgentationOverlay. Keeps the component template under 300 lines.
//

import { ref, onMounted, onUnmounted } from 'vue'
import { identifyElement, closestCrossingShadow } from '../utils/element-identification'
import { getVueComponentChain, type VueDetectionConfig } from '../utils/vue-detection'
import type { PendingAnnotation } from './use-annotations'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type HoverInfo = {
  rect: DOMRect
  elementName: string
  /** Vue component path (when vueEnabled is on) — optional */
  vueComponents?: string
}

export type DragState = {
  startX: number
  startY: number
  currentX: number
  currentY: number
}

type ElementPresentation = {
  name: string
  elementName: string
  vueComponents?: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DRAG_THRESHOLD = 6 // px — distance before a mousedown is treated as drag
const SCROLL_COOL_DOWN = 150 // ms after scroll before hover resumes

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useOverlayInteraction(options: {
  /** Returns true when overlay is in an interactive state (not frozen, not design mode, not draw mode) */
  isInteractive: () => boolean
  /** Returns the current scrollY value */
  getScrollY: () => number
  /** Returns the current Vue detection mode ('off' | 'filtered' | 'smart' | 'all') */
  getVueMode?: () => VueDetectionConfig['mode']
  /** Called when user hovers an element */
  onHover: (info: HoverInfo | null) => void
  /** Called with (clientX, clientY) position on hover move */
  onHoverPosition: (x: number, y: number) => void
  /** Called when a single click (or cmd+shift+click) targets an element */
  onClickElement: (pending: PendingAnnotation) => void
  /** Called when drag-select finishes with the bounding box of selected area */
  onDragSelect: (box: { x: number; y: number; width: number; height: number }, elements: HTMLElement[]) => void
}) {
  const { isInteractive, getScrollY, getVueMode, onHover, onHoverPosition, onClickElement, onDragSelect } = options

  // Drag-selection state
  const isDragging = ref(false)
  const dragState = ref<DragState | null>(null)
  const dragRectRef = ref<HTMLDivElement | null>(null)
  const dragCountRef = ref(0) // tracks elements inside drag rect

  // Scroll suppression
  let scrollTimer: ReturnType<typeof setTimeout> | null = null
  const isScrolling = ref(false)

  // Accumulated cmd+shift+click elements (cleared when pendingAnnotation is set)
  const pendingMultiSelectElements = ref<Array<{ element: HTMLElement }>>([])

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Returns the topmost non-toolbar element at viewport coords (x, y).
   * Skips elements that belong to [data-feedback-toolbar] or [data-agentation-root].
   */
  function elementFromPoint(x: number, y: number): HTMLElement | null {
    const els = document.elementsFromPoint(x, y)
    return (els.find(
      (el) =>
        !closestCrossingShadow(el, '[data-feedback-toolbar]') &&
        !closestCrossingShadow(el, '[data-agentation-root]') &&
        !closestCrossingShadow(el, '[data-annotation-marker]') &&
        !closestCrossingShadow(el, '[data-annotation-popup]'),
    ) as HTMLElement) ?? null
  }

  function getElementPresentation(target: HTMLElement, rawName: string): ElementPresentation {
    const vueMode = getVueMode?.() ?? 'off'
    if (vueMode === 'off') {
      return { name: rawName, elementName: rawName }
    }

    const vueInfo = getVueComponentChain(target, { mode: vueMode })
    const vueComponents = vueInfo.path ?? undefined

    return {
      name: vueInfo.path ? `${vueInfo.path} ${rawName}` : rawName,
      elementName: rawName,
      vueComponents,
    }
  }

  // ---------------------------------------------------------------------------
  // Mouse move — hover tracking
  // ---------------------------------------------------------------------------

  function handleMouseMove(e: MouseEvent): void {
    if (!isInteractive() || isScrolling.value) {
      onHover(null)
      return
    }

    onHoverPosition(e.clientX, e.clientY)

    if (isDragging.value) {
      updateDragRect(e.clientX, e.clientY)
      return
    }

    const target = elementFromPoint(e.clientX, e.clientY)
    if (!target) {
      onHover(null)
      return
    }

    const { name: elementName } = identifyElement(target)
    const presentation = getElementPresentation(target, elementName)

    onHover({
      rect: target.getBoundingClientRect(),
      elementName: presentation.elementName,
      vueComponents: presentation.vueComponents,
    })
  }

  // ---------------------------------------------------------------------------
  // Mouse down — begin drag or register click start
  // ---------------------------------------------------------------------------

  let mouseDownX = 0
  let mouseDownY = 0
  let mayStartDrag = false

  function handleMouseDown(e: MouseEvent): void {
    if (!isInteractive()) return
    // Only left button
    if (e.button !== 0) return
    // Don't initiate drag/click if clicking a marker or popup
    const t = e.target as HTMLElement
    if (t.closest('[data-annotation-marker]') || t.closest('[data-annotation-popup]')) return

    mouseDownX = e.clientX
    mouseDownY = e.clientY
    mayStartDrag = true
  }

  function handleWindowMouseMove(e: MouseEvent): void {
    if (!mayStartDrag) return
    const dx = e.clientX - mouseDownX
    const dy = e.clientY - mouseDownY
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD && !isDragging.value) {
      startDrag(mouseDownX, mouseDownY)
    }
    if (isDragging.value) {
      updateDragRect(e.clientX, e.clientY)
    }
  }

  function handleWindowMouseUp(e: MouseEvent): void {
    if (isDragging.value) {
      commitDrag(e.clientX, e.clientY)
    } else if (mayStartDrag) {
      handleClick(e)
    }
    mayStartDrag = false
  }

  // ---------------------------------------------------------------------------
  // Click handling
  // ---------------------------------------------------------------------------

  function handleClick(e: MouseEvent): void {
    if (!isInteractive()) return
    const target = elementFromPoint(e.clientX, e.clientY)
    if (!target) return

    const { name: rawName, path: elementPath } = identifyElement(target)
    const presentation = getElementPresentation(target, rawName)
    const rect = target.getBoundingClientRect()
    const scrollY = getScrollY()

    // cmd+shift+click → multi-select accumulation
    if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
      pendingMultiSelectElements.value = [
        ...pendingMultiSelectElements.value,
        { element: target },
      ]
      return
    }

    const isMultiSelect = pendingMultiSelectElements.value.length > 0
    const multiEls = isMultiSelect
      ? pendingMultiSelectElements.value.map((m) => m.element)
      : undefined

    const x = (e.clientX / window.innerWidth) * 100
    const y = e.clientY + scrollY

    // Compute bounding box spanning all selected elements for multi-select
    const boundingBox = isMultiSelect
      ? computeMultiBoundingBox([target, ...multiEls!], scrollY)
      : { x: rect.left, y: rect.top + scrollY, width: rect.width, height: rect.height }

    const elementBoundingBoxes = isMultiSelect
      ? [target, ...multiEls!].map((el) => {
          const r = el.getBoundingClientRect()
          return { x: r.left, y: r.top + scrollY, width: r.width, height: r.height }
        })
      : undefined

    const pending: PendingAnnotation = {
      x,
      y,
      clientY: e.clientY,
      element: presentation.name,
      elementPath,
      boundingBox,
      isMultiSelect: isMultiSelect && ([target, ...multiEls!].length > 1),
      elementBoundingBoxes,
      multiSelectElements: isMultiSelect ? [target, ...multiEls!] : undefined,
      targetElement: isMultiSelect ? undefined : target,
      vueComponents: presentation.vueComponents,
    }

    pendingMultiSelectElements.value = []
    onClickElement(pending)
  }

  function computeMultiBoundingBox(
    elements: HTMLElement[],
    scrollY: number,
  ): { x: number; y: number; width: number; height: number } {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const el of elements) {
      const r = el.getBoundingClientRect()
      minX = Math.min(minX, r.left)
      minY = Math.min(minY, r.top)
      maxX = Math.max(maxX, r.right)
      maxY = Math.max(maxY, r.bottom)
    }
    return { x: minX, y: minY + scrollY, width: maxX - minX, height: maxY - minY }
  }

  // ---------------------------------------------------------------------------
  // Drag selection
  // ---------------------------------------------------------------------------

  function startDrag(x: number, y: number): void {
    isDragging.value = true
    dragState.value = { startX: x, startY: y, currentX: x, currentY: y }
    dragCountRef.value = 0
  }

  function updateDragRect(x: number, y: number): void {
    if (!dragState.value) return
    dragState.value = { ...dragState.value, currentX: x, currentY: y }

    const rect = dragRectStyle()
    if (dragRectRef.value) {
      const el = dragRectRef.value
      el.style.left = `${rect.x}px`
      el.style.top = `${rect.y}px`
      el.style.width = `${rect.width}px`
      el.style.height = `${rect.height}px`
    }
  }

  function commitDrag(endX: number, endY: number): void {
    if (!dragState.value) {
      isDragging.value = false
      return
    }

    const box = dragRectStyle()
    const scrollY = getScrollY()

    // Find all page elements inside the drag box
    const elements: HTMLElement[] = []
    const seen = new Set<HTMLElement>()

    // Sample grid of points inside the box
    const stepX = Math.max(20, box.width / 10)
    const stepY = Math.max(20, box.height / 10)
    for (let sx = box.x + stepX / 2; sx < box.x + box.width; sx += stepX) {
      for (let sy = box.y + stepY / 2; sy < box.y + box.height; sy += stepY) {
        const el = elementFromPoint(sx, sy)
        if (el && !seen.has(el)) {
          seen.add(el)
          elements.push(el)
        }
      }
    }

    isDragging.value = false
    dragState.value = null

    if (box.width > DRAG_THRESHOLD && box.height > DRAG_THRESHOLD) {
      onDragSelect(
        { x: box.x, y: box.y + scrollY, width: box.width, height: box.height },
        elements,
      )
    }
  }

  /** Returns the normalized rect (always positive width/height) for the current drag */
  function dragRectStyle(): { x: number; y: number; width: number; height: number } {
    if (!dragState.value) return { x: 0, y: 0, width: 0, height: 0 }
    const { startX, startY, currentX, currentY } = dragState.value
    return {
      x: Math.min(startX, currentX),
      y: Math.min(startY, currentY),
      width: Math.abs(currentX - startX),
      height: Math.abs(currentY - startY),
    }
  }

  // ---------------------------------------------------------------------------
  // Scroll tracking
  // ---------------------------------------------------------------------------

  function handleScroll(): void {
    isScrolling.value = true
    if (scrollTimer) clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => {
      isScrolling.value = false
    }, SCROLL_COOL_DOWN)
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  onMounted(() => {
    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    window.addEventListener('scroll', handleScroll, { passive: true })
  })

  onUnmounted(() => {
    window.removeEventListener('mousemove', handleWindowMouseMove)
    window.removeEventListener('mouseup', handleWindowMouseUp)
    window.removeEventListener('scroll', handleScroll)
    if (scrollTimer) clearTimeout(scrollTimer)
  })

  return {
    isDragging,
    dragState,
    dragRectRef,
    isScrolling,
    pendingMultiSelectElements,
    handleMouseMove,
    handleMouseDown,
    dragRectStyle,
  }
}
