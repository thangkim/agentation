// =============================================================================
// Rearrange DOM Transforms Composable
// =============================================================================
//
// Elevates captured page elements (z-index, overflow visible) when design mode
// is active and rearrange sections exist. Restores with smooth animation on exit.
// Lives in the orchestrator (not RearrangeOverlay) so transforms persist across
// sub-mode switches and animate back when layout mode exits.
//
// Ported from React source ~lines 1510-1613.
//

import { watch, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { RearrangeState } from '../utils/design-mode-types'
import { originalSetTimeout } from '../utils/freeze-animations'

type MovedEntry = {
  el: HTMLElement
  origStyles: { transform: string; transformOrigin: string; opacity: string; position: string; zIndex: string; display: string }
  ancestors: { el: HTMLElement; overflow: string }[]
}

export function useRearrangeDomTransforms(options: {
  rearrangeState: Ref<RearrangeState | null>
  isDesignMode: Ref<boolean>
  designOverlayExiting: Ref<boolean>
  isActive: Ref<boolean>
}) {
  const { rearrangeState, isDesignMode, designOverlayExiting, isActive } = options
  const movedEls = new Map<string, MovedEntry>()

  function applyTransforms() {
    const sections = rearrangeState.value?.sections ?? []
    const active = new Set<string>()

    if ((isDesignMode.value || designOverlayExiting.value) && isActive.value) {
      for (const s of sections) {
        active.add(s.id)
        try {
          const el = document.querySelector(s.selector) as HTMLElement | null
          if (!el) continue

          // Elevate on first encounter — prevents clipping during drag/resize
          if (!movedEls.has(s.id)) {
            const origStyles = {
              transform: el.style.transform,
              transformOrigin: el.style.transformOrigin,
              opacity: el.style.opacity,
              position: el.style.position,
              zIndex: el.style.zIndex,
              display: el.style.display,
            }

            // Find clipping ancestors
            const ancestors: { el: HTMLElement; overflow: string }[] = []
            let parent = el.parentElement
            while (parent && parent !== document.body) {
              const cs = getComputedStyle(parent)
              if (cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
                ancestors.push({ el: parent, overflow: parent.style.overflow })
                parent.style.overflow = 'visible'
              }
              parent = parent.parentElement
            }

            // Inline elements don't support transforms — promote to inline-block
            const computed = getComputedStyle(el)
            if (computed.display === 'inline') {
              el.style.display = 'inline-block'
            }

            movedEls.set(s.id, { el, origStyles, ancestors })
            el.style.transformOrigin = 'top left'
            el.style.zIndex = '9999'
          }

          // Ghost mode: don't transform page elements. Outlines show ghosts instead.
        } catch { /* invalid selector */ }
      }
    }

    // Restore elements that are no longer captured or layout mode exited
    for (const [id, entry] of movedEls) {
      if (!active.has(id)) {
        restoreEntry(entry)
        movedEls.delete(id)
      }
    }
  }

  function restoreEntry(entry: MovedEntry) {
    const { el, origStyles, ancestors } = entry
    el.style.transition = 'transform 0.4s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.4s cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.transform = origStyles.transform
    el.style.transformOrigin = origStyles.transformOrigin
    el.style.opacity = origStyles.opacity
    el.style.position = origStyles.position
    el.style.zIndex = origStyles.zIndex
    originalSetTimeout(() => {
      el.style.transition = ''
      el.style.display = origStyles.display
      for (const a of ancestors) {
        a.el.style.overflow = a.overflow
      }
    }, 450)
  }

  // Watch all relevant state — triggers synchronously for useLayoutEffect equivalent
  watch(
    [rearrangeState, isDesignMode, designOverlayExiting, isActive],
    applyTransforms,
    { deep: true, flush: 'sync' },
  )

  // Clean up all moved elements on unmount — animate back to original positions
  onUnmounted(() => {
    for (const [, entry] of movedEls) {
      restoreEntry(entry)
    }
    movedEls.clear()
  })
}
