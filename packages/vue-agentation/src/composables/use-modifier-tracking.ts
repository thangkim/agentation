// =============================================================================
// Modifier Tracking Composable
// =============================================================================
//
// Tracks cmd+shift key state for multi-select trigger. When both modifiers
// are held and then released while elements are accumulated, fires the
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

  const modifiers = { cmd: false, shift: false }

  function handleKeyDown(e: KeyboardEvent) {
    if (!isActive.value) return
    if (e.key === 'Meta') modifiers.cmd = true
    if (e.key === 'Shift') modifiers.shift = true
  }

  function handleKeyUp(e: KeyboardEvent) {
    if (!isActive.value) return
    const wasHoldingBoth = modifiers.cmd && modifiers.shift

    if (e.key === 'Meta') modifiers.cmd = false
    if (e.key === 'Shift') modifiers.shift = false

    const nowHoldingBoth = modifiers.cmd && modifiers.shift

    // Released modifier while holding elements → trigger popup
    if (wasHoldingBoth && !nowHoldingBoth && pendingMultiSelectCount.value > 0) {
      onModifiersReleased()
    }
  }

  function handleBlur() {
    modifiers.cmd = false
    modifiers.shift = false
    clearPendingMultiSelect()
  }

  onMounted(() => {
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
  })

  onUnmounted(() => {
    document.removeEventListener('keydown', handleKeyDown)
    document.removeEventListener('keyup', handleKeyUp)
    window.removeEventListener('blur', handleBlur)
  })
}
