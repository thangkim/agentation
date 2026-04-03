// =============================================================================
// Element Selection Composable
// =============================================================================
//
// Manages hover detection, click handling, cmd+shift+click multi-select, and
// drag selection (rectangular area). Ported from React source index.tsx
// (hover/click handlers ~lines 1838–2555).
//
// Uses deepElementFromPoint to pierce shadow DOMs when finding elements.
//

import { ref, watch, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { identifyElement, closestCrossingShadow, getNearbyText, getElementClasses, getDetailedComputedStyles, getForensicComputedStyles, getFullElementPath, getAccessibilityInfo, getNearbyElements } from '../utils/element-identification'
import { getVueComponentChain } from '../utils/vue-detection'
import type { PendingAnnotation } from './use-annotations'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type HoverInfo = {
  element: string
  elementName: string
  elementPath: string
  rect: DOMRect | null
  vueComponents?: string | null
}

type MultiSelectItem = {
  element: HTMLElement
  rect: DOMRect
  name: string
  path: string
  vueComponents?: string
}

type DrawStroke = {
  id: string
  points: Array<{ x: number; y: number }>
  color: string
  fixed: boolean
}

// ---------------------------------------------------------------------------
// Helpers (framework-agnostic)
// ---------------------------------------------------------------------------

/**
 * Recursively pierces shadow DOMs to find the deepest element at a point.
 * document.elementFromPoint() stops at shadow hosts; we drill into open roots.
 */
export function deepElementFromPoint(x: number, y: number): HTMLElement | null {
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
 * Returns true if the element or any ancestor has fixed/sticky positioning.
 */
export function isElementFixed(element: HTMLElement): boolean {
  let current: HTMLElement | null = element
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current)
    if (style.position === 'fixed' || style.position === 'sticky') return true
    current = current.parentElement
  }
  return false
}

