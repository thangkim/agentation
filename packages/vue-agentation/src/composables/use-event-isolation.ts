// =============================================================================
// Event Isolation Composable
// =============================================================================
//
// Prevents HDS floating-ui (HDropdown, HSelect, HPopper) from closing when
// the user interacts with agentation toolbar in default annotation mode.
//
// Only active when toolbar is visible (isActive) and NOT in an overlay mode
// (design/draw/measurement). Overlay modes have their own overlays that
// capture events — they don't need document-level isolation.
//
// HDS DismissibleLayer dismiss triggers:
//   1. `pointerdown` on document (capture phase)
//   2. `blur` on HSelect trigger element
//   3. `focusin` on document (bubble phase)
//
// We intercept all three in capture phase on document (registered at
// onMounted, before HDS's handlers which use setTimeout(0)):
//   pointerdown → stopImmediatePropagation on agentation elements
//   blur        → stopImmediatePropagation when focus moves TO agentation
//   focusin     → stopImmediatePropagation when focus arrives AT agentation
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

  /** True when isolation should be active: toolbar visible, no overlay mode */
  const shouldIsolate = computed(() => isActive.value && !isOverlayMode.value)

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

  function onPointerDown(e: PointerEvent): void {
    if (!shouldIsolate.value) return
    if (isAgentationElement(e.target as Element)) {
      e.stopImmediatePropagation()
    }
  }

  function onBlur(e: FocusEvent): void {
    if (!shouldIsolate.value) return
    if (isAgentationElement(e.relatedTarget as Element)) {
      e.stopImmediatePropagation()
    }
  }

  function onFocusIn(e: FocusEvent): void {
    if (!shouldIsolate.value) return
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
