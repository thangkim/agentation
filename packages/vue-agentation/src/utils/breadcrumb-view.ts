// =============================================================================
// Breadcrumb View — single source of truth for the three surfaces that show
// ancestor chips for a DOM element (inspect spec card, annotation pending
// popup, handoff composer popup).
//
// Rules:
//   - `current` is ALWAYS what the user clicked, identified at the DOM level
//     (button "Save", paragraph: "…", div, span "text", etc.). It never
//     swaps in a parent component's name — that would misrepresent what
//     was actually selected.
//   - `ancestors` is the full named Vue component chain walking up from el.
//     Includes fragment-rooted components like HTree / HTreenode so the
//     designer sees the architectural context, not just the leaf DOM.
//
// Shape: { ancestors: ComponentAncestor[], current: string }
// =============================================================================

import { detectComponent } from '../handoff/component-detection'
import { identifyElement } from './element-identification'
import { getComponentAncestorChain, type ComponentAncestor } from './component-boundary'

export type BreadcrumbView = {
  ancestors: ComponentAncestor[]
  current: string
}

export function getBreadcrumbView(
  el: HTMLElement | null,
  opts?: { forcedCurrentName?: string | null },
): BreadcrumbView {
  if (!el) return { ancestors: [], current: '' }

  const chain = getComponentAncestorChain(el)
  const forced = opts?.forcedCurrentName ?? null

  if (forced) {
    // User clicked a specific chip. Honor that name as `current` regardless
    // of what detectComponent would say for the resolved el — the el may
    // be shared with an inner child component, but the chip click was
    // intentional. Anchor ancestors at the forced name's position in the
    // chain so outer chips reflect "above that component".
    const idx = chain.findIndex((a) => a.name === forced)
    if (idx >= 0) {
      return { ancestors: chain.slice(idx + 1), current: forced }
    }
    // Forced name not in current chain — the page must have changed.
    // Fall through to default derivation.
  }

  // Default: derive current from the detected Vue component for `el`.
  const detected = detectComponent(el)
  const current = detected?.name ?? identifyElement(el).name

  // Drop leading chain entry when its el IS the click target (would
  // duplicate ★). Do NOT dedup by name — recursive components (TreeNode
  // rendering nested TreeNode) legitimately repeat.
  const ancestors = chain.length > 0 && chain[0].el === el
    ? chain.slice(1)
    : chain

  return { ancestors, current }
}
