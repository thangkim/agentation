// =============================================================================
// Scroll Tracking Composable
// =============================================================================
//
// Tracks window.scrollY reactively with scroll-end debounce.
// Ported from React source ~lines 1197-1219.
//

import { ref, onMounted, onUnmounted } from 'vue'
import { originalSetTimeout } from '../utils/freeze-animations'

const SCROLL_DEBOUNCE_MS = 150

export function useScrollTracking() {
  const scrollY = ref(0)
  const isScrolling = ref(false)

  let scrollTimer: ReturnType<typeof originalSetTimeout> | null = null

  function handleScroll() {
    scrollY.value = window.scrollY
    isScrolling.value = true

    if (scrollTimer !== null) clearTimeout(scrollTimer)
    scrollTimer = originalSetTimeout(() => {
      isScrolling.value = false
    }, SCROLL_DEBOUNCE_MS)
  }

  onMounted(() => {
    scrollY.value = window.scrollY
    window.addEventListener('scroll', handleScroll, { passive: true })
  })

  onUnmounted(() => {
    window.removeEventListener('scroll', handleScroll)
    if (scrollTimer !== null) clearTimeout(scrollTimer)
  })

  return { scrollY, isScrolling }
}
