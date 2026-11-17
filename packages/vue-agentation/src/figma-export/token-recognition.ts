// =============================================================================
// Figma export — HDS token recognition (injectable)
//
// The default `recognizeTokens` implementation for the in-app / HDS pipeline.
// Translates an element's Tailwind/HDS classes + authored `var(--*)` references
// into the TokenRef[] the Figma plugin binds to variables.
//
// This module is the "consumer-wired" default: it pulls the HDS token
// dictionary (`@holistics/configs` via design-system-context) and the
// Tailwind→Figma name map. The DOM walker (`walk-dom.ts`) stays free of these
// imports and calls whatever `recognizeTokens` hook the caller injects — the
// in-app pipeline injects this one; the extension may inject this or a
// cssom-only variant.
// =============================================================================

import type { TokenRef } from './types'
import type { RecognizeTokens } from './walk-dom'
import { recognizeSemanticTokens, recognizeDivideTokens } from '../handoff/design-system-context'
import { TAILWIND_TO_FIGMA_TOKEN_NAME } from './tailwind-to-figma-token-name'
import {
  lookupAuthoredVars,
  varNameToTokenName,
  type VarIndex,
  type AuthoredVarProperty,
} from './cssom-var-index'

type Walkable = HTMLElement | SVGElement

// Parse a px length, falling back to 0 when unparseable (mirrors walk-dom).
function pxVal(raw: string): number {
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

function extractTokens(
  el: Walkable,
  styles: CSSStyleDeclaration,
  varIndex?: VarIndex,
): TokenRef[] | undefined {
  const classList = Array.from(el.classList)
  const ownTokens = classList.length ? recognizeSemanticTokens(classList) : []

  // `divide-y` / `divide-x` paints a border on each sibling via a `~`
  // selector, so a parent's `divide-{color}` is the effective border colour
  // for THIS child even though the class isn't on this element. Surface it
  // here as a synthetic `border-color` token — but ONLY when this child
  // actually has a non-zero border width on some side. `divide-y` skips the
  // first sibling (via `~`); without that gate the plugin's bindPaintVariable
  // would auto-create a default-weight stroke and visually paint a full box.
  const hasOwnBorderColor = ownTokens.some(t => t.cssProperty === 'border-color')
  const parent = el.parentElement
  const hasComputedBorder =
    pxVal(styles.getPropertyValue('border-top-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-right-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-bottom-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-left-width')) > 0
  const divideTokens = !hasOwnBorderColor && parent && hasComputedBorder
    ? recognizeDivideTokens(Array.from(parent.classList))
    : []

  const tokens = [...ownTokens, ...divideTokens]
  // Figma export captures the currently-rendered state. Modifier-prefixed
  // utilities (`hover:bg-hover`, `md:text-default`, `dark:border-strong`, …)
  // describe styles that may not be active right now — binding them would
  // mis-style static nodes. The recognizer still emits them because the
  // engineer-facing handoff uses that info; we just drop them here.
  const staticOnly = tokens.filter(t => !t.class.includes(':'))
  // Phase 1.4: drop sizing-related tokens at the source. The plugin used to
  // bind these as Figma variables, but the variable value then drove layout
  // instead of the captured pixel value — flex containers reflowed and
  // composites resized away from the captured bbox. Aesthetic tokens (color,
  // typography, shadow) are unaffected because their values don't shape
  // layout.
  const aestheticOnly = staticOnly.filter(t => !SIZING_CSS_PROPERTIES.has(t.cssProperty))
  // Translate Tailwind class names → canonical Figma Variable paths so the
  // packet reads naturally next to Figma's own variable picker
  // (`text-weak` → `text/weak`). Tokens without a known Figma counterpart
  // (typography utilities, shadow utilities, custom roots) keep their
  // original class name — the plugin's style-binder maps those by Tailwind
  // class directly.
  const classTokenRefs: TokenRef[] = aestheticOnly.map(t => ({
    cssProperty: t.cssProperty,
    tokenName: TAILWIND_TO_FIGMA_TOKEN_NAME[t.tokenName] ?? t.tokenName,
  }))

  // CSSOM authored-var lookup. Fills gaps for custom CSS classes that
  // reference palette vars directly (e.g. `.my-text { color: var(--color-
  // gray-600) }`) and the Tailwind v4 `ring-*` / `shadow-*` color path
  // (which writes the color into `--tw-ring-color: var(--color-blue-50)`).
  // Class-based recognition wins per cssProperty — CSSOM only emits tokens
  // for properties no class already covered, so HDS semantic tokens
  // (`text-default`) keep their canonical `text/default` form.
  const cssomTokens = varIndex
    ? extractAuthoredVarTokens(el, classTokenRefs, varIndex)
    : []

  const merged = [...classTokenRefs, ...cssomTokens]
  return merged.length > 0 ? merged : undefined
}

/**
 * Translate authored `var(--color-*)` references on `el` into TokenRefs the
 * plugin can bind. Dedups against `classTokens` so a property already covered
 * by class-based recognition isn't overwritten by a primitive palette token
 * (HDS semantic intent wins over palette literal).
 */
function extractAuthoredVarTokens(
  el: Element,
  classTokens: TokenRef[],
  varIndex: VarIndex,
): TokenRef[] {
  const authored = lookupAuthoredVars(el, varIndex)
  const seenProps = new Set(classTokens.map(t => t.cssProperty))
  const out: TokenRef[] = []
  for (const prop of Object.keys(authored) as AuthoredVarProperty[]) {
    if (seenProps.has(prop)) continue
    const varName = authored[prop]
    if (!varName) continue
    const tokenName = varNameToTokenName(varName)
    if (!tokenName) continue
    out.push({ cssProperty: prop, tokenName })
  }
  return out
}

// CSS properties dropped from token bindings to keep them from driving layout.
const SIZING_CSS_PROPERTIES = new Set<string>([
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'gap', 'row-gap', 'column-gap',
  'border-radius',
  'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-left-radius', 'border-bottom-right-radius',
  'border-width',
  'border-top-width', 'border-right-width',
  'border-bottom-width', 'border-left-width',
  'width', 'height',
  'min-width', 'max-width', 'min-height', 'max-height',
])

// The default HDS-aware `recognizeTokens` hook the in-app pipeline injects into
// the walker. Class-based recognition + CSSOM authored-var recovery.
export const recognizeTokensWithHds: RecognizeTokens = extractTokens
