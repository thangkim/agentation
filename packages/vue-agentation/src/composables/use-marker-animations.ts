// =============================================================================
// Marker Animations Composable
// =============================================================================
//
// Manages staggered enter/exit timing for annotation markers.
// Uses originalSetTimeout (bypasses freeze patch) so marker animations
// are not blocked when the page is frozen.
//

import { ref, onUnmounted } from 'vue'
import { originalSetTimeout } from '../utils/freeze-animations'

// Duration constants (ms) — must match CSS transition durations
const ENTER_STAGGER_DURATION = 350
const EXIT_DURATION = 250

export function useMarkerAnimations() {
  const markersVisible = ref(false)
  const markersExiting = ref(false)

  // Tracks which marker IDs have completed their enter animation
  const animatedMarkers = ref<Set<string>>(new Set())

  let enterTimer: ReturnType<typeof originalSetTimeout> | null = null
  let exitTimer: ReturnType<typeof originalSetTimeout> | null = null

  function clearTimers(): void {
    if (enterTimer !== null) {
      clearTimeout(enterTimer)
      enterTimer = null
    }
    if (exitTimer !== null) {
      clearTimeout(exitTimer)
      exitTimer = null
    }
  }

  /**
   * Show markers: reset exit state, make visible, and after the stagger
   * duration mark all provided annotation IDs as fully animated.
   */
  function showMarkers(annotationIds: string[]): void {
    clearTimers()
    markersExiting.value = false
    markersVisible.value = true
    animatedMarkers.value = new Set()

    enterTimer = originalSetTimeout(() => {
      // Merge — preserve IDs added by addAnnotation during the 350ms window
      animatedMarkers.value = new Set([...animatedMarkers.value, ...annotationIds])
      enterTimer = null
    }, ENTER_STAGGER_DURATION)
  }

  /**
   * Hide markers: trigger exit animation CSS class, then unmount after
   * EXIT_DURATION so the transition completes before the DOM is removed.
   */
  function hideMarkers(): void {
    if (!markersVisible.value) return
    clearTimers()
    markersExiting.value = true

    exitTimer = originalSetTimeout(() => {
      markersVisible.value = false
      markersExiting.value = false
      exitTimer = null
    }, EXIT_DURATION)
  }

  /**
   * Mark a specific annotation ID as animated (called after individual
   * marker enter animation completes).
   */
  function markAnimated(id: string): void {
    animatedMarkers.value = new Set([...animatedMarkers.value, id])
  }

  onUnmounted(clearTimers)

  return {
    markersVisible,
    markersExiting,
    animatedMarkers,
    showMarkers,
    hideMarkers,
    markAnimated,
  }
}
