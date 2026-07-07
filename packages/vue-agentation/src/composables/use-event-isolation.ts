// =============================================================================
// Event Isolation Composable
// =============================================================================
//
// Prevents HDS floating-ui (HDropdown, HSelect, HPopper) from closing when
// the user interacts with the agentation toolbar.
//
// HDS DismissibleLayer dismiss triggers:
//   1. `pointerdown` on document (capture phase)
//   2. `blur` on HSelect trigger element
//   3. `focusin` on document (bubble phase)
//
// Interception (capture phase, registered at onMounted — before HDS's
// setTimeout(0) handlers):
//
//   pointerdown → always block on toolbar/popup/marker elements
//   blur        → block when focus moves TO any agentation element
//   focusin     → block when focus arrives AT any agentation element
//
// Overlay elements (MeasurementOverlay, DesignMode) have data-feedback-toolbar
// but NOT data-agentation-toolbar — their pointerdown is left alone so guide
// creation, dragging, etc. work normally.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { closestCrossingShadow } from '../utils/element-identification'

export function useEventIsolation(_options: {
  isActive: Ref<boolean>
  isDesignMode: Ref<boolean>
  isDrawMode: Ref<boolean>
  isMeasurementMode: Ref<boolean>
}) {
  /** Toolbar + popups + markers — UI chrome that should never trigger HDS dismiss */
  function isToolbarElement(el: Element | null): boolean {
    if (!el) return false
    return !!(
      closestCrossingShadow(el, '[data-agentation-toolbar]') ||
      closestCrossingShadow(el, '[data-annotation-popup]') ||
      closestCrossingShadow(el, '[data-annotation-marker]')
    )
  }

  /** Any agentation element — broader check for focus-related isolation */
  function isAgentationElement(el: Element | null): boolean {
    if (!el) return false
    return !!(
      closestCrossingShadow(el, '[data-feedback-toolbar]') ||
      closestCrossingShadow(el, '[data-agentation-root]') ||
      closestCrossingShadow(el, '[data-agentation-toolbar]') ||
      closestCrossingShadow(el, '[data-annotation-popup]') ||
      closestCrossingShadow(el, '[data-annotation-marker]')
    )
  }

  // Block HDS pointerdown dismiss — only for toolbar/popup/marker clicks.
  // Overlay elements (measurement, design) are NOT blocked.
  function onPointerDown(e: PointerEvent): void {
    if (isToolbarElement(e.target as Element)) {
      // Exception: interactive controls inside the chrome that own their own
      // pointer-drag gesture (e.g. control-panel sliders). stopImmediatePropagation
      // here runs at document capture — before the event reaches the control — so
      // blocking it would prevent the control's own pointerdown handler from ever
      // firing and the drag could never start. These controls aren't HDS dismiss
      // triggers, so letting their pointerdown through is safe.
      if (closestCrossingShadow(e.target as Element, '[data-ag-pointer-gestures]')) return
      e.stopImmediatePropagation()
    }
  }

  // Block blur when focus moves TO any agentation element (prevents HSelect close)
  function onBlur(e: FocusEvent): void {
    if (isAgentationElement(e.relatedTarget as Element)) {
      e.stopImmediatePropagation()
    }
  }

  // Block focusin when agentation element receives focus (prevents DismissibleLayer dismiss)
  function onFocusIn(e: FocusEvent): void {
    if (isAgentationElement(e.target as Element)) {
      e.stopImmediatePropagation()
    }
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('blur', onBlur, true)
    document.addEventListener('focusin', onFocusIn, true)
  })

  onUnmounted(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('blur', onBlur, true)
    document.removeEventListener('focusin', onFocusIn, true)
  })
}
