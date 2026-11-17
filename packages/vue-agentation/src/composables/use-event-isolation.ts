// =============================================================================
// Event Isolation Composable
// =============================================================================
//
// Prevents HDS floating-ui (HDropdown, HSelect, HPopper) from closing when
// the user interacts with the agentation toolbar.
//
// HDS DismissibleLayer dismiss triggers:
//   1. `pointerdown` on document (capture phase)
//   2. `blur` on HSelect trigger element
//   3. `focusin` on document (bubble phase)
//
// Interception (capture phase, registered at onMounted — before HDS's
// setTimeout(0) handlers):
//
//   pointerdown → always block on toolbar/popup/marker elements
//   blur        → block when focus moves TO any agentation element
//   focusin     → block when focus arrives AT any agentation element
//
// Overlay elements (MeasurementOverlay, DesignMode) have data-feedback-toolbar
// but NOT data-agentation-toolbar — their pointerdown is left alone so guide
// creation, dragging, etc. work normally.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { closestCrossingShadow } from '../utils/element-identification'

export function useEventIsolation(options: {
  isActive: Ref<boolean>
  isDesignMode: Ref<boolean>
  isDrawMode: Ref<boolean>
  isMeasurementMode: Ref<boolean>
}) {
  /** All agentation chrome that should never trigger HDS dismiss. Mirrors the
   *  bail list in use-overlay-interaction's click handler so any element
   *  agentation treats as "its own UI" also skips HDS DismissibleLayer's
   *  capture-phase pointerdown check.
   *
   *  Notably includes the targeting shield (catches every pointerdown while a
   *  targeting mode is active) and [data-agentation-root] (covers teleported
   *  chrome like the inspect spec card, toasts, context menu) — without
   *  those, clicking the inspect card while a popover is open would dismiss
   *  the popover because HDS sees target = shield/card (outside the layer).
   *
   *  [data-feedback-toolbar] is intentionally omitted — measurement/design
   *  overlays use pointerdown for guide creation and dragging. */
  function isToolbarElement(el: Element | null): boolean {
    if (!el) return false
    return !!(
      closestCrossingShadow(el, '[data-agentation-toolbar]') ||
      closestCrossingShadow(el, '[data-annotation-popup]') ||
      closestCrossingShadow(el, '[data-annotation-marker]') ||
      closestCrossingShadow(el, '[data-agentation-shield]') ||
      closestCrossingShadow(el, '[data-agentation-root]') ||
      closestCrossingShadow(el, '[data-control-panel-dropdown]') ||
      closestCrossingShadow(el, '[data-agentation-context-menu]')
    )
  }

  /** Any agentation element — broader check for focus-related isolation */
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

  // Block HDS pointerdown dismiss — only for toolbar/popup/marker clicks.
  // Overlay elements (measurement, design) are NOT blocked.
  /** The Draw stage and layers panel handle their own pointer events (stopping
   *  them here, in the capture phase, would keep them from ever arriving). */
  function isDrawSurface(el: Element | null): boolean {
    if (!el) return false
    return !!(
      closestCrossingShadow(el, '[data-agentation-draw-stage]') ||
      closestCrossingShadow(el, '[data-agentation-draw-arm]') ||
      closestCrossingShadow(el, '[data-agentation-draw-panel]')
    )
  }

  function onPointerDown(e: PointerEvent): void {
    if (isDrawSurface(e.target as Element)) return
    if (isToolbarElement(e.target as Element)) {
      // Exception: interactive controls inside the chrome that own their own
      // pointer-drag gesture (e.g. control-panel sliders). stopImmediatePropagation
      // here runs at document capture — before the event reaches the control — so
      // blocking it would prevent the control's own pointerdown handler from ever
      // firing and the drag could never start. These controls aren't HDS dismiss
      // triggers, so letting their pointerdown through is safe.
      if (closestCrossingShadow(e.target as Element, '[data-ag-pointer-gestures]')) return
      e.stopImmediatePropagation()
    }
  }

  // Block blur when focus moves TO any agentation element (prevents HSelect close)
  function onBlur(e: FocusEvent): void {
    if (isAgentationElement(e.relatedTarget as Element)) {
      e.stopImmediatePropagation()
    }
  }

  // Block focusin when agentation element receives focus (prevents DismissibleLayer dismiss)
  function onFocusIn(e: FocusEvent): void {
    if (isAgentationElement(e.target as Element)) {
      e.stopImmediatePropagation()
    }
  }

  /** The element a key event started on, looking through shadow roots. */
  function originOf(e: Event): Element | null {
    const first = e.composedPath()[0]
    return first instanceof Element ? first : (e.target as Element | null)
  }

  function isTextField(el: Element | null): boolean {
    if (!el) return false
    return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable
  }

  // Characters typed into an agentation field belong to that field. A host page
  // with its own hotkeys (or a modal that swallows keys) would otherwise eat the
  // digits typed into a size or padding value. Only text-producing keys are
  // held back, so Escape, Enter, Tab, arrows and shortcuts still reach whoever
  // listens for them.
  function onTypingKey(e: KeyboardEvent): void {
    if (e.isComposing) return
    const textKey = e.type === 'keypress' || (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) ||
      e.key === 'Backspace' || e.key === 'Delete'
    if (!textKey) return
    const origin = originOf(e)
    if (isTextField(origin) && isAgentationElement(origin)) e.stopPropagation()
  }

  // The window sees an event before the document does, so these run ahead of a
  // focus trap or dismiss layer the page registered on the document at any time.
  // (Registered on the document they lose to whichever listener was added first.)
  const KEY_EVENTS = ['keydown', 'keypress', 'keyup'] as const

  /** A page that mounts its own, older Agentation (the prototype app) runs the
   *  same document capture pointerdown block without the Draw exception, so a
   *  press never reached the stage and nothing could be drawn. Window capture
   *  runs before any document listener: while Draw mode is on, stop calls made
   *  before a pointer event reaches a Draw surface do nothing. Calls at the
   *  target and while bubbling still work. */
  const DRAW_POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const

  function shieldDrawSurface(e: Event): void {
    if (!options.isDrawMode.value) return
    if (!(e.target instanceof Element) || !isDrawSurface(e.target)) return
    for (const name of ['stopPropagation', 'stopImmediatePropagation'] as const) {
      const original = e[name]
      Object.defineProperty(e, name, {
        configurable: true,
        value() {
          if (e.eventPhase !== Event.CAPTURING_PHASE) original.call(e)
        },
      })
    }
  }

  onMounted(() => {
    for (const type of DRAW_POINTER_EVENTS) window.addEventListener(type, shieldDrawSurface, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur, true)
    window.addEventListener('focusin', onFocusIn, true)
    for (const type of KEY_EVENTS) window.addEventListener(type, onTypingKey, true)
  })

  onUnmounted(() => {
    for (const type of DRAW_POINTER_EVENTS) window.removeEventListener(type, shieldDrawSurface, true)
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('blur', onBlur, true)
    window.removeEventListener('focusin', onFocusIn, true)
    for (const type of KEY_EVENTS) window.removeEventListener(type, onTypingKey, true)
  })
}
