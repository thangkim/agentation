// =============================================================================
// Handoff — HDS semantic-token recognition
//
// Recognises Holistics Design System (HDS) semantic Tailwind utility classes
// against the actual token dictionaries shipped by @holistics/configs. The
// dictionary keys are the authoritative root names — we never regex on color
// strings (`bg-highlight-default` is NOT a token, `bg-default` is).
//
// Typography classes live in the consumer's tailwind.config.ts (not in
// @holistics/configs), so we encode the stable HDS *role* set inline and
// match `text-{role}-{size}`. New roles need a one-line addition here.
// =============================================================================

import type { HandoffMatchedToken } from './types'
import { stripModifiers } from './tailwind-match'
// @ts-expect-error — @holistics/configs ships JS-only, no .d.ts. Keys are stable strings.
import { backgroundColors, textColors, borderColors, iconColors } from '@holistics/configs/tailwind.tokens.mjs'

// CSS property each group surfaces — Spec card uses these to look up tokens by
// their target property (e.g. fillRow asks for `background-color`).
const GROUP_PROPERTY = {
  bg: 'background-color',
  text: 'color',
  border: 'border-color',
  icon: 'color',
} as const

type GroupKey = keyof typeof GROUP_PROPERTY

// Root sets derived from @holistics/configs. Includes both light- and dark-
// prefixed roots (e.g. `bg-default` and `bg-dark-default`) since both appear
// on prototype DOM.
const ROOT_SETS: Record<GroupKey, Set<string>> = {
  bg:     new Set<string>(Object.keys(backgroundColors as Record<string, unknown>)),
  text:   new Set<string>(Object.keys(textColors as Record<string, unknown>)),
  border: new Set<string>(Object.keys(borderColors as Record<string, unknown>)),
  icon:   new Set<string>(Object.keys(iconColors as Record<string, unknown>)),
}

// HDS typography roles (from `fontSize` in the host tailwind.config.ts).
// `text-{role}-{size}` ⇒ encodes font-size + line-height + weight together.
const TYPOGRAPHY_ROLES = new Set(['heading', 'title', 'body', 'description', 'link', 'data', 'code'])

// HDS shadow utilities — Tailwind classes that map 1:1 to published Figma
// Effect Styles. The plugin's style-binder resolves the class name → style
// key from `effect-style-keys.ts` and binds via setEffectStyleIdAsync.
const SHADOW_UTILITIES = new Set([
  'shadow',
  'shadow-sm',
  'shadow-md',
  'shadow-lg',
  'shadow-xl',
  'shadow-2xl',
  'shadow-inner',
  'shadow-left',
  'shadow-top',
  'shadow-none',
])

function matchTypography(cls: string, base: string): HandoffMatchedToken | null {
  if (!base.startsWith('text-')) return null
  const rest = base.slice('text-'.length)
  const dash = rest.indexOf('-')
  if (dash < 0) return null
  const role = rest.slice(0, dash)
  if (!TYPOGRAPHY_ROLES.has(role)) return null
  return { class: cls, tokenName: cls, cssProperty: 'font' }
}

function matchShadow(cls: string, base: string): HandoffMatchedToken | null {
  if (!SHADOW_UTILITIES.has(base)) return null
  return { class: cls, tokenName: cls, cssProperty: 'box-shadow' }
}

function matchColorGroup(cls: string, base: string, group: GroupKey): HandoffMatchedToken | null {
  const prefix = group + '-'
  if (!base.startsWith(prefix)) return null
  const root = base.slice(prefix.length)
  if (!ROOT_SETS[group].has(root)) return null
  return { class: cls, tokenName: cls, cssProperty: GROUP_PROPERTY[group] }
}

export function recognizeSemanticTokens(classList: string[]): HandoffMatchedToken[] {
  const matched: HandoffMatchedToken[] = []
  for (const cls of classList) {
    // Strip Tailwind modifier segments so `md:bg-default` is recognized like
    // `bg-default`. The original (with modifier) is preserved in the output.
    const base = stripModifiers(cls)
    if (!base) continue

    // Color match first — the `link` role overlaps between textColors
    // (text-link-default / text-link-hover / text-link-active) and the
    // typography role set (text-link-xs / text-link-2xs). textColors is the
    // source of truth for the color variants; typography catches the rest.
    const color =
      matchColorGroup(cls, base, 'bg') ??
      matchColorGroup(cls, base, 'text') ??
      matchColorGroup(cls, base, 'border') ??
      matchColorGroup(cls, base, 'icon')
    if (color) { matched.push(color); continue }

    const typo = matchTypography(cls, base)
    if (typo) { matched.push(typo); continue }

    const shadow = matchShadow(cls, base)
    if (shadow) { matched.push(shadow); continue }

    // Primitive color fallback — `text-gray-700`, `bg-blue-500`, etc.
    // Semantic recognizer above only catches HDS-named tokens; raw
    // Tailwind palette classes flow through here so the renderer still
    // produces a Figma variable binding (`Light/Gray/700`) instead of a
    // raw RGB fill.
    const primitive = matchPrimitiveColor(cls, base)
    if (primitive) matched.push(primitive)
  }
  return matched
}

