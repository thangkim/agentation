// =============================================================================
// Event Isolation Composable
// =============================================================================
//
// Prevents HDS floating-ui (HDropdown, HSelect, HPopper) from closing when
// the user interacts with agentation UI.
//
// HDS has two dismiss mechanisms:
//   1. DismissibleLayer: `pointerdown` capture on document → detects outside clicks
//   2. HSelect trigger: `blur` on trigger element → closes menu on focus loss
//   3. DismissibleLayer: `focusin` bubble on document → detects focus leaving layer
//
// Our interception points (all in capture phase on document, registered at
// onMounted so they fire BEFORE HDS's handlers which use setTimeout(0)):
//
//   pointerdown → stopImmediatePropagation for agentation elements (blocks #1)
//   blur        → stopImmediatePropagation when focus moves TO agentation (blocks #2)
//   focusin     → stopImmediatePropagation when focus moves TO agentation (blocks #3)
//
// Note: agentation internal popovers (More menu, history dropdown) use
// mousedown (not pointerdown) for outside-click detection — unaffected.
//

import { computed, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { closestCrossingShadow } from '../utils/element-identification'

export function useEventIsolation(options: {
  isActive: Ref<boolean>
  isDesignMode: Ref<boolean>
  isDrawMode: Ref<boolean>
  isMeasurementMode: Ref<boolean>
}) {
  const { isDesignMode, isDrawMode, isMeasurementMode, isActive } = options

  const isOverlayMode = computed(() =>
    isDesignMode.value || isDrawMode.value || isMeasurementMode.value,
  )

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

  // ── pointerdown (capture) ─────────────────────────────────────────────────
  // Blocks HDS DismissibleLayer's pointerdown capture handler.
  function onPointerDown(e: PointerEvent): void {
    const target = e.target as Element
    if (!target) return

    if (isAgentationElement(target)) {
      e.stopImmediatePropagation()
      return
    }

    if (isActive.value && isOverlayMode.value) {
      e.stopImmediatePropagation()
    }
  }

  // ── blur (capture) ────────────────────────────────────────────────────────
  // Blocks HSelect's blur handler (which calls setMenuOpen(false)).
  // blur doesn't bubble but DOES go through capture phase on document.
  // We block it when focus is moving TO an agentation element.
  function onBlur(e: FocusEvent): void {
    const goingTo = e.relatedTarget as Element | null
    if (isAgentationElement(goingTo)) {
      e.stopImmediatePropagation()
    }
  }

  // ── focusin (capture) ─────────────────────────────────────────────────────
  // Blocks HDS DismissibleLayer's focusin bubble handler (focus dismiss).
  // We block it when an agentation element is receiving focus.
  function onFocusIn(e: FocusEvent): void {
    if (isAgentationElement(e.target as Element)) {
      e.stopImmediatePropagation()
    }
  }

  // ── mousedown / click (capture) ───────────────────────────────────────────
  // During overlay sub-modes, stop page interactions from reaching handlers.
  function onOverlayEvent(e: MouseEvent): void {
    if (!isActive.value || !isOverlayMode.value) return
    const target = e.target as Element
    if (isAgentationElement(target)) return
    e.stopPropagation()
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('blur', onBlur, true)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('mousedown', onOverlayEvent, true)
    document.addEventListener('click', onOverlayEvent, true)
  })

  onUnmounted(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('blur', onBlur, true)
    document.removeEventListener('focusin', onFocusIn, true)
    document.removeEventListener('mousedown', onOverlayEvent, true)
    document.removeEventListener('click', onOverlayEvent, true)
  })
}
