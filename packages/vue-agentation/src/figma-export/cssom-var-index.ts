// cssom-var-index.ts
//
// Recover the AUTHORED `var(--color-*)` reference for color-bearing CSS
// declarations. `getComputedStyle()` resolves variables before returning, so a
// class like `.my-text { color: var(--color-gray-600) }` looks identical at
// computed-style level to `color: rgb(75, 85, 99)` — the variable identity is
// gone. This module walks `document.styleSheets` once, builds an index of
// rules whose declaration contains `var(--color-...)`, and lets the walker
// resolve the authored value per element.
//
// Scope:
//   - Same-origin stylesheets only. Cross-origin CSSRule access throws
//     SecurityError and is silently skipped (same fidelity floor as
//     getComputedStyle today).
//   - Pseudo-classes representing element state (:hover, :focus, …) are
//     filtered out — they don't apply to an idle element.
//   - Pseudo-elements (::before / ::placeholder / …) are filtered out — the
//     walker handles ::before/::after through a separate pseudo path; pseudos
//     beyond that aren't captured at all.
//   - `@media` and `@supports` are honored by evaluating the condition at
//     index-build time. Conditions that don't match now drop their rules.
//
// Performance: the build is once per capture (cached on window between
// captures, keyed on stylesheet count — invalidated by HMR which adds/removes
// <style> tags). Per-element lookup scans only the filtered entries — typically
// dozens, not the full thousand-plus Tailwind ruleset.

export type AuthoredVarProperty =
  | 'color'
  | 'background-color'
  | 'border-color'
  | 'box-shadow-color'

export type VarIndex = {
  entries: VarIndexEntry[]
}

type VarIndexEntry = {
  selectorText: string
  property: AuthoredVarProperty
  /** Variable name without the leading `--`, e.g. `color-blue-50`. */
  varName: string
  /** Packed spec: `ids * 10000 + (classes + attrs + pseudoClasses) * 100`. */
  specificity: number
  sourceOrder: number
}

// State pseudo-classes — rules under these apply only when the state is active.
// The walker captures elements in their idle state, so these rules can't have
// produced the computed result we're trying to label.
const STATE_PSEUDO_RE =
  /:(hover|focus|focus-visible|focus-within|active|visited|target|checked|disabled|enabled|placeholder-shown|invalid|valid|required|optional|read-only|read-write|user-invalid|in-range|out-of-range|default|indeterminate)(?:\b|$)/

// Pseudo-element selectors — handled by a different pipeline (walkPseudoElement
// reads computed styles of ::before / ::after directly). Skip them here.
const PSEUDO_ELEMENT_RE = /::[a-z-]+/

// Capture every var() reference whose first argument starts with --color-.
// Examples matched: var(--color-blue-50), var( --color-gray-600 , #fff ).
const VAR_COLOR_RE = /var\(\s*(--color-[a-z0-9-]+)/gi

const STYLESHEET_SIG_KEY = '__agentation_var_index_v1__'

type WindowCache = { signature: number; index: VarIndex }

function getCache(): WindowCache | undefined {
  return (window as unknown as { [k: string]: WindowCache | undefined })[STYLESHEET_SIG_KEY]
}
function setCache(c: WindowCache): void {
  ;(window as unknown as { [k: string]: WindowCache | undefined })[STYLESHEET_SIG_KEY] = c
}

function currentSignature(): number {
  // Cheap two-axis signature: sheet count + first sheet's rule count. Catches
  // HMR additions (sheet count changes) and Tailwind v4 in-place expansion
  // (first sheet's rule count usually grows). Misses pathological in-place
  // edits that preserve both counts — acceptable; rebuild cost is ~50 ms.
  let firstLen = 0
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      firstLen = sheet.cssRules.length
      break
    } catch {
      continue
    }
  }
  return document.styleSheets.length * 100000 + firstLen
}

/**
 * Build (or return cached) index of CSS rules that reference `var(--color-*)`.
 * Pass `force: true` to bypass the cache after a known stylesheet mutation.
 */
export function buildVarIndex(force: boolean = false): VarIndex {
  const sig = currentSignature()
  if (!force) {
    const cached = getCache()
    if (cached && cached.signature === sig) return cached.index
  }

  const entries: VarIndexEntry[] = []
  let order = 0

  function walkRules(list: CSSRuleList): void {
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        captureStyleRule(rule)
      } else if (rule instanceof CSSMediaRule) {
        if (mediaMatches(rule)) walkRules(rule.cssRules)
      } else if (rule instanceof CSSSupportsRule) {
        if (supportsMatches(rule)) walkRules(rule.cssRules)
      } else if ('cssRules' in rule) {
        // Layer rules, container rules, scope rules — walk through. We don't
        // currently evaluate @container conditions; pessimistic include is the
        // safer default (worst case: an extra rule in the index that won't
        // match per-element anyway).
        walkRules((rule as unknown as { cssRules: CSSRuleList }).cssRules)
      }
    }
  }

  function captureStyleRule(rule: CSSStyleRule): void {
    const sel = rule.selectorText
    if (!sel) return
    if (PSEUDO_ELEMENT_RE.test(sel)) return
    if (STATE_PSEUDO_RE.test(sel)) return

    const style = rule.style
    const specificity = computeSpecificity(sel)

    for (let i = 0; i < style.length; i++) {
      const prop = style[i]
      if (!prop) continue
      const norm = normalizeProperty(prop)
      if (!norm) continue
      const value = style.getPropertyValue(prop)
      if (!value || !value.includes('var(')) continue

      // box-shadow can reference multiple vars in one declaration; emit one
      // entry per distinct varName so cascade resolution is per-var.
      const seenInThisDecl = new Set<string>()
      for (const m of value.matchAll(VAR_COLOR_RE)) {
        const raw = m[1]
        if (!raw) continue
        const varName = raw.startsWith('--') ? raw.slice(2) : raw
        if (seenInThisDecl.has(varName)) continue
        seenInThisDecl.add(varName)
        entries.push({ selectorText: sel, property: norm, varName, specificity, sourceOrder: ++order })
      }
    }
  }

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null
    try {
      rules = sheet.cssRules
    } catch {
      continue // cross-origin
    }
    if (!rules) continue
    walkRules(rules)
  }

  const index: VarIndex = { entries }
  setCache({ signature: sig, index })
  return index
}

