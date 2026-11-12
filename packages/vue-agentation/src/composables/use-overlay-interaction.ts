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
import {
  elementsFromPointDeep,
  ensureStylesLoaded,
  getStyleOf,
  getTopRect,
  isDocumentBody,
  toFramePoint,
} from '../utils/frame-pierce'
// Measurement utils — reused for coverage-based marquee selection
import { getBodyElementsCached, getRectFromDomCached } from '../measurement/utils/dom'
import { intersectionArea, rectArea, rectsOverlap } from '../measurement/utils/geometry'
import type { Rect } from '../measurement/types'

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

const DRAG_PREVIEW_MEANINGFUL_TAGS = new Set([
  'BUTTON', 'A', 'INPUT', 'IMG', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI',
  'LABEL', 'TD', 'TH', 'SECTION', 'ARTICLE', 'ASIDE', 'NAV',
])

// Coverage-based selection constants (ported from mesurer's pickMultiTargets)
const MIN_DRAG_ELEMENT_SIZE = 8 // px — minimum element dimension
const MIN_DRAG_ELEMENT_COVERAGE = 0.35 // element must be 35%+ overlapped by marquee
const ANCESTOR_PRUNE_SCALE = 1.6 // ancestor must be 1.6x larger to be pruned
const ANCESTOR_KEEP_COVERAGE = 0.92 // keep ancestor if 92%+ covered by marquee
const MEASURE_TRANSITION_MS = 140 // ms — originRect snap animation duration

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

// ---------------------------------------------------------------------------
// Overlay target resolution (exported for handoff / multi-select reuse)
// ---------------------------------------------------------------------------

/** Semantic tags preferred for annotation targeting (matches CLAUDE.md). */
const SEMANTIC_TAGS = new Set([
  'BUTTON', 'A', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'LI', 'LABEL', 'IMG', 'INPUT', 'TD', 'TH',
])

/** Walk up to the nearest semantic ancestor. div/span counts only when cursor:pointer. */
function findSemanticAncestor(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null
  let current: HTMLElement | null = el
  while (current && !isDocumentBody(current)) {
    if (SEMANTIC_TAGS.has(current.tagName)) return current
    if (current.tagName === 'DIV' || current.tagName === 'SPAN') {
      const cursor = getStyleOf(current).cursor
      if (cursor === 'pointer') return current
    }
    current = current.parentElement
  }
  return el
}

export type Point = { x: number; y: number }

export type ResolveOverlayTargetOptions = {
  /** Walk up to nearest semantic ancestor (button, a, p, h1-h6, li, label, img, input, td, th)
   * or cursor:pointer div/span. Default: false. */
  semanticTagPreference?: boolean
}

/**
 * Resolve the topmost page-content element at a viewport point, skipping
 * Agentation UI (toolbar, popup, marker, control panel, etc.).
 * Used by hover tracking and reused by handoff/multi-select code paths.
 */
