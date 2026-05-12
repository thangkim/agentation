// =============================================================================
// Component boundary resolution
//
// Walks the Vue `__vueParentComponent` chain to find the nearest *named*
// ancestor component. Used by:
//   - Handoff click resolution — designers click an inner DOM node but want
//     the composer anchored to the owning HDS component (HTreenode, HCard…).
//   - Spec-card breadcrumb — render the ancestor chips and re-target the
//     inspect lock when a chip is clicked.
//
// Falls back to the element itself when no Vue component is detected, so
// non-Vue pages keep working.
// =============================================================================

import { walkComponentAncestors, type VueDetectionConfig } from './vue-detection'

export type ComponentAncestor = {
  el: HTMLElement
  name: string
}

/**
 * Return the DOM root of the nearest *named* Vue component ancestor for `el`.
 * Falls back to `el` itself when no Vue chain is detectable — so non-Vue
 * pages get an unchanged behavior.
 */
export function getComponentBoundary(
  el: HTMLElement | null,
  config?: VueDetectionConfig,
): HTMLElement | null {
  if (!el) return null
  const chain = walkComponentAncestors(el, config)
  return chain[0]?.el ?? el
}

/**
 * Return the full ancestor chain `[{ el, name }]` starting at the innermost
 * named component for `el` and walking outward. Empty array when no Vue
 * components are detected.
 */
export function getComponentAncestorChain(
  el: HTMLElement | null,
  config?: VueDetectionConfig,
): ComponentAncestor[] {
  if (!el) return []
  return walkComponentAncestors(el, config)
}
