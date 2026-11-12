// =============================================================================
// Inspect Mode Composable — Figma DevMode-style element inspection
//
// Click-to-select model:
//   - Hover an element → faint preview highlight on it (no popup)
//   - Click an element → element is "selected": locked highlight + spec card
//                        popup anchored next to it
//   - Click another element → selection switches
//   - Click on empty page area → deselect (popup closes)
//   - Click on the spec card itself → pass through (let the card stay
//                                     interactive — copy buttons, scrolling)
//   - Esc with selection → deselect; without selection, let the toolbar's
//                          Esc chain handle deactivation
// =============================================================================

import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import type { HandoffElementContext } from '../handoff/types'
import { resolveOverlayTarget } from './use-overlay-interaction'
import { getElementContext } from '../handoff/element-context'
import { elementsFromPointDeep } from '../utils/frame-pierce'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type InspectState =
  | { phase: 'idle' }
  | {
      phase: 'selected'
      el: HTMLElement
      context: HandoffElementContext
      /** When the lock was reached via a breadcrumb chip click, the chip's
       *  name. Used by the spec card to force the current chip label so it
       *  reflects what the user clicked rather than whatever detectComponent
       *  resolves for the el (which may be a deeper child component). */
      forcedName?: string
    }

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useInspectMode(active: Ref<boolean>) {
  const state = ref<InspectState>({ phase: 'idle' })
  /** Element under the cursor — drives the lightweight hover preview overlay. */
  const hoveredEl = ref<HTMLElement | null>(null)
  /** Alt key held — when true and an element ≠ locked is hovered, the bands
   *  overlay will render a distance line from locked to hovered (phase 7b). */
  const altPressed = ref(false)

  // Tracks the element that initiated the in-flight getElementContext call,
  // so we can discard stale results when the user clicks elsewhere quickly.
  let pendingEl: HTMLElement | null = null

  function isOnChrome(el: HTMLElement | null): boolean {
    return !!el?.closest('[data-agentation-root]')
  }

  // -------------------------------------------------------------------------
  // Pointer move — hover preview only (no popup, no async context fetch)
  // -------------------------------------------------------------------------

  function onPointerMove(e: PointerEvent) {
    if (!active.value) return

    // Cursor over our own chrome (the spec card overlay) → keep current
    // hover untouched; don't drill through to page elements beneath. Skip the
    // click-shield from the lookup — it sits above the page and would always
    // be the topmost hit while a targeting mode is active.
    const els = elementsFromPointDeep(e.clientX, e.clientY)
    const topEl = els.find(el => !el.closest('[data-agentation-shield]')) ?? null
    if (topEl && isOnChrome(topEl)) return

    // Lands on the deepest DOM element under the cursor — matches annotation
    // mode. Designers climb to the owning component via the breadcrumb chips.
    const el = resolveOverlayTarget({ x: e.clientX, y: e.clientY })
    hoveredEl.value = el
  }

  // -------------------------------------------------------------------------
  // Click — capture phase, blocks annotation creation, selects/deselects
  // -------------------------------------------------------------------------

  async function onClick(e: MouseEvent) {
    if (!active.value) return

    // Ignore programmatic/synthetic clicks (e.g. the anchor-download fallback
    // in exportElementCapture calls a.click() to trigger the save dialog —
    // that fires a click with clientX/Y = 0,0 which would otherwise retarget
    // the locked element to whatever sits at the top-left of the viewport).
    if (!e.isTrusted) return

    // Clicks on the spec card overlay pass through untouched so the card
    // stays interactive (text selection, copy buttons, scrolling).
    const path = e.composedPath()
    const topEl = (path[0] as HTMLElement | undefined) ?? (e.target as HTMLElement | null)
    if (topEl && isOnChrome(topEl)) return

    // Inspect mode owns this click. Use stopImmediatePropagation — plain
    // stopPropagation does not block sibling capture-phase listeners on the
    // same document (useOverlayInteraction.handleCaptureClick would otherwise
    // still attempt to create an annotation).
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()

    const el = resolveOverlayTarget({ x: e.clientX, y: e.clientY })
    if (!el) {
      // Truly empty area → deselect
      state.value = { phase: 'idle' }
      pendingEl = null
      return
    }

    await lockEl(el)
  }

  /**
   * Programmatically lock onto a specific element — invoked by the spec-card
   * breadcrumb so chip clicks can re-target without going through the
   * pointer-resolution pipeline. When `forcedName` is provided, the spec
   * card uses it as the current chip label (rather than re-deriving via
   * detectComponent on the el).
   */
  async function lockEl(el: HTMLElement, forcedName?: string) {
    pendingEl = el
    const ctx = await getElementContext(el, { includeTextContent: false })
    if (!active.value || el !== pendingEl) return

    state.value = { phase: 'selected', el, context: ctx, forcedName }
  }

  // -------------------------------------------------------------------------
  // Esc — deselect when selected; otherwise fall through to toolbar chain
  // -------------------------------------------------------------------------

  function onKeydown(e: KeyboardEvent) {
    if (!active.value) return
    if (e.key === 'Alt') {
      // Only relevant once an element is locked — gates a distance overlay
      // between the locked rect and whatever the cursor is currently on.
      if (state.value.phase === 'selected') altPressed.value = true
      return
    }
    if (e.key !== 'Escape' || e.ctrlKey) return
    if (state.value.phase === 'selected') {
      e.stopImmediatePropagation()
      state.value = { phase: 'idle' }
      pendingEl = null
    }
    // When idle, let it bubble — toolbar's Esc chain handles toolbar exit.
  }

  function onKeyup(e: KeyboardEvent) {
    if (e.key === 'Alt') altPressed.value = false
  }

  function onBlur() {
    // Window blur drops modifier key state on most platforms; mirror that
    // so a stuck Alt doesn't outlive the focus loss.
    altPressed.value = false
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  onMounted(() => {
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('click', onClick, { capture: true })
    document.addEventListener('keydown', onKeydown)
    document.addEventListener('keyup', onKeyup)
    window.addEventListener('blur', onBlur)
  })

  onUnmounted(() => {
    document.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('keydown', onKeydown)
    document.removeEventListener('keyup', onKeyup)
    window.removeEventListener('blur', onBlur)
    state.value = { phase: 'idle' }
    hoveredEl.value = null
    altPressed.value = false
    pendingEl = null
  })

  function reset() {
    state.value = { phase: 'idle' }
    hoveredEl.value = null
    altPressed.value = false
    pendingEl = null
  }

  return { state, hoveredEl, altPressed, reset, lockEl }
}
