// =============================================================================
// Inspect Mode Composable — Figma DevMode-style element inspection
//
// State machine: idle → hovering → pinned
// hover: shows floating spec card; click: locks on element; Esc = unpin
// =============================================================================

import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import type { HandoffElementContext } from '../handoff/types'
import { resolveOverlayTarget } from './use-overlay-interaction'
import { getElementContext } from '../handoff/element-context'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type InspectState =
  | { phase: 'idle' }
  | { phase: 'hovering'; el: HTMLElement; context: HandoffElementContext }
  | { phase: 'pinned'; el: HTMLElement; context: HandoffElementContext; locked: boolean }

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/**
 * Manages Figma DevMode-style element inspection.
 * When active: hover shows floating spec card, click pins it, Esc unpins.
 */
export function useInspectMode(active: Ref<boolean>) {
  const state = ref<InspectState>({ phase: 'idle' })

  /** Guard against self-targeting the Agentation toolbar chrome. */
  function isAgentationChrome(el: HTMLElement): boolean {
    return !!el.closest('[data-agentation-root]')
  }

  async function onPointerMove(e: PointerEvent) {
    if (!active.value) return
    // When pinned+locked, don't follow hover
    if (state.value.phase === 'pinned' && state.value.locked) return

    const el = resolveOverlayTarget({ x: e.clientX, y: e.clientY })
    if (!el || isAgentationChrome(el)) return

    // Skip re-fetch if same element already shown
    if (state.value.phase !== 'idle' && state.value.el === el) return

    const ctx = await getElementContext(el, { includeTextContent: false })

    // Check again after async — state or active may have changed
    if (!active.value) return

    state.value = { phase: 'hovering', el, context: ctx }
  }

  function onClick(e: MouseEvent) {
    if (!active.value) return
    if (state.value.phase === 'idle') return

    e.preventDefault()
    e.stopPropagation()

    state.value = {
      phase: 'pinned',
      el: state.value.el,
      context: state.value.context,
      // Shift+click = locked (ignores subsequent hover updates)
      locked: e.shiftKey,
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (!active.value) return
    if (e.key === 'Escape') {
      state.value = { phase: 'idle' }
    }
  }

  // Capture-phase click so we intercept before page handlers
  onMounted(() => {
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('click', onClick, { capture: true })
    document.addEventListener('keydown', onKeydown)
  })

  onUnmounted(() => {
    document.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('keydown', onKeydown)
    state.value = { phase: 'idle' }
  })

  function reset() {
    state.value = { phase: 'idle' }
  }

  return { state, reset }
}
