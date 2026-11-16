// =============================================================================
// Find Editable Text Node — Deep text node discovery for any element
// Decouples text editing from element classification so design system
// components (buttons, badges, chips, etc.) can have their text edited.
// =============================================================================

import { getStyleOf } from '../../utils/frame-pierce'

/**
 * Tags whose text content should never be offered for editing.
 * These are either invisible (script/style) or have dedicated controls (input).
 */
const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template',
  'input', 'textarea', 'select', 'svg', 'canvas',
  'img', 'video', 'audio', 'iframe',
])

/**
 * Walk the element's subtree and return the best text node to edit.
 *
 * Strategy:
 * 1. Direct text node on the element itself (leaf case — fast path)
 * 2. Single meaningful text node anywhere in the subtree → return it
 * 3. Multiple text nodes → pick the longest as the "primary" text
 *
 * Returns null if no editable text is found.
 */
export function findEditableTextNode(element: HTMLElement): Text | null {
  if (!element || SKIP_TAGS.has(element.tagName.toLowerCase())) return null

  // Fast path: leaf element with a direct text node
  const firstChild = element.firstChild
  if (
    !element.querySelector(':scope > *')
    && firstChild?.nodeType === Node.TEXT_NODE
    && firstChild.nodeValue?.trim()
  ) {
    return firstChild as Text
  }

  // Walk all descendant text nodes, skipping hidden/script content
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode(node: Node) {
      const text = node.nodeValue?.trim()
      if (!text) return NodeFilter.FILTER_REJECT

      // Skip text inside excluded tags
      const parent = node.parentElement
      if (parent && SKIP_TAGS.has(parent.tagName.toLowerCase())) {
        return NodeFilter.FILTER_REJECT
      }

      // Skip hidden elements
      if (parent && !parent.offsetParent && parent !== document.body) {
        // Check for common visibility patterns — aria-hidden, display:none ancestors
        if (parent.getAttribute('aria-hidden') === 'true') return NodeFilter.FILTER_REJECT
        const style = getStyleOf(parent)
        if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT
      }

      return NodeFilter.FILTER_ACCEPT
    },
  })

  const candidates: Text[] = []
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    candidates.push(node)
  }

  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]

  // Multiple text nodes: return the longest as the "primary" content
  return candidates.reduce((best, current) =>
    (current.nodeValue?.trim().length ?? 0) > (best.nodeValue?.trim().length ?? 0)
      ? current
      : best,
  )
}
