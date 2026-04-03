// =============================================================================
// Animation Pause Composable
// =============================================================================
//
// Wraps freeze/unfreeze from freeze-animations to expose a reactive isFrozen
// ref and a toggleFreeze() helper. Cleans up on component unmount.
//

import { ref, onUnmounted } from 'vue'
import { freeze, unfreeze } from '../utils/freeze-animations'

export function useAnimationPause() {
  const isFrozen = ref(false)

  function toggleFreeze(): void {
    if (isFrozen.value) {
      unfreeze()
      isFrozen.value = false
    } else {
      freeze()
      isFrozen.value = true
    }
  }

  function setFrozen(frozen: boolean): void {
    if (frozen === isFrozen.value) return
    if (frozen) {
      freeze()
      isFrozen.value = true
    } else {
      unfreeze()
      isFrozen.value = false
    }
  }

  // Always unfreeze on unmount to avoid leaving the page frozen
  onUnmounted(() => {
    if (isFrozen.value) {
      unfreeze()
      isFrozen.value = false
    }
  })

  return {
    isFrozen,
    toggleFreeze,
    setFrozen,
  }
}
