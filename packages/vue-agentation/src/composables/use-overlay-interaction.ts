// =============================================================================
// Overlay Interaction Composable
// =============================================================================
//
// Encapsulates hover tracking, drag-selection, and click-to-annotate logic
// for the AgentationOverlay. Keeps the component template under 300 lines.
//

import { ref, onMounted, onUnmounted } from 'vue'
import {
  identifyElement,
  closestCrossingShadow,
  getNearbyText,
  getNearbyElements,
  getElementClasses,
  getDetailedComputedStyles,
  getForensicComputedStyles,
  getAccessibilityInfo,
  getFullElementPath,
  getCssSelector,
} from '../utils/element-identification'
import { detectSourceFile } from '../utils/source-location'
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

type DragHighlightRect = {
  x: number
  y: number
  width: number
  height: number
}

type ElementPresentation = {
  name: string
  elementName: string
  vueComponents?: string
}

type PendingMultiSelectItem = {
  element: HTMLElement
  name: string
  path: string
  vueComponents?: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DRAG_THRESHOLD = 8 // px — distance before a mousedown is treated as drag (matches React)
const ELEMENT_UPDATE_THROTTLE = 50 // ms — throttles drag preview detection
const SCROLL_COOL_DOWN = 150 // ms after scroll before hover resumes

const TEXT_TAGS = new Set([
  'P', 'SPAN', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TD', 'TH', 'LABEL',
  'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION', 'LEGEND', 'DT', 'DD', 'PRE', 'CODE',
  'EM', 'STRONG', 'B', 'I', 'U', 'S', 'A', 'TIME', 'ADDRESS', 'CITE', 'Q',
  'ABBR', 'DFN', 'MARK', 'SMALL', 'SUB', 'SUP',
])

const DRAG_NEARBY_SELECTOR =
  'button, a, input, img, p, h1, h2, h3, h4, h5, h6, li, label, td, th, div, span, section, article, aside, nav'

const DRAG_FINAL_SELECTOR =
  'button, a, input, img, p, h1, h2, h3, h4, h5, h6, li, label, td, th'

const DRAG_PREVIEW_MEANINGFUL_TAGS = new Set([
  'BUTTON', 'A', 'INPUT', 'IMG', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI',
  'LABEL', 'TD', 'TH', 'SECTION', 'ARTICLE', 'ASIDE', 'NAV',
])

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/** Interactive element tags for blockInteractions guard */
const INTERACTIVE_TAGS = new Set([
  'BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL',
])

function isNativeInteractive(el: HTMLElement): boolean {
  if (INTERACTIVE_TAGS.has(el.tagName)) return true
  if (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') return true
  if (el.onclick || el.hasAttribute('tabindex')) return true
  return false
}

export function useOverlayInteraction(options: {
  /** Returns true when overlay is in an interactive state (not frozen, not design mode, not draw mode) */
  isInteractive: () => boolean
  /** Returns true when blockInteractions setting is on */
  isBlockingInteractions?: () => boolean
  /** Returns true when a popup (pending or edit) is currently shown */
  hasPopup?: () => boolean
  /** Called to shake the visible popup (UX feedback on second click) */
  onShakePopup?: () => void
  /** Returns the current scrollY value */
  getScrollY: () => number
  /** Returns the current Vue detection mode ('off' | 'filtered' | 'smart' | 'all') */
  getVueMode?: () => VueDetectionConfig['mode']
  /** Called when user hovers an element */
  onHover: (info: HoverInfo | null) => void
  /** Called with (clientX, clientY) position on hover move */
  onHoverPosition: (x: number, y: number) => void
  /** Called when a click or finalized drag selection creates a pending annotation */
  onClickElement: (pending: PendingAnnotation) => void
}) {
  const {
    isInteractive, isBlockingInteractions, hasPopup, onShakePopup,
    getScrollY, getVueMode, onHover, onHoverPosition, onClickElement,
  } = options

  // Drag-selection state
  const isDragging = ref(false)
  const dragState = ref<DragState | null>(null)
  const dragRectRef = ref<HTMLDivElement | null>(null)
  const dragHighlightRects = ref<DragHighlightRect[]>([])

  // Scroll suppression
  let scrollTimer: ReturnType<typeof setTimeout> | null = null
  const isScrolling = ref(false)
  let lastElementUpdate = 0

  // Accumulated cmd+shift+click elements (cleared when pendingAnnotation is set)
  const pendingMultiSelectElements = ref<PendingMultiSelectItem[]>([])

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Recursively pierces shadow DOMs to find the deepest element at a point.
   * Matches React's deepElementFromPoint (lines 238-250).
   */
  function deepElementFromPoint(x: number, y: number): HTMLElement | null {
    let element = document.elementFromPoint(x, y) as HTMLElement | null
    if (!element) return null
    while (element?.shadowRoot) {
      const deeper = element.shadowRoot.elementFromPoint(x, y) as HTMLElement | null
      if (!deeper || deeper === element) break
      element = deeper
    }
    return element
  }

  /**
   * Returns the topmost non-toolbar element at viewport coords (x, y).
   * Uses deepElementFromPoint for shadow DOM piercing, then filters toolbar elements.
   */
  function elementFromPoint(x: number, y: number): HTMLElement | null {
    const els = document.elementsFromPoint(x, y)
    return (els.find(
      (el) =>
        !closestCrossingShadow(el, '[data-feedback-toolbar]') &&
        !closestCrossingShadow(el, '[data-agentation-root]') &&
        !closestCrossingShadow(el, '[data-annotation-marker]') &&
        !closestCrossingShadow(el, '[data-annotation-popup]') &&
        !closestCrossingShadow(el, '[data-control-panel]') &&
        !closestCrossingShadow(el, '[data-control-panel-dropdown]'),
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

  function isElementFixed(element: HTMLElement): boolean {
    let current: HTMLElement | null = element
    while (current && current !== document.body) {
      const style = window.getComputedStyle(current)
      const position = style.position
      if (position === 'fixed' || position === 'sticky') return true
      current = current.parentElement
    }
    return false
  }

  function buildElementMetadata(target: HTMLElement) {
    return {
      nearbyText: getNearbyText(target),
      cssClasses: getElementClasses(target),
      fullPath: getFullElementPath(target),
      accessibility: getAccessibilityInfo(target),
      computedStyles: getForensicComputedStyles(target),
      computedStylesObj: getDetailedComputedStyles(target),
      nearbyElements: getNearbyElements(target),
      sourceFile: detectSourceFile(target),
    }
  }

  function getDragBox(startX: number, startY: number, endX: number, endY: number) {
    const left = Math.min(startX, endX)
    const top = Math.min(startY, endY)
    const right = Math.max(startX, endX)
    const bottom = Math.max(startY, endY)
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
    }
  }

  function intersectsBox(
    rect: DOMRect,
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): boolean {
    return rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top
  }

  function isPreviewMeaningfulElement(el: HTMLElement): boolean {
    const tagName = el.tagName
    let shouldInclude = DRAG_PREVIEW_MEANINGFUL_TAGS.has(tagName)

    if (!shouldInclude && (tagName === 'DIV' || tagName === 'SPAN')) {
      const hasText = !!el.textContent && el.textContent.trim().length > 0
      const isInteractive =
        el.onclick !== null ||
        el.getAttribute('role') === 'button' ||
        el.getAttribute('role') === 'link' ||
        el.classList.contains('clickable') ||
        el.hasAttribute('data-clickable')

      if (
        (hasText || isInteractive) &&
        !el.querySelector('p, h1, h2, h3, h4, h5, h6, button, a')
      ) {
        shouldInclude = true
      }
    }

    return shouldInclude
  }

  function getFilteredDragPreviewRects(
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): DragHighlightRect[] {
    const candidateElements = new Set<HTMLElement>()
    const midX = (left + right) / 2
    const midY = (top + bottom) / 2
    const points = [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
      [midX, midY],
      [midX, top],
      [midX, bottom],
      [left, midY],
      [right, midY],
    ] as const

    for (const [x, y] of points) {
      const elements = document.elementsFromPoint(x, y)
      for (const el of elements) {
        if (el instanceof HTMLElement) candidateElements.add(el)
      }
    }

    document.querySelectorAll(DRAG_NEARBY_SELECTOR).forEach((el) => {
      if (!(el instanceof HTMLElement)) return
      const rect = el.getBoundingClientRect()
      const centerX = rect.left + rect.width / 2
      const centerY = rect.top + rect.height / 2
      const centerInside =
        centerX >= left && centerX <= right && centerY >= top && centerY <= bottom

      const overlapX = Math.min(rect.right, right) - Math.max(rect.left, left)
      const overlapY = Math.min(rect.bottom, bottom) - Math.max(rect.top, top)
      const overlapArea = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0
      const elementArea = rect.width * rect.height
      const overlapRatio = elementArea > 0 ? overlapArea / elementArea : 0

      if (centerInside || overlapRatio > 0.5) {
        candidateElements.add(el)
      }
    })

    // Match React's approach: filter candidates, then deduplicate by geometric
    // rect containment (not DOM hierarchy) to handle absolute/fixed children correctly
    const allMatching: DOMRect[] = []

    for (const el of candidateElements) {
      if (
        closestCrossingShadow(el, '[data-feedback-toolbar]') ||
        closestCrossingShadow(el, '[data-annotation-marker]') ||
        closestCrossingShadow(el, '[data-control-panel]') ||
        closestCrossingShadow(el, '[data-control-panel-dropdown]')
      ) {
        continue
      }

      const rect = el.getBoundingClientRect()
      if (rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.5) {
        continue
      }
      if (rect.width < 10 || rect.height < 10) continue
      if (!intersectsBox(rect, left, top, right, bottom)) continue
      if (!isPreviewMeaningfulElement(el)) continue

      // Geometric dedup: skip if an existing rect fully contains this one
      let dominated = false
      for (const existingRect of allMatching) {
        if (
          existingRect.left <= rect.left &&
          existingRect.right >= rect.right &&
          existingRect.top <= rect.top &&
          existingRect.bottom >= rect.bottom
        ) {
          dominated = true
          break
        }
      }
      if (!dominated) allMatching.push(rect)
    }

    return allMatching.map((rect) => ({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    }))
  }

  function isFinalExcluded(el: HTMLElement): boolean {
    return !!(
      closestCrossingShadow(el, '[data-feedback-toolbar]') ||
      closestCrossingShadow(el, '[data-annotation-marker]') ||
      closestCrossingShadow(el, '[data-control-panel]') ||
      closestCrossingShadow(el, '[data-control-panel-dropdown]')
    )
  }

  function isFinalSizeOk(el: HTMLElement, rect: DOMRect): boolean {
    if (rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.5) return false
    if (rect.width < 10 || rect.height < 10) return false
    return true
  }

  function getFinalDragElements(
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): Array<{ element: HTMLElement; rect: DOMRect }> {
    // Use same candidate gathering as the preview (elementsFromPoint sampling
    // + querySelectorAll with broad selector) so the final selection matches
    // what the user saw highlighted during drag
    const candidateElements = new Set<HTMLElement>()
    const midX = (left + right) / 2
    const midY = (top + bottom) / 2
    const points = [
      [left, top], [right, top], [left, bottom], [right, bottom],
      [midX, midY], [midX, top], [midX, bottom], [left, midY], [right, midY],
    ] as const

    for (const [x, y] of points) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el instanceof HTMLElement) candidateElements.add(el)
      }
    }

    document.querySelectorAll(DRAG_NEARBY_SELECTOR).forEach((el) => {
      if (!(el instanceof HTMLElement)) return
      const rect = el.getBoundingClientRect()
      const centerX = rect.left + rect.width / 2
      const centerY = rect.top + rect.height / 2
      if (
        (centerX >= left && centerX <= right && centerY >= top && centerY <= bottom) ||
        (() => {
          const ox = Math.min(rect.right, right) - Math.max(rect.left, left)
          const oy = Math.min(rect.bottom, bottom) - Math.max(rect.top, top)
          const area = rect.width * rect.height
          return ox > 0 && oy > 0 && area > 0 && (ox * oy) / area > 0.5
        })()
      ) {
        candidateElements.add(el)
      }
    })

    // Filter and classify candidates (same logic as preview)
    const allMatching: Array<{ element: HTMLElement; rect: DOMRect }> = []

    for (const el of candidateElements) {
      if (isFinalExcluded(el)) continue
      const rect = el.getBoundingClientRect()
      if (!isFinalSizeOk(el, rect)) continue
      if (!intersectsBox(rect, left, top, right, bottom)) continue

      const tagName = el.tagName
      if (DRAG_PREVIEW_MEANINGFUL_TAGS.has(tagName)) {
        allMatching.push({ element: el, rect })
        continue
      }

      if (tagName === 'DIV' || tagName === 'SPAN') {
        if (el.textContent && el.textContent.trim().length > 0) {
          allMatching.push({ element: el, rect })
        }
      }
    }

    // Dedup: remove elements whose parent is also matched.
    // Exception: keep interactive divs (cursor:pointer) as atomic units —
    // their children are removed instead.
    const interactiveParents = new Set<HTMLElement>()
    for (const { element: el } of allMatching) {
      if ((el.tagName === 'DIV' || el.tagName === 'SPAN') &&
          window.getComputedStyle(el).cursor === 'pointer') {
        interactiveParents.add(el)
      }
    }

    return allMatching.filter(({ element }) => {
      // If inside an interactive parent, drop this child
      for (const parent of interactiveParents) {
        if (parent !== element && parent.contains(element)) return false
      }
      // Standard leaf filter for everything else
      return !allMatching.some(
        ({ element: other }) => other !== element && element.contains(other) && !interactiveParents.has(element),
      )
    })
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

    // Suppress hover when mouse is over toolbar, panels, markers, or teleported dropdowns
    const rawTarget = e.target as HTMLElement | null
    if (rawTarget && (
      rawTarget.closest('[data-feedback-toolbar]') ||
      rawTarget.closest('[data-agentation-root]') ||
      rawTarget.closest('[data-control-panel]') ||
      rawTarget.closest('[data-control-panel-dropdown]') ||
      rawTarget.closest('[data-annotation-popup]')
    )) {
      onHover(null)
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
  // Capture-phase click handler — 1:1 PORT OF REACT (lines 1926-2068)
  // ---------------------------------------------------------------------------
  // This is THE click handler that does EVERYTHING: blocking, shaking, multi-select,
  // and annotation creation. Matches React exactly.

  // Tracks whether a drag just finished so the click event that follows is swallowed
  let justFinishedDrag = false

  function handleCaptureClick(e: MouseEvent): void {
    // React line 1931-1934: swallow click after drag
    if (justFinishedDrag) {
      justFinishedDrag = false
      return
    }

    // React line 1937: use composedPath for shadow DOM
    const target = (e.composedPath()[0] || e.target) as HTMLElement

    // React lines 1939-1941: let toolbar/popup/marker/dropdown clicks through
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return
    if (closestCrossingShadow(target, '[data-control-panel-dropdown]')) return

    // React lines 1943-1980: cmd+shift+click for multi-element selection
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && !hasPopup?.()) {
      e.preventDefault()
      e.stopPropagation()

      const elementUnder = deepElementFromPoint(e.clientX, e.clientY)
      if (!elementUnder) return

      const { name: rawName, path } = identifyElement(elementUnder)
      const presentation = getElementPresentation(elementUnder, rawName)

      // Toggle: check if already selected
      const existingIndex = pendingMultiSelectElements.value.findIndex(
        (item) => item.element === elementUnder,
      )

      if (existingIndex >= 0) {
        // Deselect
        pendingMultiSelectElements.value = pendingMultiSelectElements.value.filter(
          (_, i) => i !== existingIndex,
        )
      } else {
        // Select
        pendingMultiSelectElements.value = [
          ...pendingMultiSelectElements.value,
          {
            element: elementUnder,
            name: presentation.name,
            path,
            vueComponents: presentation.vueComponents,
          },
        ]
      }
      return
    }

    // React lines 1983-1986: check if target is interactive
    const isInteractiveEl = closestCrossingShadow(
      target,
      "button, a, input, select, textarea, [role='button'], [onclick]",
    )

    // React lines 1988-1993: block interactions on interactive elements when enabled
    if (isBlockingInteractions?.() && isInteractiveEl) {
      e.preventDefault()
      e.stopPropagation()
      // Still fall through to create annotation
    }

    // React lines 1995-2002: if pendingAnnotation exists, shake popup
    if (hasPopup?.()) {
      if (isInteractiveEl && !isBlockingInteractions?.()) {
        return // Let the native click through when blocking is off
      }
      e.preventDefault()
      onShakePopup?.()
      return
    }

    // React line 1928: only proceed when toolbar is active and not in draw/design mode
    if (!isInteractive()) return

    // React line 2013: prevent default on ALL page clicks
    e.preventDefault()

    // React lines 2015-2016: get element under cursor
    const elementUnder = deepElementFromPoint(e.clientX, e.clientY)
    if (!elementUnder) return

    // React lines 2018-2022: identify element
    const { name: rawName, path: elementPath } = identifyElement(elementUnder)
    const presentation = getElementPresentation(elementUnder, rawName)
    const rect = elementUnder.getBoundingClientRect()
    const x = (e.clientX / window.innerWidth) * 100

    // React lines 2025-2026: handle fixed positioning
    const isFixed = isElementFixed(elementUnder)
    const y = isFixed ? e.clientY : e.clientY + window.scrollY

    // React lines 2028-2032: capture selected text
    const selection = window.getSelection()
    let selectedText: string | undefined
    if (selection && selection.toString().trim().length > 0) {
      selectedText = selection.toString().trim().slice(0, 500)
    }

    // React lines 2038-2062: create pending annotation
    const pending: PendingAnnotation = {
      x,
      y,
      clientY: e.clientY,
      element: presentation.name,
      elementPath,
      selectedText,
      boundingBox: {
        x: rect.left,
        y: isFixed ? rect.top : rect.top + window.scrollY,
        width: rect.width,
        height: rect.height,
      },
      isFixed,
      ...buildElementMetadata(elementUnder),
      targetElement: elementUnder,
      cssSelector: getCssSelector(elementUnder),
      vueComponents: presentation.vueComponents,
    }

    onClickElement(pending)
    onHover(null)
  }

  // ---------------------------------------------------------------------------
  // Mouse down — ONLY for drag initiation (React lines 2125-2188)
  // ---------------------------------------------------------------------------

  let mouseDownX = 0
  let mouseDownY = 0
  let mouseDownPos: { x: number; y: number } | null = null

  function handleMouseDown(e: MouseEvent): void {
    // React line 2127: skip if popup open or not active
    if (hasPopup?.()) return
    if (!isInteractive()) return

    // React line 2131: use composedPath for shadow DOM
    const target = (e.composedPath()[0] || e.target) as HTMLElement

    // React lines 2133-2135: skip toolbar/marker/popup/dropdown
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (closestCrossingShadow(target, '[data-control-panel-dropdown]')) return

    // React lines 2137-2180: don't start drag on text elements - allow native text selection
    if (TEXT_TAGS.has(target.tagName) || target.isContentEditable) {
      return
    }

    // React line 2182-2183: prevent text selection during drag, store position
    e.preventDefault()
    mouseDownPos = { x: e.clientX, y: e.clientY }
    mouseDownX = e.clientX
    mouseDownY = e.clientY
  }

  // ---------------------------------------------------------------------------
  // Mouse move — hover tracking + drag rect (React lines 2190-2310)
  // ---------------------------------------------------------------------------

  function handleWindowMouseMove(e: MouseEvent): void {
    // Hover tracking
    handleMouseMove(e)

    // React line 2195: no drag if no mousedown position
    if (!mouseDownPos) return

    // React lines 2197-2206: check threshold for drag start
    const dx = e.clientX - mouseDownPos.x
    const dy = e.clientY - mouseDownPos.y
    const distance = dx * dx + dy * dy
    const thresholdSq = DRAG_THRESHOLD * DRAG_THRESHOLD

    if (!isDragging.value && distance >= thresholdSq) {
      startDrag(mouseDownPos.x, mouseDownPos.y)
      e.preventDefault()
    }

    if (isDragging.value) {
      updateDragRect(e.clientX, e.clientY)

      const now = Date.now()
      if (now - lastElementUpdate < ELEMENT_UPDATE_THROTTLE) return
      lastElementUpdate = now

      const box = getDragBox(mouseDownX, mouseDownY, e.clientX, e.clientY)
      dragHighlightRects.value = getFilteredDragPreviewRects(
        box.left,
        box.top,
        box.right,
        box.bottom,
      )
    }
  }

  // ---------------------------------------------------------------------------
  // Mouse up — ONLY for drag completion (annotation created in capture click)
  // ---------------------------------------------------------------------------

  function handleWindowMouseUp(_e: MouseEvent): void {
    if (isDragging.value) {
      commitDrag(_e.clientX, _e.clientY)
    }
    // Reset mousedown tracking
    mouseDownPos = null
  }

  function createMultiSelectPendingAnnotation(): void {
    if (pendingMultiSelectElements.value.length === 0) return

    const firstItem = pendingMultiSelectElements.value[0]
    const firstEl = firstItem.element
    const isMulti = pendingMultiSelectElements.value.length > 1
    const freshRects = pendingMultiSelectElements.value.map((item) =>
      item.element.getBoundingClientRect(),
    )

    if (!isMulti) {
      const rect = freshRects[0]
      const isFixed = isElementFixed(firstEl)

      onClickElement({
        x: (rect.left / window.innerWidth) * 100,
        y: isFixed ? rect.top : rect.top + getScrollY(),
        clientY: rect.top,
        element: firstItem.name,
        elementPath: firstItem.path,
        boundingBox: {
          x: rect.left,
          y: isFixed ? rect.top : rect.top + getScrollY(),
          width: rect.width,
          height: rect.height,
        },
        isFixed,
        ...buildElementMetadata(firstEl),
        cssSelector: getCssSelector(firstEl),
        vueComponents: firstItem.vueComponents,
      })
    } else {
      const bounds = {
        left: Math.min(...freshRects.map((r) => r.left)),
        top: Math.min(...freshRects.map((r) => r.top)),
        right: Math.max(...freshRects.map((r) => r.right)),
        bottom: Math.max(...freshRects.map((r) => r.bottom)),
      }

      const names = pendingMultiSelectElements.value
        .slice(0, 5)
        .map((item) => item.name)
        .join(', ')
      const suffix =
        pendingMultiSelectElements.value.length > 5
          ? ` +${pendingMultiSelectElements.value.length - 5} more`
          : ''

      const elementBoundingBoxes = freshRects.map((rect) => ({
        x: rect.left,
        y: rect.top + getScrollY(),
        width: rect.width,
        height: rect.height,
      }))

      const lastItem = pendingMultiSelectElements.value[pendingMultiSelectElements.value.length - 1]
      const lastEl = lastItem.element
      const lastRect = freshRects[freshRects.length - 1]
      const lastCenterX = lastRect.left + lastRect.width / 2
      const lastCenterY = lastRect.top + lastRect.height / 2
      const lastIsFixed = isElementFixed(lastEl)

      onClickElement({
        x: (lastCenterX / window.innerWidth) * 100,
        y: lastIsFixed ? lastCenterY : lastCenterY + getScrollY(),
        clientY: lastCenterY,
        element: `${pendingMultiSelectElements.value.length} elements: ${names}${suffix}`,
        elementPath: 'multi-select',
        boundingBox: {
          x: bounds.left,
          y: bounds.top + getScrollY(),
          width: bounds.right - bounds.left,
          height: bounds.bottom - bounds.top,
        },
        isMultiSelect: true,
        isFixed: lastIsFixed,
        elementBoundingBoxes,
        multiSelectElements: pendingMultiSelectElements.value.map((item) => item.element),
        targetElement: lastEl,
        ...buildElementMetadata(firstEl),
      })
    }

    pendingMultiSelectElements.value = []
    onHover(null)
  }

  function clearPendingMultiSelect(): void {
    pendingMultiSelectElements.value = []
  }

  // ---------------------------------------------------------------------------
  // Drag selection
  // ---------------------------------------------------------------------------

  function startDrag(x: number, y: number): void {
    isDragging.value = true
    dragState.value = { startX: x, startY: y, currentX: x, currentY: y }
    dragHighlightRects.value = []
    lastElementUpdate = 0
  }

  function updateDragRect(x: number, y: number): void {
    if (!dragState.value) return
    dragState.value = { ...dragState.value, currentX: x, currentY: y }

    const rect = dragRectStyle()
    if (dragRectRef.value) {
      const el = dragRectRef.value
      el.style.transform = `translate(${rect.x}px, ${rect.y}px)`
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
    const bounds = getDragBox(dragState.value.startX, dragState.value.startY, endX, endY)

    isDragging.value = false
    dragState.value = null
    dragHighlightRects.value = []
    justFinishedDrag = true

    const finalElements = getFinalDragElements(
      bounds.left,
      bounds.top,
      bounds.right,
      bounds.bottom,
    )

    const x = (endX / window.innerWidth) * 100
    const y = endY + scrollY

    if (finalElements.length > 0) {
      const mergedBounds = finalElements.reduce(
        (acc, { rect }) => ({
          left: Math.min(acc.left, rect.left),
          top: Math.min(acc.top, rect.top),
          right: Math.max(acc.right, rect.right),
          bottom: Math.max(acc.bottom, rect.bottom),
        }),
        { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
      )

      const elementNames = finalElements
        .slice(0, 5)
        .map(({ element }) => identifyElement(element).name)
        .join(', ')
      const suffix = finalElements.length > 5 ? ` +${finalElements.length - 5} more` : ''

      const firstElement = finalElements[0].element
      onClickElement({
        x,
        y,
        clientY: endY,
        element: `${finalElements.length} elements: ${elementNames}${suffix}`,
        elementPath: 'multi-select',
        boundingBox: {
          x: mergedBounds.left,
          y: mergedBounds.top + scrollY,
          width: mergedBounds.right - mergedBounds.left,
          height: mergedBounds.bottom - mergedBounds.top,
        },
        isMultiSelect: true,
        ...buildElementMetadata(firstElement),
      })
    } else if (bounds.width > 20 && bounds.height > 20) {
      onClickElement({
        x,
        y,
        clientY: endY,
        element: 'Area selection',
        elementPath: `region at (${Math.round(bounds.left)}, ${Math.round(bounds.top)})`,
        boundingBox: {
          x: bounds.left,
          y: bounds.top + scrollY,
          width: bounds.width,
          height: bounds.height,
        },
        isMultiSelect: true,
      })
    }

    onHover(null)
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
    // Capture-phase click to block link navigation (mirrors React's click handler)
    document.addEventListener('click', handleCaptureClick, true)
    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    window.addEventListener('scroll', handleScroll, { passive: true })
  })

  onUnmounted(() => {
    document.removeEventListener('click', handleCaptureClick, true)
    window.removeEventListener('mousedown', handleMouseDown)
    window.removeEventListener('mousemove', handleWindowMouseMove)
    window.removeEventListener('mouseup', handleWindowMouseUp)
    window.removeEventListener('scroll', handleScroll)
    if (scrollTimer) clearTimeout(scrollTimer)
  })

  return {
    isDragging,
    dragState,
    dragRectRef,
    dragHighlightRects,
    isScrolling,
    pendingMultiSelectElements,
    createMultiSelectPendingAnnotation,
    clearPendingMultiSelect,
    dragRectStyle,
  }
}
