// =============================================================================
// useDockPage — push the host page over to make room for a left-docked panel
// =============================================================================
//
// While docked, the page's root element gets a left margin the width of the
// panel, so the page stays visible beside it instead of being covered. The
// root's previous inline values are saved and restored on undock.
//
// Used by the Edit panel (control-panel/panel.vue, 360px) and the Draw mode
// layers panel (260px). Only one of them is open at a time.
//

import { onBeforeUnmount, ref } from 'vue'

const DOCK_PROPS = ['margin-left', 'transition'] as const
const DOCK_TRANSITION = 'margin-left 200ms cubic-bezier(0.4, 0, 0.2, 1)'

export type DockPage = ReturnType<typeof useDockPage>

export function useDockPage(initialWidth: number) {
  const docked = ref(false)
  let width = initialWidth
  let saved: Record<string, string> | null = null

  /** Push the page over. `instant` skips the margin transition. */
  function dock(opts: { instant?: boolean } = {}): void {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (!saved) saved = Object.fromEntries(DOCK_PROPS.map(prop => [prop, root.style.getPropertyValue(prop)]))
    root.style.setProperty('transition', opts.instant ? 'none' : DOCK_TRANSITION)
    root.style.setProperty('margin-left', `${width}px`)
    docked.value = true
  }

  /** Change the docked width. While docked the margin follows at once, so a
   *  drag-resize never lags behind the panel edge. */
  function setWidth(next: number): void {
    width = next
    if (!docked.value || typeof document === 'undefined') return
    const root = document.documentElement
    root.style.setProperty('transition', 'none')
    root.style.setProperty('margin-left', `${width}px`)
  }

  /** Restore the page's own margin and transition. */
  function undock(): void {
    if (!saved || typeof document === 'undefined') return
    const root = document.documentElement
    for (const prop of DOCK_PROPS) {
      if (saved[prop]) root.style.setProperty(prop, saved[prop])
      else root.style.removeProperty(prop)
    }
    saved = null
    docked.value = false
  }

  /**
   * Run `fn` with the page undocked and without a transition, then dock again
   * without a transition. Synchronous, so nothing is painted in between —
   * used to hit-test the page (elementFromPoint) in its undocked layout.
   */
  function withPageUndocked<T>(fn: () => T): T {
    if (!saved) return fn()
    undock()
    try {
      return fn()
    } finally {
      dock({ instant: true })
    }
  }

  onBeforeUnmount(undock)

  return { docked, dock, undock, setWidth, withPageUndocked }
}
