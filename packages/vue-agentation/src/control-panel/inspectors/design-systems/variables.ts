// =============================================================================
// Variables — the CSS custom properties a document's own CSS uses as tokens
// =============================================================================
//
// A page styled with plain CSS over custom properties (`color: var(--text)`,
// `font-family: var(--mono)`) has no utility classes to swap in: its design
// system is the variables. The role of each one comes from how the CSS uses it,
// not from its name, so any naming scheme works: a variable used by `color` is
// a text colour, by a border or outline a border colour, by a background a
// fill, by `box-shadow` a shadow, by a radius property a radius, and by
// `font-family`, `font-size`, `font-weight`, `line-height` or `letter-spacing`
// (or the `font` shorthand) a typography token.
//
// Only variables defined on the document's root are offered: one defined on a
// component has no single value. Each is resolved through a hidden probe, so
// the panel can tell which token an element already uses.
//
// The frame agent (`agentation-extension/public/frame-agent.js`) does the same
// inside a sandboxed iframe the toolbar cannot read. Keep the two in step.
//

import { readRules, sheetsOf } from './discover'
import type { VariableRole, VariableToken, VariableTokens } from './types'

type Role = VariableRole

const RADIUS_PROPS = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius']

// What a value must look like to play a role. `CSS.supports` decides where the
// browser has it; the shape also rules out a family name used as a size in the
// `font` shorthand where it does not (jsdom).
const LENGTH = /^(?:[-+]?[\d.]|(?:calc|clamp|min|max|var)\()/
const ROLE_PROPS: Record<Role, { props: string[], supports: string, shape?: RegExp }> = {
  textColors: { props: ['color'], supports: 'color' },
  borderColors: { props: ['border-color'], supports: 'color' },
  fills: { props: ['background-color'], supports: 'background-color' },
  shadows: { props: ['box-shadow'], supports: 'box-shadow' },
  radii: { props: RADIUS_PROPS, supports: 'border-radius' },
  fontFamilies: { props: ['font-family'], supports: 'font-family', shape: /^[^\d.+-]/ },
  fontSizes: { props: ['font-size'], supports: 'font-size', shape: LENGTH },
  fontWeights: { props: ['font-weight'], supports: 'font-weight', shape: /^(?:\d{1,4}|normal|bold|bolder|lighter|(?:calc|var)\(.*)$/ },
  lineHeights: { props: ['line-height'], supports: 'line-height', shape: /^(?:normal|[-+]?[\d.]|(?:calc|clamp|min|max|var)\()/ },
  letterSpacings: { props: ['letter-spacing'], supports: 'letter-spacing', shape: /^(?:normal|[-+]?[\d.]|(?:calc|clamp|min|max|var)\()/ },
}

// Declarations that put a variable to use, and the roles they give it. A
// variable in the `font` shorthand may be its size or its family; the value
// decides which.
const BORDER: Role[] = ['borderColors']
const USAGE_ROLES: Record<string, Role[]> = {
  'color': ['textColors'],
  'border-color': BORDER,
  'border-top-color': BORDER,
  'border-right-color': BORDER,
  'border-bottom-color': BORDER,
  'border-left-color': BORDER,
  'border': BORDER,
  'border-top': BORDER,
  'border-right': BORDER,
  'border-bottom': BORDER,
  'border-left': BORDER,
  'outline-color': BORDER,
  'background-color': ['fills'],
  'background': ['fills'],
  'box-shadow': ['shadows'],
  ...Object.fromEntries(RADIUS_PROPS.map(prop => [prop, ['radii'] as Role[]])),
  'font-family': ['fontFamilies'],
  'font-size': ['fontSizes'],
  'font-weight': ['fontWeights'],
  'line-height': ['lineHeights'],
  'letter-spacing': ['letterSpacings'],
  'font': ['fontFamilies', 'fontSizes'],
}
const USAGE_PROPS = Object.keys(USAGE_ROLES)
const VAR_REF = /var\(\s*(--[a-zA-Z0-9_-]{1,60})\s*[,)]/g
const MAX_PER_ROLE = 120
const MAX_RULES = 20000

function collectUsage(rules: CSSRuleList, usage: Map<string, Set<Role>>, state: { rules: number }, depth: number) {
  if (depth > 8) return
  for (const rule of Array.from(rules)) {
    if (++state.rules > MAX_RULES) return
    const style = (rule as CSSStyleRule).style
    if (style && typeof (rule as CSSStyleRule).selectorText === 'string') {
      for (const prop of USAGE_PROPS) {
        const value = style.getPropertyValue(prop)
        if (!value || !value.includes('var(')) continue
        for (const match of value.matchAll(VAR_REF)) {
          let roles = usage.get(match[1])
          if (!roles) usage.set(match[1], (roles = new Set()))
          for (const role of USAGE_ROLES[prop]) roles.add(role)
        }
      }
    }
    // @media, @supports and @layer blocks
    const nested = (rule as CSSGroupingRule).cssRules
    if (nested && !style) collectUsage(nested, usage, state, depth + 1)
  }
}

function fits(role: Role, value: string, win: Window): boolean {
  const spec = ROLE_PROPS[role]
  if (spec.shape && !spec.shape.test(value)) return false
  const css = (win as Window & typeof globalThis).CSS
  return typeof css?.supports === 'function' ? css.supports(spec.supports, value) : true
}

/** The CSS variables `doc`'s own stylesheets use as colours, fills, shadows, radii and type. */
export function scanVariables(doc: Document): VariableTokens {
  const out: VariableTokens = {}
  const root = doc.documentElement
  const win = doc.defaultView
  if (!root || !win) return out

  const usage = new Map<string, Set<Role>>()
  const state = { rules: 0 }
  for (const sheet of sheetsOf(doc)) {
    const rules = readRules(sheet)
    if (rules) collectUsage(rules, usage, state, 0)
  }
  if (!usage.size) return out

  const rootStyle = win.getComputedStyle(root)
  const probe = doc.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  // Marked as the toolbar's own node, so nothing that watches the page reports it as a change.
  probe.setAttribute('data-agentation-root', '')
  probe.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;border-style:solid;'
  ;(doc.body ?? root).appendChild(probe)
  const probeStyle = win.getComputedStyle(probe)
  try {
    for (const [name, roles] of usage) {
      const raw = rootStyle.getPropertyValue(name).trim()
      if (!raw) continue
      for (const role of roles) {
        const list: VariableToken[] = (out[role] ??= [])
        if (list.length >= MAX_PER_ROLE || !fits(role, raw, win)) continue
        const values: Record<string, string> = {}
        for (const prop of ROLE_PROPS[role].props) {
          probe.style.setProperty(prop, `var(${name})`)
          values[prop] = probeStyle.getPropertyValue(prop)
          probe.style.removeProperty(prop)
        }
        list.push({ name, values })
      }
    }
  } finally {
    probe.remove()
  }
  for (const role of Object.keys(out) as Role[]) {
    if (!out[role]!.length) delete out[role]
  }
  return out
}
