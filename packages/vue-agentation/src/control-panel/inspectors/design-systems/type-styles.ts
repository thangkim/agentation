// =============================================================================
// Type styles — the text styles a document's own CSS defines, without classes
// =============================================================================
//
// A page of plain CSS has no `.text-title` to offer as a text style, but its
// rules still set a type scale: `h1 { font-size: 20px; line-height: 28px;
// font-weight: 600 }`, `.kicker { font: 400 12px/16px var(--mono) }`. Each rule
// that sets a complete type role (a font size together with a line height, or
// the `font` shorthand) is a text style, named after its selector. Rules that
// render the same values are one style.
//
// Values are read through a hidden probe, so relative sizes and variables come
// out as the page renders them. A rule's font family and letter spacing are
// part of the style only when the rule sets them.
//

import { readRules, sheetsOf } from './discover'
import type { TypeStyle } from './types'

const MAX_STYLES = 40
const MAX_RULES = 20000
const MAX_NAME = 28
// Keywords that take their value from the surroundings: no fixed style.
const CONTEXTUAL = /^(?:inherit|initial|unset|revert|revert-layer)$/

interface Candidate { selector: string, style: CSSStyleDeclaration }

function collect(rules: CSSRuleList, out: Candidate[], state: { rules: number }, depth: number) {
  if (depth > 8) return
  for (const rule of Array.from(rules)) {
    if (++state.rules > MAX_RULES) return
    const style = (rule as CSSStyleRule).style
    const selector = (rule as CSSStyleRule).selectorText
    if (style && typeof selector === 'string') {
      const font = style.getPropertyValue('font')
      const size = style.getPropertyValue('font-size')
      const lineHeight = style.getPropertyValue('line-height')
      const complete = font ? !CONTEXTUAL.test(font.trim()) : size && lineHeight && !CONTEXTUAL.test(size.trim())
      if (complete) out.push({ selector, style })
    }
    // @media, @supports and @layer blocks
    const nested = (rule as CSSGroupingRule).cssRules
    if (nested && !style) collect(nested, out, state, depth + 1)
  }
}

function weightOf(value: string): number {
  return value === 'bold' ? 700 : parseFloat(value) || 400
}

/** A short name for the style: the rule's first selector. */
function nameOf(selector: string): string {
  const first = selector.split(',')[0].trim().replace(/\s+/g, ' ')
  return first.length > MAX_NAME ? `${first.slice(0, MAX_NAME - 1)}…` : first
}

/** The text styles the rules of `doc`'s own CSS set, largest first. */
export function scanTypeStyles(doc: Document): TypeStyle[] {
  const root = doc.documentElement
  const win = doc.defaultView
  if (!root || !win) return []

  const candidates: Candidate[] = []
  const state = { rules: 0 }
  for (const sheet of sheetsOf(doc)) {
    const rules = readRules(sheet)
    if (rules) collect(rules, candidates, state, 0)
  }
  if (!candidates.length) return []

  const probe = doc.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  // Marked as the toolbar's own node, so nothing that watches the page reports it as a change.
  probe.setAttribute('data-agentation-root', '')
  ;(doc.body ?? root).appendChild(probe)
  const seen = new Map<string, TypeStyle>()
  try {
    for (const { selector, style } of candidates) {
      probe.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;'
      const font = style.getPropertyValue('font')
      if (font) probe.style.setProperty('font', font)
      for (const prop of ['font-size', 'line-height', 'font-weight', 'font-family', 'letter-spacing']) {
        const value = style.getPropertyValue(prop)
        if (value && !CONTEXTUAL.test(value.trim())) probe.style.setProperty(prop, value)
      }
      const computed = win.getComputedStyle(probe)
      const size = computed.getPropertyValue('font-size')
      if (!size || parseFloat(size) <= 0) continue
      const values: Record<string, string> = {
        'font-size': size,
        'line-height': computed.getPropertyValue('line-height'),
        'font-weight': computed.getPropertyValue('font-weight'),
      }
      // A family the rule names stays a variable reference when it is one, so picking the style keeps the token.
      const family = style.getPropertyValue('font-family').trim()
      if (font || family) values['font-family'] = /^var\(--[\w-]+\)$/.test(family) ? family : computed.getPropertyValue('font-family')
      if (style.getPropertyValue('letter-spacing')) values['letter-spacing'] = computed.getPropertyValue('letter-spacing')
      const key = JSON.stringify(values)
      if (!seen.has(key)) seen.set(key, { name: nameOf(selector), values })
    }
  } finally {
    probe.remove()
  }

  const styles = [...seen.values()]
    .sort((a, b) => parseFloat(b.values['font-size']) - parseFloat(a.values['font-size'])
      || weightOf(b.values['font-weight']) - weightOf(a.values['font-weight']))
    .slice(0, MAX_STYLES)
  // Two rules with the same first selector but different values (a media query) need telling apart.
  const used = new Map<string, number>()
  for (const style of styles) {
    const count = (used.get(style.name) ?? 0) + 1
    used.set(style.name, count)
    if (count > 1) style.name = `${style.name} (${count})`
  }
  return styles
}