export function resolveOverlayTarget(
  point: Point,
  opts: ResolveOverlayTargetOptions = {},
): HTMLElement | null {
  const els = elementsFromPointDeep(point.x, point.y)
  const found = (els.find(
    (el) =>
      !closestCrossingShadow(el, '[data-feedback-toolbar]') &&
      !closestCrossingShadow(el, '[data-agentation-root]') &&
      !closestCrossingShadow(el, '[data-agentation-shield]') &&
      !closestCrossingShadow(el, '[data-annotation-marker]') &&
      !closestCrossingShadow(el, '[data-annotation-popup]') &&
      !closestCrossingShadow(el, '[data-control-panel]') &&
      !closestCrossingShadow(el, '[data-control-panel-dropdown]'),
  ) as HTMLElement | undefined) ?? null

  if (!found) return null
  if (opts.semanticTagPreference) return findSemanticAncestor(found)
  return found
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

  // originRect animation — multi-select outlines animate from drag rect to element positions
  const selectionOriginRect = ref<DragHighlightRect | null>(null)
  let originRectCleanupTimer: ReturnType<typeof setTimeout> | null = null

  // Scroll suppression
  let scrollTimer: ReturnType<typeof setTimeout> | null = null
  const isScrolling = ref(false)
  let lastElementUpdate = 0

  // Accumulated shift+click elements (cleared when pendingAnnotation is set)
  const pendingMultiSelectElements = ref<PendingMultiSelectItem[]>([])

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Recursively pierces shadow DOMs to find the deepest element at a point.
   * Matches React's deepElementFromPoint (lines 238-250).
   */
  function deepElementFromPoint(x: number, y: number): HTMLElement | null {
    // Skip the agentation click-shield (which sits above the page in targeting
    // modes) so we resolve the actual underlying page element. elementsFromPoint
    // returns z-ordered results; the shield is filtered out and we take the
    // next-deepest hit before piercing shadow DOMs.
    const els = elementsFromPointDeep(x, y)
    let element = els.find(el => !el.closest('[data-agentation-shield]')) ?? null
    if (!element) return null
    while (element?.shadowRoot) {
      const local = toFramePoint(element, x, y)
      const deeper = element.shadowRoot.elementFromPoint(local.x, local.y) as HTMLElement | null
      if (!deeper || deeper === element) break
      element = deeper
    }
    return element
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
    while (current && !isDocumentBody(current)) {
      const style = getStyleOf(current)
      const position = style.position
      if (position === 'fixed' || position === 'sticky') return true
      current = current.parentElement
    }
    return false
  }

  async function buildElementMetadata(target: HTMLElement) {
    await ensureStylesLoaded(target)
    return {
      nearbyText: getNearbyText(target),
      cssClasses: getElementClasses(target),
      fullPath: getFullElementPath(target),
      accessibility: getAccessibilityInfo(target),
      computedStyles: getForensicComputedStyles(target),
      computedStylesObj: getDetailedComputedStyles(target),
      nearbyElements: getNearbyElements(target),
      sourceFile: await detectSourceFile(target),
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

  function isPreviewMeaningfulElement(el: HTMLElement): boolean {
    const tagName = el.tagName
    if (DRAG_PREVIEW_MEANINGFUL_TAGS.has(tagName)) return true

    if (tagName === 'DIV' || tagName === 'SPAN') {
      // Interactive cursor (pointer/text) → always meaningful.
      // Coverage-aware ancestor pruning handles parent-child overlap,
      // so we don't need the inner-semantic-children exclusion here.
      const cursor = getStyleOf(el).cursor
      if (cursor === 'pointer' || cursor === 'text') return true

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
        return true
      }
    }

    return false
  }

  /**
   * Gather candidate elements for marquee selection using full DOM traversal
   * with frame-level caching (from measurement utils), then apply semantic
   * filtering + coverage-based selection (hybrid of both modes).
   */
  function getDragCandidates(
    selectionRect: Rect,
  ): Array<{ element: HTMLElement; rect: Rect; elementCoverage: number }> {
    const elements = getBodyElementsCached()
    const candidates: Array<{ element: HTMLElement; rect: Rect; elementCoverage: number }> = []

    for (const el of elements) {
      // Exclude toolbar / marker / panel elements
      if (
        closestCrossingShadow(el, '[data-feedback-toolbar]') ||
        closestCrossingShadow(el, '[data-annotation-marker]') ||
        closestCrossingShadow(el, '[data-control-panel]') ||
        closestCrossingShadow(el, '[data-control-panel-dropdown]')
      ) {
        continue
      }

      const rect = getRectFromDomCached(el)

      // Size filters
      if (rect.width < MIN_DRAG_ELEMENT_SIZE || rect.height < MIN_DRAG_ELEMENT_SIZE) continue
      if (rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.5) continue

      // Quick overlap check
      if (!rectsOverlap(selectionRect, rect)) continue

      // Semantic filter — only meaningful elements for annotation
      if (!isPreviewMeaningfulElement(el)) continue

      // Coverage threshold — element must be substantially inside the marquee
      const overlap = intersectionArea(selectionRect, rect)
      const area = Math.max(1, rectArea(rect))
      const elementCoverage = overlap / area
      if (elementCoverage < MIN_DRAG_ELEMENT_COVERAGE) continue

      candidates.push({ element: el, rect, elementCoverage })
    }

    return candidates
  }

  /**
   * Coverage-aware ancestor pruning (ported from mesurer's pickMultiTargets).
   * Removes ancestor-like elements unless they are 92%+ covered by the marquee.
   */
  function pruneDragAncestors(
    candidates: Array<{ element: HTMLElement; rect: Rect; elementCoverage: number }>,
  ): Array<{ element: HTMLElement; rect: Rect }> {
    const pruned = candidates.filter((candidate, index) => {
      return !candidates.some((other, otherIndex) => {
        if (index === otherIndex) return false
        const candidateArea = rectArea(candidate.rect)
        const otherArea = rectArea(other.rect)
        const isAncestorLike =
          candidateArea > otherArea * ANCESTOR_PRUNE_SCALE &&
          candidate.rect.left <= other.rect.left &&
          candidate.rect.top <= other.rect.top &&
          candidate.rect.left + candidate.rect.width >= other.rect.left + other.rect.width &&
          candidate.rect.top + candidate.rect.height >= other.rect.top + other.rect.height
        return isAncestorLike && candidate.elementCoverage < ANCESTOR_KEEP_COVERAGE
      })
    })
    const result = pruned.length > 0 ? pruned : candidates
    return result
      .sort((a, b) => rectArea(a.rect) - rectArea(b.rect))
      .map(({ element, rect }) => ({ element, rect }))
  }

  /**
   * Interactive parent collapse — elements with cursor:pointer or cursor:text
   * are treated as atomic annotation units. Their DOM children are removed
   * from the selection so the AI receives "2 cards" not "11 spans".
   * Applied in both preview and final for consistent UX.
   */
  function collapseInteractiveParents(
    items: Array<{ element: HTMLElement; rect: Rect }>,
  ): Array<{ element: HTMLElement; rect: Rect }> {
    const atomicParents = new Set<HTMLElement>()
    for (const { element: el } of items) {
      const cursor = getStyleOf(el).cursor
      if (cursor === 'pointer' || cursor === 'text') {
        atomicParents.add(el)
      }
    }
    if (atomicParents.size === 0) return items
    return items.filter(({ element }) => {
      for (const parent of atomicParents) {
        if (parent !== element && parent.contains(element)) return false
      }
      return true
    })
  }

  /** Shared pipeline: candidates → ancestor prune → interactive parent collapse */
  function selectDragElements(
    left: number, top: number, right: number, bottom: number,
  ): Array<{ element: HTMLElement; rect: Rect }> {
    const selectionRect: Rect = { left, top, width: right - left, height: bottom - top }
    const candidates = getDragCandidates(selectionRect)
    const pruned = pruneDragAncestors(candidates)
    return collapseInteractiveParents(pruned)
  }

  function getFilteredDragPreviewRects(
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): DragHighlightRect[] {
    return selectDragElements(left, top, right, bottom).map(({ rect }) => ({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    }))
  }

  function getFinalDragElements(
    left: number,
    top: number,
    right: number,
    bottom: number,
  ): Array<{ element: HTMLElement; rect: Rect }> {
    return selectDragElements(left, top, right, bottom)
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

    // Suppress hover when mouse is over toolbar, panels, markers, teleported dropdowns, or context menu
    const rawTarget = e.target as HTMLElement | null
    if (rawTarget && (
      rawTarget.closest('[data-feedback-toolbar]') ||
      rawTarget.closest('[data-agentation-root]') ||
      rawTarget.closest('[data-control-panel]') ||
      rawTarget.closest('[data-control-panel-dropdown]') ||
      rawTarget.closest('[data-annotation-popup]') ||
      rawTarget.closest('[data-agentation-context-menu]')
    )) {
      onHover(null)
      return
    }

    const target = resolveOverlayTarget({ x: e.clientX, y: e.clientY })
    if (!target) {
      onHover(null)
      return
    }

    const { name: elementName } = identifyElement(target)
    const presentation = getElementPresentation(target, elementName)

    onHover({
      rect: getTopRect(target),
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

  async function handleCaptureClick(e: MouseEvent): Promise<void> {
    // Ignore programmatic/synthetic clicks (e.g. a.click() for file downloads).
    // isTrusted is false for script-dispatched events, true for real user gestures.
    if (!e.isTrusted) return

    // React line 1931-1934: swallow click after drag
    if (justFinishedDrag) {
      justFinishedDrag = false
      return
    }

    // React line 1937: use composedPath for shadow DOM
    const target = (e.composedPath()[0] || e.target) as HTMLElement

    // React lines 1939-1941: let toolbar/popup/marker/dropdown/context-menu clicks through.
    // [data-agentation-root] covers teleported agentation chrome (e.g. the
    // inspect-mode spec card) — without this bail, blockInteractions would
    // preventDefault clicks on its buttons before they reach their handlers.
    // Mirrors the bail list in handleMouseMove (line 468).
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return
    if (closestCrossingShadow(target, '[data-control-panel-dropdown]')) return
    if (closestCrossingShadow(target, '[data-agentation-context-menu]')) return
    if (closestCrossingShadow(target, '[data-agentation-root]')) return

    // Shift+click accumulates elements for one multi-element annotation. It only
    // applies while annotation is interactive, so shift-clicks in draw, measure,
    // inspect and design modes (or with the toolbar off) stay untouched.
    if (e.shiftKey && !hasPopup?.() && isInteractive()) {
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
    const rect = getTopRect(elementUnder)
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
      ...await buildElementMetadata(elementUnder),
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

    // React lines 2133-2135: skip toolbar/marker/popup/dropdown/context-menu
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (closestCrossingShadow(target, '[data-control-panel-dropdown]')) return
    if (closestCrossingShadow(target, '[data-agentation-context-menu]')) return

    // React lines 2137-2180: don't start drag on text elements - allow native text selection.
    // Shift+mousedown would extend the browser selection across the page, which
    // fights shift+click multi-select, so it is suppressed.
    if (TEXT_TAGS.has(target.tagName) || target.isContentEditable) {
      if (e.shiftKey) e.preventDefault()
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

  async function handleWindowMouseUp(_e: MouseEvent): Promise<void> {
    if (isDragging.value) {
      await commitDrag(_e.clientX, _e.clientY)
    }
    // Reset mousedown tracking
    mouseDownPos = null
  }

  async function createMultiSelectPendingAnnotation(): Promise<void> {
    if (pendingMultiSelectElements.value.length === 0) return

    const firstItem = pendingMultiSelectElements.value[0]
    const firstEl = firstItem.element
    const isMulti = pendingMultiSelectElements.value.length > 1
    const freshRects = pendingMultiSelectElements.value.map((item) =>
      getTopRect(item.element),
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
        ...await buildElementMetadata(firstEl),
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
        ...await buildElementMetadata(firstEl),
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

  async function commitDrag(endX: number, endY: number): Promise<void> {
    if (!dragState.value) {
      isDragging.value = false
      return
    }

    const box = dragRectStyle()
    const scrollY = getScrollY()
    const bounds = getDragBox(dragState.value.startX, dragState.value.startY, endX, endY)

    // Capture drag rect as origin for snap animation before clearing state
    const originRect = { ...box }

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
          right: Math.max(acc.right, rect.left + rect.width),
          bottom: Math.max(acc.bottom, rect.top + rect.height),
        }),
        { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
      )

      const elementNames = finalElements
        .slice(0, 5)
        .map(({ element }) => identifyElement(element).name)
        .join(', ')
      const suffix = finalElements.length > 5 ? ` +${finalElements.length - 5} more` : ''

      const firstElement = finalElements[0].element

      // Set origin rect for snap animation — outlines will transition from
      // drag rect position to actual element positions
      if (originRectCleanupTimer) clearTimeout(originRectCleanupTimer)
      selectionOriginRect.value = originRect
      originRectCleanupTimer = setTimeout(() => {
        selectionOriginRect.value = null
      }, MEASURE_TRANSITION_MS + 20) // small buffer after transition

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
        elementBoundingBoxes: finalElements.map(({ rect }) => ({
          x: rect.left,
          y: rect.top + scrollY,
          width: rect.width,
          height: rect.height,
        })),
        multiSelectElements: finalElements.map(({ element }) => element),
        targetElement: firstElement,
        ...await buildElementMetadata(firstElement),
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
    if (originRectCleanupTimer) clearTimeout(originRectCleanupTimer)
  })

  /**
   * Rebuild the pending-annotation fields for a new target element. Used by
   * the AnnotationPopup breadcrumb so a designer can re-anchor the in-flight
   * annotation onto an ancestor component without canceling and re-clicking.
   *
   * Reuses the same helpers as the initial click path so metadata stays in
   * lockstep. Does NOT mutate state — caller merges into the annotation store.
   */
  async function retargetPendingForElement(
    newEl: HTMLElement,
    forcedComponentName?: string,
  ): Promise<Partial<PendingAnnotation>> {
    const { name: rawName, path: elementPath } = identifyElement(newEl)
    const presentation = getElementPresentation(newEl, rawName)
    const rect = getTopRect(newEl)
    const isFixed = isElementFixed(newEl)

    return {
      element: presentation.name,
      elementPath,
      boundingBox: {
        x: rect.left,
        y: isFixed ? rect.top : rect.top + window.scrollY,
        width: rect.width,
        height: rect.height,
      },
      isFixed,
      ...await buildElementMetadata(newEl),
      targetElement: newEl,
      cssSelector: getCssSelector(newEl),
      vueComponents: presentation.vueComponents,
      forcedComponentName,
    }
  }

  return {
    isDragging,
    dragState,
    dragRectRef,
    dragHighlightRects,
    selectionOriginRect,
    isScrolling,
    pendingMultiSelectElements,
    createMultiSelectPendingAnnotation,
    clearPendingMultiSelect,
    dragRectStyle,
    retargetPendingForElement,
  }
}
