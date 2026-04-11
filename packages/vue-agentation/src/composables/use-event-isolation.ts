// =============================================================================
// Event Isolation Composable
// =============================================================================
//
// Prevents HDS floating-ui components (HSelect, HDropdown) from closing when
// agentation overlay is active. Uses capture-phase event interception to stop
// pointer/click events from reaching HDS handlers.
//
// [RED-TEAM] Uses closestCrossingShadow for shadow DOM support.
// [RED-TEAM] Isolates in ALL active modes (annotate, design, draw), not just annotate.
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
  const { isActive, isDesignMode, isDrawMode, isMeasurementMode } = options

  // Only isolate during modes that have active overlays (not just toolbar being open).
  // This prevents breaking third-party widgets when user is simply browsing with toolbar visible.
  const shouldIsolate = computed(() =>
    isActive.value && (isDesignMode.value || isDrawMode.value || isMeasurementMode.value),
  )

  /** Check if an element belongs to agentation UI (should pass events through) */
  function isAgentationElement(el: Element): boolean {
    return !!(
      closestCrossingShadow(el, '[data-feedback-toolbar]') ||
      closestCrossingShadow(el, '[data-agentation-root]') ||
      closestCrossingShadow(el, '[data-agentation-toolbar]') ||
      closestCrossingShadow(el, '[data-annotation-popup]') ||
      closestCrossingShadow(el, '[data-annotation-marker]')
    )
  }

  function handleCapturePointerDown(e: PointerEvent): void {
    if (!shouldIsolate.value) return
    const target = e.target as Element
    if (isAgentationElement(target)) return
    e.stopPropagation()
  }

  function handleCaptureClick(e: MouseEvent): void {
    if (!shouldIsolate.value) return
    const target = e.target as Element
    if (isAgentationElement(target)) return
    e.stopPropagation()
  }

  function handleCaptureMouseDown(e: MouseEvent): void {
    if (!shouldIsolate.value) return
    const target = e.target as Element
    if (isAgentationElement(target)) return
    e.stopPropagation()
  }

  onMounted(() => {
    document.addEventListener('pointerdown', handleCapturePointerDown, true)
    document.addEventListener('click', handleCaptureClick, true)
    document.addEventListener('mousedown', handleCaptureMouseDown, true)
  })

  onUnmounted(() => {
    document.removeEventListener('pointerdown', handleCapturePointerDown, true)
    document.removeEventListener('click', handleCaptureClick, true)
    document.removeEventListener('mousedown', handleCaptureMouseDown, true)
  })
}