function mediaMatches(rule: CSSMediaRule): boolean {
  try {
    return window.matchMedia(rule.conditionText).matches
  } catch {
    return true
  }
}

function supportsMatches(rule: CSSSupportsRule): boolean {
  try {
    return CSS.supports(rule.conditionText)
  } catch {
    return true
  }
}

/**
 * Map a CSS property name to the `cssProperty` the walker emits in TokenRef.
 * Returns null for properties we don't care about (the rule is skipped).
 */
function normalizeProperty(prop: string): AuthoredVarProperty | null {
  if (prop === 'color') return 'color'
  if (prop === 'background-color') return 'background-color'
  if (prop === 'border-color') return 'border-color'
  if (prop === 'border-top-color') return 'border-color'
  if (prop === 'border-right-color') return 'border-color'
  if (prop === 'border-bottom-color') return 'border-color'
  if (prop === 'border-left-color') return 'border-color'
  if (prop === 'box-shadow') return 'box-shadow-color'
  // Tailwind v4 ring/shadow color custom properties — these are the actual
  // declarations Tailwind writes when you use `ring-blue-50` or
  // `shadow-blue-50` (the box-shadow itself only references them via var()).
  if (prop === '--tw-ring-color') return 'box-shadow-color'
  if (prop === '--tw-shadow-color') return 'box-shadow-color'
  return null
}

/**
 * Approximate CSS specificity. We don't need exact W3C numbers — only a
 * stable order for resolving multiple matching rules on the same property.
 * IDs dominate; classes/attrs/pseudo-classes are one tier; type selectors are
 * approximated via remaining tokens (rough, but acceptable since Tailwind
 * rules are almost universally single-class).
 */
function computeSpecificity(selector: string): number {
  const ids = (selector.match(/#[a-zA-Z0-9_-]+/g) ?? []).length
  const classes = (selector.match(/\.[a-zA-Z0-9_-]+/g) ?? []).length
  const attrs = (selector.match(/\[[^\]]+\]/g) ?? []).length
  const pseudoClasses = (selector.match(/:[a-zA-Z][a-zA-Z0-9-]*(?:\([^)]*\))?/g) ?? []).filter(
    p => !p.startsWith('::'),
  ).length
  return ids * 10000 + (classes + attrs + pseudoClasses) * 100
}

/**
 * Resolve the authored var name (if any) for each property of interest on
 * `el`. When multiple matching rules exist for the same property, the cascade
 * winner is picked: higher specificity first, source order as tiebreak.
 *
 * Returns an empty record when no rule applies. Same-origin only; cross-origin
 * styles are invisible (same constraint as `getComputedStyle`'s computed
 * properties from those sheets are reachable, but their authored text isn't).
 */
export function lookupAuthoredVars(
  el: Element,
  index: VarIndex,
): Partial<Record<AuthoredVarProperty, string>> {
  const winners: Partial<Record<AuthoredVarProperty, VarIndexEntry>> = {}

  for (const entry of index.entries) {
    let matches = false
    try {
      matches = el.matches(entry.selectorText)
    } catch {
      continue // invalid selector for this DOM (jsdom edge cases)
    }
    if (!matches) continue

    const current = winners[entry.property]
    if (
      !current ||
      entry.specificity > current.specificity ||
      (entry.specificity === current.specificity && entry.sourceOrder > current.sourceOrder)
    ) {
      winners[entry.property] = entry
    }
  }

  const out: Partial<Record<AuthoredVarProperty, string>> = {}
  for (const prop of Object.keys(winners) as AuthoredVarProperty[]) {
    out[prop] = winners[prop]!.varName
  }
  return out
}

// ─── Var-name → Figma variable token name ────────────────────────────────────
//
// `--color-{palette}-{shade}` → `Light/{Palette}/{Shade}`. Same canonical form
// the existing `matchPrimitiveColor` in design-system-context.ts uses, so the
// plugin's variable-binder resolves both via the same VARIABLE_KEYS lookup.

const PRIMITIVE_PALETTE_NAMES = new Set(['gray', 'blue', 'green', 'red', 'orange', 'purple'])
const PRIMITIVE_SHADES = new Set([
  '50', '100', '200', '300', '400', '500', '600', '700', '800', '900',
])

/**
 * Translate a CSS variable name (without the leading `--`) to a Figma variable
 * token name. Returns null when the name isn't a recognised primitive palette
 * color, so the caller can skip emitting a token.
 */
export function varNameToTokenName(varName: string): string | null {
  if (!varName.startsWith('color-')) return null
  const rest = varName.slice('color-'.length)
  const lastDash = rest.lastIndexOf('-')
  if (lastDash <= 0) return null
  const shade = rest.slice(lastDash + 1)
  if (!PRIMITIVE_SHADES.has(shade)) return null
  const palette = rest.slice(0, lastDash)
  if (!PRIMITIVE_PALETTE_NAMES.has(palette)) return null
  return `Light/${palette.charAt(0).toUpperCase() + palette.slice(1)}/${shade}`
}
