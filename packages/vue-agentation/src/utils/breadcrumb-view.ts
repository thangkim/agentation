// =============================================================================
// Breadcrumb View — single source of truth for the three surfaces that show
// ancestor chips for a DOM element (inspect spec card, annotation pending
// popup, handoff composer popup).
//
// Rules:
//   - `current` is the leaf Vue component that renders the clicked element
//     as its root (HModal when the click lands on the modal panel, HButton
//     when it lands on the button). Resolution drills through transparent
//     wrappers (Teleport, Transition, KeepAlive, Fragment) so the chip
//     reads as the component the designer thinks they clicked, not the
//     anchor comment Vue parked at the template position. Falls back to
//     `identifyElement(el)` (button "Save", paragraph "…", div, span) when
//     `el` isn't a component root — interior template elements stay at the
//     DOM level so we don't misrepresent the selection as an enclosing
//     component.
//   - `ancestors` is the full named Vue component chain walking up from el.
//     Includes fragment-rooted components like HTree / HTreenode so the
//     designer sees the architectural context, not just the leaf DOM.
//
// Shape: { ancestors: ComponentAncestor[], current: string }
// =============================================================================

import { detectComponent } from '../handoff/component-detection'
import { identifyElement } from './element-identification'
import { getComponentAncestorChain, type ComponentAncestor } from './component-boundary'

const MAX_DOM_ANCESTORS = 6

/**
 * DOM ancestor chain for pages without Vue components (static HTML, other
 * frameworks). Walks parentElement up to <body>, keeping only ancestors that
 * carry a meaningful name (class words, role, aria-label, data-element, or a
 * landmark/semantic tag) so bare wrapper divs don't pad the breadcrumb with
 * identical "container" chips. Innermost first, like the Vue chain.
 */
function getDomAncestorChain(el: HTMLElement): ComponentAncestor[] {
  const out: ComponentAncestor[] = []
  let node = el.parentElement
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.closest('[data-agentation-root]')) break
    const { name } = identifyElement(node)
    if (name && name !== 'container' && name !== 'div' && name !== 'span') {
      out.push({ el: node, name })
      if (out.length >= MAX_DOM_ANCESTORS) break
    }
    node = node.parentElement
  }
  return out
}

export type BreadcrumbView = {
  ancestors: ComponentAncestor[]
  current: string
}

export function getBreadcrumbView(
  el: HTMLElement | null,
  opts?: { forcedCurrentName?: string | null },
): BreadcrumbView {
  if (!el) return { ancestors: [], current: '' }

  const vueChain = getComponentAncestorChain(el)
  // Non-Vue targets (or Vue pages where no named component wraps the click)
  // fall back to DOM wrappers so the designer can still step up a layer.
  const chain = vueChain.length > 0 ? vueChain : getDomAncestorChain(el)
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