/** Compose element name with Vue component chain. */
function identifyWithVue(element: HTMLElement, vueEnabled: boolean) {
  const { name: elementName, path } = identifyElement(element)
  if (!vueEnabled) return { name: elementName, elementName, path, vueComponents: null }

  const info = getVueComponentChain(element, { mode: 'smart' })
  const vuePath = info.components.length > 0
    ? info.components.map(c => `<${c}>`).join(' ')
    : null
  return {
    name: vuePath ? `${vuePath} ${elementName}` : elementName,
    elementName,
    path,
    vueComponents: vuePath,
  }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

const DRAG_THRESHOLD = 8
const ELEMENT_UPDATE_THROTTLE = 50

const TEXT_TAGS = new Set([
  'P', 'SPAN', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TD', 'TH',
  'LABEL', 'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION', 'LEGEND', 'DT', 'DD',
  'PRE', 'CODE', 'EM', 'STRONG', 'B', 'I', 'U', 'S', 'A', 'TIME',
  'ADDRESS', 'CITE', 'Q', 'ABBR', 'DFN', 'MARK', 'SMALL', 'SUB', 'SUP',
])

const MEANINGFUL_TAGS = new Set([
  'BUTTON', 'A', 'INPUT', 'IMG', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'LI', 'LABEL', 'TD', 'TH', 'SECTION', 'ARTICLE', 'ASIDE', 'NAV',
])

export function useElementSelection(options: {
  isActive: Ref<boolean>
  isDrawMode: Ref<boolean>
  isDesignMode: Ref<boolean>
  pendingAnnotation: Ref<PendingAnnotation | null>
  blockInteractions: Ref<boolean>
  vueEnabled: Ref<boolean>
  setPendingAnnotation: (p: PendingAnnotation | null) => void
  highlightsContainerRef: Ref<HTMLDivElement | null>
  dragRectRef: Ref<HTMLDivElement | null>
  highlightClass?: string
  drawStrokes?: Ref<DrawStroke[]>
}) {
  const {
    isActive,
    isDrawMode,
    isDesignMode,
    pendingAnnotation,
    blockInteractions,
    vueEnabled,
    setPendingAnnotation,
    highlightsContainerRef,
    dragRectRef,
  } = options

  // Reactive state
  const hoverInfo = ref<HoverInfo | null>(null)
  const hoverPosition = ref<{ x: number; y: number } | null>(null)
  const pendingMultiSelectElements = ref<MultiSelectItem[]>([])
  const isDragging = ref(false)

  // Internal refs (avoid reactive overhead for hot paths)
  const mouseDownPosRef = { current: null as { x: number; y: number } | null }
  const dragStartRef = { current: null as { x: number; y: number } | null }
  const justFinishedDragRef = { current: false }
  const lastElementUpdateRef = { current: 0 }
  const modifiersHeldRef = { current: { cmd: false, shift: false } }

  // ---------------------------------------------------------------------------
  // Multi-select: create pending annotation from current selection
  // ---------------------------------------------------------------------------

  function createMultiSelectPendingAnnotation() {
    if (pendingMultiSelectElements.value.length === 0) return

    const items = pendingMultiSelectElements.value
    const freshRects = items.map(item => item.element.getBoundingClientRect())

    if (items.length === 1) {
      const firstItem = items[0]
      const rect = freshRects[0]
      const fixed = isElementFixed(firstItem.element)
      const el = firstItem.element
      setPendingAnnotation({
        x: (rect.left / window.innerWidth) * 100,
        y: fixed ? rect.top : rect.top + window.scrollY,
        clientY: rect.top,
        element: firstItem.name,
        elementPath: firstItem.path,
        boundingBox: { x: rect.left, y: fixed ? rect.top : rect.top + window.scrollY, width: rect.width, height: rect.height },
        isFixed: fixed,
        fullPath: getFullElementPath(el),
        accessibility: getAccessibilityInfo(el),
        computedStyles: getForensicComputedStyles(el),
        computedStylesObj: getDetailedComputedStyles(el),
        nearbyElements: getNearbyElements(el),
        cssClasses: getElementClasses(el),
        nearbyText: getNearbyText(el),
        vueComponents: firstItem.vueComponents,
      })
    } else {
      const bounds = {
        left: Math.min(...freshRects.map(r => r.left)),
        top: Math.min(...freshRects.map(r => r.top)),
        right: Math.max(...freshRects.map(r => r.right)),
        bottom: Math.max(...freshRects.map(r => r.bottom)),
      }
      const names = items.slice(0, 5).map(i => i.name).join(', ')
      const suffix = items.length > 5 ? ` +${items.length - 5} more` : ''
      const lastItem = items[items.length - 1]
      const lastRect = freshRects[freshRects.length - 1]
      const lastCenterX = lastRect.left + lastRect.width / 2
      const lastCenterY = lastRect.top + lastRect.height / 2
      const lastFixed = isElementFixed(lastItem.element)
      const firstEl = items[0].element

      setPendingAnnotation({
        x: (lastCenterX / window.innerWidth) * 100,
        y: lastFixed ? lastCenterY : lastCenterY + window.scrollY,
        clientY: lastCenterY,
        element: `${items.length} elements: ${names}${suffix}`,
        elementPath: 'multi-select',
        boundingBox: {
          x: bounds.left,
          y: bounds.top + window.scrollY,
          width: bounds.right - bounds.left,
          height: bounds.bottom - bounds.top,
        },
        isMultiSelect: true,
        isFixed: lastFixed,
        elementBoundingBoxes: freshRects.map(r => ({ x: r.left, y: r.top + window.scrollY, width: r.width, height: r.height })),
        multiSelectElements: items.map(i => i.element),
        targetElement: lastItem.element,
        fullPath: getFullElementPath(firstEl),
        accessibility: getAccessibilityInfo(firstEl),
        computedStyles: getForensicComputedStyles(firstEl),
        computedStylesObj: getDetailedComputedStyles(firstEl),
        nearbyElements: getNearbyElements(firstEl),
        cssClasses: getElementClasses(firstEl),
        nearbyText: getNearbyText(firstEl),
      })
    }

    pendingMultiSelectElements.value = []
    hoverInfo.value = null
  }

  // ---------------------------------------------------------------------------
  // Mouse move — hover detection
  // ---------------------------------------------------------------------------

  function handleMouseMove(e: MouseEvent) {
    // Hover only when no pending annotation, not draw mode, not design mode
    if (!isActive.value || pendingAnnotation.value || isDrawMode.value || isDesignMode.value) return

    const target = (e.composedPath()[0] || e.target) as HTMLElement
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) {
      hoverInfo.value = null
      return
    }

    const elementUnder = deepElementFromPoint(e.clientX, e.clientY)
    if (!elementUnder || closestCrossingShadow(elementUnder, '[data-feedback-toolbar]')) {
      hoverInfo.value = null
      return
    }

    const { name, elementName, path, vueComponents } = identifyWithVue(elementUnder, vueEnabled.value)
    hoverInfo.value = {
      element: name,
      elementName,
      elementPath: path,
      rect: elementUnder.getBoundingClientRect(),
      vueComponents,
    }
    hoverPosition.value = { x: e.clientX, y: e.clientY }
  }

  // ---------------------------------------------------------------------------
  // Click — create pending annotation
  // ---------------------------------------------------------------------------

  function handleClick(e: MouseEvent) {
    if (!isActive.value || isDrawMode.value || isDesignMode.value) return

    if (justFinishedDragRef.current) {
      justFinishedDragRef.current = false
      return
    }

    const target = (e.composedPath()[0] || e.target) as HTMLElement
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return

    // Cmd+shift+click multi-select toggle
    if (e.metaKey && e.shiftKey && !pendingAnnotation.value) {
      e.preventDefault()
      e.stopPropagation()
      const elementUnder = deepElementFromPoint(e.clientX, e.clientY)
      if (!elementUnder) return
      const rect = elementUnder.getBoundingClientRect()
      const { name, path, vueComponents } = identifyWithVue(elementUnder, vueEnabled.value)
      const existingIndex = pendingMultiSelectElements.value.findIndex(i => i.element === elementUnder)
      if (existingIndex >= 0) {
        pendingMultiSelectElements.value = pendingMultiSelectElements.value.filter((_, i) => i !== existingIndex)
      } else {
        pendingMultiSelectElements.value = [
          ...pendingMultiSelectElements.value,
          { element: elementUnder, rect, name, path, vueComponents: vueComponents ?? undefined },
        ]
      }
      return
    }

    const isInteractive = !!closestCrossingShadow(
      target,
      "button, a, input, select, textarea, [role='button'], [onclick]",
    )

    if (blockInteractions.value && isInteractive) {
      e.preventDefault()
      e.stopPropagation()
    }

    if (pendingAnnotation.value) {
      if (isInteractive && !blockInteractions.value) return
      e.preventDefault()
      return
    }

    e.preventDefault()

    const elementUnder = deepElementFromPoint(e.clientX, e.clientY)
    if (!elementUnder) return

    const { name, path, vueComponents } = identifyWithVue(elementUnder, vueEnabled.value)
    const rect = elementUnder.getBoundingClientRect()
    const fixed = isElementFixed(elementUnder)
    const y = fixed ? e.clientY : e.clientY + window.scrollY

    const selection = window.getSelection()
    const selectedText =
      selection && selection.toString().trim().length > 0
        ? selection.toString().trim().slice(0, 500)
        : undefined

    setPendingAnnotation({
      x: (e.clientX / window.innerWidth) * 100,
      y,
      clientY: e.clientY,
      element: name,
      elementPath: path,
      selectedText,
      boundingBox: {
        x: rect.left,
        y: fixed ? rect.top : rect.top + window.scrollY,
        width: rect.width,
        height: rect.height,
      },
      nearbyText: getNearbyText(elementUnder),
      cssClasses: getElementClasses(elementUnder),
      isFixed: fixed,
      fullPath: getFullElementPath(elementUnder),
      accessibility: getAccessibilityInfo(elementUnder),
      computedStyles: getForensicComputedStyles(elementUnder),
      computedStylesObj: getDetailedComputedStyles(elementUnder),
      nearbyElements: getNearbyElements(elementUnder),
      vueComponents: vueComponents ?? undefined,
      targetElement: elementUnder,
    })
    hoverInfo.value = null
  }

  // ---------------------------------------------------------------------------
  // Drag selection — mousedown / mousemove / mouseup
  // ---------------------------------------------------------------------------

  function handleMouseDown(e: MouseEvent) {
    if (!isActive.value || pendingAnnotation.value || isDrawMode.value || isDesignMode.value) return

    const target = (e.composedPath()[0] || e.target) as HTMLElement
    if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
    if (closestCrossingShadow(target, '[data-annotation-marker]')) return
    if (closestCrossingShadow(target, '[data-annotation-popup]')) return
    if (TEXT_TAGS.has(target.tagName) || target.isContentEditable) return

    e.preventDefault()
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY }
  }

  function handleDragMouseMove(e: MouseEvent) {
    if (!isActive.value || !mouseDownPosRef.current) return

    const dx = e.clientX - mouseDownPosRef.current.x
    const dy = e.clientY - mouseDownPosRef.current.y
    const distanceSq = dx * dx + dy * dy
    const thresholdSq = DRAG_THRESHOLD * DRAG_THRESHOLD

    if (!isDragging.value && distanceSq >= thresholdSq) {
      dragStartRef.current = { ...mouseDownPosRef.current }
      isDragging.value = true
      e.preventDefault()
    }

    if ((isDragging.value || distanceSq >= thresholdSq) && dragStartRef.current) {
      // Direct DOM update for drag rect — avoid reactive overhead
      if (dragRectRef.value) {
        const left = Math.min(dragStartRef.current.x, e.clientX)
        const top = Math.min(dragStartRef.current.y, e.clientY)
        const width = Math.abs(e.clientX - dragStartRef.current.x)
        const height = Math.abs(e.clientY - dragStartRef.current.y)
        dragRectRef.value.style.transform = `translate(${left}px, ${top}px)`
        dragRectRef.value.style.width = `${width}px`
        dragRectRef.value.style.height = `${height}px`
      }

      // Throttle element detection
      const now = Date.now()
      if (now - lastElementUpdateRef.current < ELEMENT_UPDATE_THROTTLE) return
      lastElementUpdateRef.current = now

      updateDragHighlights(dragStartRef.current, e.clientX, e.clientY)
    }
  }

  function updateDragHighlights(start: { x: number; y: number }, mouseX: number, mouseY: number) {
    const left = Math.min(start.x, mouseX)
    const top = Math.min(start.y, mouseY)
    const right = Math.max(start.x, mouseX)
    const bottom = Math.max(start.y, mouseY)
    const midX = (left + right) / 2
    const midY = (top + bottom) / 2

    const candidateElements = new Set<HTMLElement>()
    const points = [
      [left, top], [right, top], [left, bottom], [right, bottom],
      [midX, midY], [midX, top], [midX, bottom], [left, midY], [right, midY],
    ]

    for (const [x, y] of points) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el instanceof HTMLElement) candidateElements.add(el)
      }
    }

    // Also check semantically meaningful nearby elements
    const nearby = document.querySelectorAll(
      'button, a, input, img, p, h1, h2, h3, h4, h5, h6, li, label, td, th, div, span, section, article, aside, nav',
    )
    for (const el of nearby) {
      if (!(el instanceof HTMLElement)) continue
      const rect = el.getBoundingClientRect()
      const centerX = rect.left + rect.width / 2
      const centerY = rect.top + rect.height / 2
      const centerInside = centerX >= left && centerX <= right && centerY >= top && centerY <= bottom
      const overlapX = Math.min(rect.right, right) - Math.max(rect.left, left)
      const overlapY = Math.min(rect.bottom, bottom) - Math.max(rect.top, top)
      const overlapArea = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0
      const elementArea = rect.width * rect.height
      if (centerInside || (elementArea > 0 && overlapArea / elementArea > 0.5)) {
        candidateElements.add(el)
      }
    }

    const allMatching: DOMRect[] = []
    for (const el of candidateElements) {
      if (closestCrossingShadow(el, '[data-feedback-toolbar]')) continue
      if (closestCrossingShadow(el, '[data-annotation-marker]')) continue

      const rect = el.getBoundingClientRect()
      if (rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.5) continue
      if (rect.width < 10 || rect.height < 10) continue
      if (!(rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top)) continue

      let shouldInclude = MEANINGFUL_TAGS.has(el.tagName)
      if (!shouldInclude && (el.tagName === 'DIV' || el.tagName === 'SPAN')) {
        const hasText = el.textContent && el.textContent.trim().length > 0
        const isInteractive =
          el.onclick !== null ||
          el.getAttribute('role') === 'button' ||
          el.getAttribute('role') === 'link'
        if ((hasText || isInteractive) && !el.querySelector('p, h1, h2, h3, h4, h5, h6, button, a')) {
          shouldInclude = true
        }
      }

      if (shouldInclude) {
        let dominated = false
        for (const existing of allMatching) {
          if (existing.left <= rect.left && existing.right >= rect.right && existing.top <= rect.top && existing.bottom >= rect.bottom) {
            dominated = true
            break
          }
        }
        if (!dominated) allMatching.push(rect)
      }
    }

    // Direct DOM update for highlights
    const container = highlightsContainerRef.value
    if (container) {
      while (container.children.length > allMatching.length) {
        container.removeChild(container.lastChild!)
      }
      allMatching.forEach((rect, i) => {
        let div = container.children[i] as HTMLDivElement
        if (!div) {
          div = document.createElement('div')
          // Apply selection highlight styling inline since we can't use CSS modules here
          div.style.cssText =
            'position:fixed;border:2px solid var(--agentation-color-accent,#0088FF);background:rgba(0,136,255,0.08);border-radius:4px;pointer-events:none;box-sizing:border-box;'
          container.appendChild(div)
        }
        div.style.transform = `translate(${rect.left}px, ${rect.top}px)`
        div.style.width = `${rect.width}px`
        div.style.height = `${rect.height}px`
      })
    }
  }

  function handleMouseUp(e: MouseEvent) {
    if (!isActive.value) return

    const wasDragging = isDragging.value
    const dragStart = dragStartRef.current

    if (wasDragging && dragStart) {
      justFinishedDragRef.current = true

      const left = Math.min(dragStart.x, e.clientX)
      const top = Math.min(dragStart.y, e.clientY)
      const right = Math.max(dragStart.x, e.clientX)
      const bottom = Math.max(dragStart.y, e.clientY)

      const selector = 'button, a, input, img, p, h1, h2, h3, h4, h5, h6, li, label, td, th'
      const allMatching: { element: HTMLElement; rect: DOMRect }[] = []

      document.querySelectorAll(selector).forEach(el => {
        if (!(el instanceof HTMLElement)) return
        if (closestCrossingShadow(el, '[data-feedback-toolbar]')) return
        if (closestCrossingShadow(el, '[data-annotation-marker]')) return

        const rect = el.getBoundingClientRect()
        if (rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.5) return
        if (rect.width < 10 || rect.height < 10) return
        if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) {
          allMatching.push({ element: el, rect })
        }
      })

      // Filter out parent elements containing other matched elements
      const finalElements = allMatching.filter(
        ({ element: el }) => !allMatching.some(({ element: other }) => other !== el && el.contains(other)),
      )

      if (finalElements.length > 0) {
        const bounds = finalElements.reduce(
          (acc, { rect }) => ({
            left: Math.min(acc.left, rect.left),
            top: Math.min(acc.top, rect.top),
            right: Math.max(acc.right, rect.right),
            bottom: Math.max(acc.bottom, rect.bottom),
          }),
          { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
        )
        const elementNames = finalElements.slice(0, 5).map(({ element }) => identifyElement(element).name).join(', ')
        const suffix = finalElements.length > 5 ? ` +${finalElements.length - 5} more` : ''
        const firstElement = finalElements[0].element

        setPendingAnnotation({
          x: (e.clientX / window.innerWidth) * 100,
          y: e.clientY + window.scrollY,
          clientY: e.clientY,
          element: `${finalElements.length} elements: ${elementNames}${suffix}`,
          elementPath: 'multi-select',
          boundingBox: {
            x: bounds.left,
            y: bounds.top + window.scrollY,
            width: bounds.right - bounds.left,
            height: bounds.bottom - bounds.top,
          },
          isMultiSelect: true,
          fullPath: getFullElementPath(firstElement),
          accessibility: getAccessibilityInfo(firstElement),
          computedStyles: getForensicComputedStyles(firstElement),
          computedStylesObj: getDetailedComputedStyles(firstElement),
          nearbyElements: getNearbyElements(firstElement),
          cssClasses: getElementClasses(firstElement),
          nearbyText: getNearbyText(firstElement),
        })
      } else {
        const width = Math.abs(right - left)
        const height = Math.abs(bottom - top)
        if (width > 20 && height > 20) {
          setPendingAnnotation({
            x: (e.clientX / window.innerWidth) * 100,
            y: e.clientY + window.scrollY,
            clientY: e.clientY,
            element: 'Area selection',
            elementPath: `region at (${Math.round(left)}, ${Math.round(top)})`,
            boundingBox: { x: left, y: top + window.scrollY, width, height },
            isMultiSelect: true,
          })
        }
      }

      hoverInfo.value = null
    } else if (wasDragging) {
      justFinishedDragRef.current = true
    }

    mouseDownPosRef.current = null
    dragStartRef.current = null
    isDragging.value = false

    // Clear highlights
    if (highlightsContainerRef.value) {
      highlightsContainerRef.value.innerHTML = ''
    }
  }

  // ---------------------------------------------------------------------------
  // Modifier key tracking (cmd+shift+click multi-select)
  // ---------------------------------------------------------------------------

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Meta') modifiersHeldRef.current.cmd = true
    if (e.key === 'Shift') modifiersHeldRef.current.shift = true
  }

  function handleKeyUp(e: KeyboardEvent) {
    const wasHoldingBoth = modifiersHeldRef.current.cmd && modifiersHeldRef.current.shift
    if (e.key === 'Meta') modifiersHeldRef.current.cmd = false
    if (e.key === 'Shift') modifiersHeldRef.current.shift = false
    const nowHoldingBoth = modifiersHeldRef.current.cmd && modifiersHeldRef.current.shift
    if (wasHoldingBoth && !nowHoldingBoth && pendingMultiSelectElements.value.length > 0) {
      createMultiSelectPendingAnnotation()
    }
  }

  function handleWindowBlur() {
    modifiersHeldRef.current = { cmd: false, shift: false }
    pendingMultiSelectElements.value = []
  }

  // ---------------------------------------------------------------------------
  // Lifecycle: add/remove global listeners
  // ---------------------------------------------------------------------------

  // Watch isActive to clear state when toolbar deactivates
  watch(isActive, (active) => {
    if (!active) {
      hoverInfo.value = null
      hoverPosition.value = null
      pendingMultiSelectElements.value = []
      isDragging.value = false
      mouseDownPosRef.current = null
      dragStartRef.current = null
      modifiersHeldRef.current = { cmd: false, shift: false }
    }
  })

  onMounted(() => {
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('click', handleClick, true)
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('mousemove', handleDragMouseMove, { passive: true })
    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleWindowBlur)
  })

  onUnmounted(() => {
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('click', handleClick, true)
    document.removeEventListener('mousedown', handleMouseDown)
    document.removeEventListener('mousemove', handleDragMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
    document.removeEventListener('keydown', handleKeyDown)
    document.removeEventListener('keyup', handleKeyUp)
    window.removeEventListener('blur', handleWindowBlur)
  })

  return {
    hoverInfo,
    hoverPosition,
    pendingMultiSelectElements,
    isDragging,
    createMultiSelectPendingAnnotation,
  }
}
