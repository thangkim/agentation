// =============================================================================
// Modifier Tracking Composable
// =============================================================================
//
// Tracks shift key state for multi-select trigger. Shift+click accumulates
// elements; when shift is released while elements are accumulated, fires the
// callback to create a multi-select pending annotation.
//
// Ported from React source ~lines 2080-2123.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'

export function useModifierTracking(options: {
  isActive: Ref<boolean>
  pendingMultiSelectCount: Ref<number>
  onModifiersReleased: () => void
  clearPendingMultiSelect: () => void
}) {
  const { isActive, pendingMultiSelectCount, onModifiersReleased, clearPendingMultiSelect } = options

  function handleKeyUp(e: KeyboardEvent) {
    if (!isActive.value) return
    // Shift released while holding elements → trigger popup
    if (e.key === 'Shift' && pendingMultiSelectCount.value > 0) {
      onModifiersReleased()
    }
  }

  function handleBlur() {
    clearPendingMultiSelect()
  }

  onMounted(() => {
    document.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
  })

  onUnmounted(() => {
    document.removeEventListener('keyup', handleKeyUp)
    window.removeEventListener('blur', handleBlur)
  })
}
