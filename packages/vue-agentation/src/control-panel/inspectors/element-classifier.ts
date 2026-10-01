// =============================================================================
// Element Classifier — Categorize DOM elements by type for context-aware controls
// =============================================================================

import type { ElementCategory } from '../types'

const TEXT_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'label', 'a',
  'li', 'blockquote', 'code', 'pre', 'em', 'strong', 'small', 'b', 'i', 'u',
  'abbr', 'cite', 'q', 'mark', 'sub', 'sup', 'time', 'caption', 'figcaption',
])

const LAYOUT_TAGS = new Set([
  'div', 'section', 'main', 'header', 'footer', 'nav', 'aside', 'article',
  'ul', 'ol', 'dl', 'form', 'fieldset', 'details', 'summary', 'dialog',
])

const MEDIA_TAGS = new Set([
  'img', 'svg', 'video', 'canvas', 'picture', 'figure', 'audio', 'iframe',
])

const INTERACTIVE_TAGS = new Set([
  'button', 'input', 'select', 'textarea',
])

/**
 * Classify an element into a category using tag name + content heuristics.
 * Used to determine which CSS property groups are most relevant.
 */
export function classifyElement(element: HTMLElement): ElementCategory {
  const tag = element.tagName.toLowerCase()

  // Interactive elements (check role override first)
  if (INTERACTIVE_TAGS.has(tag)) return 'interactive'
  if (tag === 'a' && element.getAttribute('role') === 'button') return 'interactive'

  // Media elements
  if (MEDIA_TAGS.has(tag)) return 'media'

  // Explicit text tags
  if (TEXT_TAGS.has(tag)) return 'text'

  // Explicit layout tags
  if (LAYOUT_TAGS.has(tag)) return 'layout'

  // Heuristic: leaf element with only text content → text
  const hasChildElements = element.querySelector(':scope > *') !== null
  if (!hasChildElements && element.textContent?.trim()) return 'text'

  // Heuristic: has child elements → layout
  if (hasChildElements) return 'layout'

  return 'unknown'
}
