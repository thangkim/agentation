// =============================================================================
// Handoff — HDS semantic-token recognition
//
// Recognises Holistics Design System (HDS) semantic Tailwind utility classes
// against the actual token dictionaries shipped by @holistics/configs. The
// dictionary keys are the authoritative root names — we never regex on color
// strings (`bg-blue-500` is NOT a token, `bg-default` is).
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
    if (shadow) matched.push(shadow)
  }
  return matched
}
