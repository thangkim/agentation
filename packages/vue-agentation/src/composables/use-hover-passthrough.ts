// =============================================================================
// Hover Pass-through Composable
// =============================================================================
//
// The targeting shield swallows every pointer event, so hover-only UI on the
// page (tooltips, hover menus) never opens while inspecting or annotating.
//
// 1. Pass-through: while targeting, the element under the cursor receives
//    synthetic over/enter/move/out/leave events, so JS-driven hover UI opens.
//    CSS-only :hover cannot be simulated this way.
// 2. Hold P to peek: the shield stops catching events while P is held, so the
//    page behaves normally (CSS :hover included). On release the hover state
//    freezes — trusted leave events are blocked — so the tooltip stays open
//    while the cursor moves onto it. Esc or P ends the freeze.
//    A short tap on P keeps its old meaning (pause animations).
//    P is the default for the rebindable "Pause animations" shortcut.
//

import { onMounted, onUnmounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { resolveOverlayTarget } from './use-overlay-interaction'
import { closestCrossingShadow } from '../utils/element-identification'
import { useShortcutBindings } from './use-shortcut-bindings'

const TAP_THRESHOLD_MS = 250

const LEAVE_EVENTS = ['pointerout', 'pointerleave', 'mouseout', 'mouseleave'] as const

export function useHoverPassthrough(options: {
  isActive: Ref<boolean>
  isTargeting: Ref<boolean>
  /** Called on a short tap of P — the pre-existing pause-animations toggle. */
  onTap: () => void
}) {
  const { isActive, isTargeting, onTap } = options

  const isPeeking = ref(false)
  const isHoverFrozen = ref(false)

  let current: Element | null = null
  let lastRealHover: Element | null = null
  let pressedAt = 0

  // The trigger whose leave event is being withheld while the cursor visits
  // its own floating panel (tooltip/popover/dropdown content) — see moveTo.
  let pinnedTrigger: Element | null = null

  // A trigger held open independent of cursor position — set while an
  // annotation is pending/being edited against something inside its floating
  // panel, so writing the comment (which pulls the cursor away to the popup)
  // doesn't let the panel disappear out from under the annotation. Cleared by
  // the release callback `holdCurrentOpen()` returns.
  let hardPinnedTrigger: Element | null = null

  // ---------------------------------------------------------------------------
  // Synthetic event dispatch
  // ---------------------------------------------------------------------------

  function chainOf(el: Element | null): Element[] {
    const chain: Element[] = []
    for (let node = el; node; node = node.parentElement) chain.push(node)
    return chain
  }

  /** HDS teleports tooltip/popover/dropdown/select content to <body> wrapped
   *  in a `hui-<name>-floating` container — matches any of them. */
  function isInFloatingPanel(el: Element | null): boolean {
    return !!el?.closest('[class*="-floating"]')
  }

  /** Fires the leave chain for a trigger whose leave was withheld by moveTo. */
  function releasePinnedTrigger(e: PointLike, relatedTarget: Element | null) {
    if (!pinnedTrigger) return
    const trigger = pinnedTrigger
    pinnedTrigger = null
    if (trigger === hardPinnedTrigger) return // still held open by holdCurrentOpen()
    fire(trigger, 'pointerout', e, true, relatedTarget)
    fire(trigger, 'mouseout', e, true, relatedTarget)
    for (const el of chainOf(trigger)) {
      fire(el, 'pointerleave', e, false, relatedTarget)
      fire(el, 'mouseleave', e, false, relatedTarget)
    }
  }

  /** Coordinates for a synthetic dispatch — a real event, or a plain point
   *  when there's no live cursor event to reuse (see holdCurrentOpen). */
  type PointLike = { clientX: number; clientY: number; screenX: number; screenY: number }

  function pointAt(el: Element): PointLike {
    const rect = el.getBoundingClientRect()
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, screenX: 0, screenY: 0 }
  }

  /**
   * Holds whatever trigger currently owns an open floating panel "hovered"
   * from HDS's perspective, regardless of where the real cursor goes next —
   * call at the moment a pending/editing annotation is anchored onto
   * something inside that panel (the cursor is on the panel right then, so
   * `pinnedTrigger` is accurate). Returns a release callback to call once the
   * annotation resolves (submitted/cancelled/deleted); `null` when nothing
   * needs holding (the click didn't land inside a floating panel).
   */
  function holdCurrentOpen(): (() => void) | null {
    if (!pinnedTrigger) return null
    const trigger = pinnedTrigger
    hardPinnedTrigger = trigger
    return () => {
      if (hardPinnedTrigger !== trigger) return
      hardPinnedTrigger = null
      // Mouse already moved off both the trigger and its panel while held —
      // fire the deferred leave now. Otherwise let the next real moveTo
      // handle it whenever the cursor actually leaves.
      if (current !== trigger && !isInFloatingPanel(current)) {
        const point = pointAt(trigger)
        fire(trigger, 'pointerout', point, true, null)
        fire(trigger, 'mouseout', point, true, null)
        for (const el of chainOf(trigger)) {
          fire(el, 'pointerleave', point, false, null)
          fire(el, 'mouseleave', point, false, null)
        }
      }
    }
  }

  function fire(el: Element, type: string, e: PointLike, bubbles: boolean, relatedTarget: Element | null) {
    const init = {
      bubbles,
      cancelable: true,
      composed: true,
      clientX: e.clientX,
      clientY: e.clientY,
      screenX: e.screenX,
      screenY: e.screenY,
      relatedTarget,
    }
    el.dispatchEvent(
      type.startsWith('pointer')
        ? new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true })
        : new MouseEvent(type, init),
    )
  }

  function moveTo(next: Element | null, e: PointerEvent) {
    const prev = current
    if (next === prev) return

    // Moving onto the floating panel (tooltip/popover/dropdown) spawned by the
    // element we're hovering: HDS closes these on the trigger's mouseleave by
    // default (tooltips don't allow hovering into their own content), but
    // every hover event reaching the page here is one we dispatch ourselves —
    // so withhold that leave instead of sending it, long enough for the real
    // cursor to reach the panel and click into it. Released once the cursor
    // actually moves elsewhere.
    if (isInFloatingPanel(next) && !isInFloatingPanel(prev)) {
      pinnedTrigger = prev
    } else if (!isInFloatingPanel(next)) {
      releasePinnedTrigger(e, next)
    }

    const prevChain = chainOf(prev)
    const nextChain = chainOf(next)

    if (prev && prev !== pinnedTrigger && prev !== hardPinnedTrigger) {
      fire(prev, 'pointerout', e, true, next)
      fire(prev, 'mouseout', e, true, next)
      for (const el of prevChain) {
        if (nextChain.includes(el)) break
        fire(el, 'pointerleave', e, false, next)
        fire(el, 'mouseleave', e, false, next)
      }
    }
    current = next
    if (next) {
      fire(next, 'pointerover', e, true, prev)
      fire(next, 'mouseover', e, true, prev)
      const entered = nextChain.filter((el) => !prevChain.includes(el)).reverse()
      for (const el of entered) {
        fire(el, 'pointerenter', e, false, prev)
        fire(el, 'mouseenter', e, false, prev)
      }
    }
  }

  function onPointerMove(e: PointerEvent) {
    if (!e.isTrusted || e.pointerType === 'touch') return
    if (!isActive.value || !isTargeting.value || isPeeking.value || isHoverFrozen.value) return
    const target = resolveOverlayTarget({ x: e.clientX, y: e.clientY })
    moveTo(target, e)
    if (target) {
      // pointermove bubbles so it reaches the trigger (HDS tooltips listen there,
      // not on the icon inside). mousemove stays on the target: agentation's own
      // window mousemove listeners must not see the synthetic copy.
      fire(target, 'pointermove', e, true, null)
      fire(target, 'mousemove', e, false, null)
    }
  }

  // ---------------------------------------------------------------------------
  // Freeze — block trusted leave events so hover UI stays open
  // ---------------------------------------------------------------------------

  function isAgentationChrome(el: EventTarget | null): boolean {
    if (!(el instanceof Element)) return false
    return !!(
      closestCrossingShadow(el, '[data-agentation-root]') ||
      closestCrossingShadow(el, '[data-agentation-toolbar]') ||
      closestCrossingShadow(el, '[data-agentation-shield]') ||
      closestCrossingShadow(el, '[data-annotation-popup]')
    )
  }

  function blockLeave(e: Event) {
    if (!isHoverFrozen.value || !e.isTrusted || isAgentationChrome(e.target)) return
    e.stopImmediatePropagation()
  }

  function trackRealHover(e: PointerEvent) {
    if (isPeeking.value && e.isTrusted && !isAgentationChrome(e.target)) {
      lastRealHover = e.target as Element
    }
  }

  function unfreeze() {
    isHoverFrozen.value = false
  }

  // ---------------------------------------------------------------------------
  // Keyboard — P tap vs hold, Esc ends the freeze
  // ---------------------------------------------------------------------------

  function isTyping(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
  }

  const bindings = useShortcutBindings()

  function isPauseKey(e: KeyboardEvent) {
    return bindings.matches(e, 'pause')
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.ctrlKey && isHoverFrozen.value) {
      e.stopImmediatePropagation()
      e.preventDefault()
      unfreeze()
      return
    }
    if (!isPauseKey(e) || isTyping(e) || !isActive.value) return
    e.preventDefault()
    if (e.repeat) return
    if (isHoverFrozen.value) {
      unfreeze()
      return
    }
    if (!isTargeting.value) {
      onTap()
      return
    }
    pressedAt = performance.now()
    lastRealHover = current
    isPeeking.value = true
  }

  function onKeyUp(e: KeyboardEvent) {
    if (!bindings.codeOf('pause') || e.code !== bindings.codeOf('pause') || !isPeeking.value) return
    const held = performance.now() - pressedAt
    if (held < TAP_THRESHOLD_MS) {
      isPeeking.value = false
      onTap()
      return
    }
    // Block leave events BEFORE the shield returns under the cursor.
    isHoverFrozen.value = true
    current = lastRealHover
    isPeeking.value = false
  }

  function onBlur() {
    isPeeking.value = false
  }

  watch([isActive, isTargeting], ([active, targeting]) => {
    if (!active || !targeting) {
      isPeeking.value = false
      unfreeze()
      current = null
      pinnedTrigger = null
      hardPinnedTrigger = null
    }
  })

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerover', trackRealHover, true)
    for (const type of LEAVE_EVENTS) window.addEventListener(type, blockLeave, true)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('pointerover', trackRealHover, true)
    for (const type of LEAVE_EVENTS) window.removeEventListener(type, blockLeave, true)
  })

  return { isPeeking, isHoverFrozen, holdCurrentOpen }
}