// =============================================================================
// Primitive color fallback — raw Tailwind palette → Figma primitive variable
// =============================================================================
//
// Figma library publishes one variable per Tailwind palette stop under the
// `Light/<Color>/<Shade>` path. So `text-gray-700` should bind to the
// `Light/Gray/700` variable, exactly the way `text-default` binds to
// `text/default`. The semantic recognizer doesn't catch raw palette classes
// (gray/blue/red/...) because HDS doesn't include them in its tokens map.
// This recognizer fills that gap.
//
// Output tokenName is the Figma variable PATH (e.g. `Light/Gray/700`), already
// in canonical form. The walker's TAILWIND_TO_FIGMA_TOKEN_NAME lookup leaves
// it unchanged (no entry → returns the input), so it reaches the plugin's
// variable resolver as-is.

const PRIMITIVE_COLOR_GROUPS = {
  bg:     'background-color',
  text:   'color',
  border: 'border-color',
  // `ring-{palette}-{shade}` (e.g. `ring-blue-50`) → the Tailwind ring utility
  // paints a colored layer inside `box-shadow`. The plugin's variable-binder
  // matches the resolved variable colour against each effect on the node and
  // binds it via setBoundVariableForEffect on the layer it matches.
  ring:   'box-shadow-color',
} as const

// Tailwind palette names we know exist as `Light/<Capitalized>/<shade>` keys
// in `figma-holistics/src/styles/variable-keys.ts`. If the library publishes
// additional palettes later, add them here.
const PRIMITIVE_PALETTE_NAMES = new Set([
  'gray', 'blue', 'green', 'red', 'orange', 'purple',
  // 'yellow', 'pink' etc. — extend only if confirmed in variable-keys.ts.
])

// Canonical Tailwind shade stops. `50` is the lightest; `950` is sometimes
// published but treated as optional — only matched if the library has it.
const PRIMITIVE_SHADES = new Set([
  '50', '100', '200', '300', '400', '500', '600', '700', '800', '900',
])

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function matchPrimitiveColor(cls: string, base: string): HandoffMatchedToken | null {
  // base form: `{group}-{palette}-{shade}` e.g. `text-gray-700`, `bg-blue-500`.
  // The last `-` segment is the shade; the segment before is the palette.
  const lastDash = base.lastIndexOf('-')
  if (lastDash <= 0) return null
  const shade = base.slice(lastDash + 1)
  if (!PRIMITIVE_SHADES.has(shade)) return null

  const head = base.slice(0, lastDash)
  const firstDash = head.indexOf('-')
  if (firstDash <= 0) return null
  const group = head.slice(0, firstDash) as keyof typeof PRIMITIVE_COLOR_GROUPS
  const palette = head.slice(firstDash + 1)

  if (!(group in PRIMITIVE_COLOR_GROUPS)) return null
  if (!PRIMITIVE_PALETTE_NAMES.has(palette)) return null

  return {
    class: cls,
    tokenName: `Light/${capitalize(palette)}/${shade}`,
    cssProperty: PRIMITIVE_COLOR_GROUPS[group],
  }
}

/**
 * `divide-y` / `divide-x` paints a border on each sibling via a `~` selector,
 * so the colour utility (`divide-default`, `divide-strong`, …) lives on the
 * parent while the actual `border-{side}-color` computes on the child. The
 * walker needs to surface that on the child node so the destination can bind
 * the same `border/*` variable a direct `border-default` class would produce.
 *
 * Returns synthetic `border-color` tokens — only when the parent actually uses
 * `divide-y/x` (or `divide-y-{n}`/`divide-x-{n}`); a stray `divide-default`
 * without an axis utility doesn't paint anything and shouldn't yield tokens.
 */
export function recognizeDivideTokens(parentClassList: string[]): HandoffMatchedToken[] {
  let hasAxis = false
  for (const cls of parentClassList) {
    const base = stripModifiers(cls)
    if (base === 'divide-y' || base === 'divide-x' || base.startsWith('divide-y-') || base.startsWith('divide-x-')) {
      hasAxis = true
      break
    }
  }
  if (!hasAxis) return []

  const matched: HandoffMatchedToken[] = []
  for (const cls of parentClassList) {
    const base = stripModifiers(cls)
    if (!base.startsWith('divide-')) continue
    const root = base.slice('divide-'.length)
    // Skip the axis utilities themselves (`divide-y`, `divide-x-2`, …).
    if (root === 'y' || root === 'x' || root.startsWith('y-') || root.startsWith('x-')) continue
    if (!ROOT_SETS.border.has(root)) continue
    // Reuse the `border-{root}` token name so TAILWIND_TO_FIGMA_TOKEN_NAME
    // maps it to the same `border/{root}` Figma variable as a direct
    // `border-{root}` class would.
    matched.push({ class: cls, tokenName: `border-${root}`, cssProperty: 'border-color' })
  }
  return matched
}
