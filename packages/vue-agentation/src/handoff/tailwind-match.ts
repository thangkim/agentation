// =============================================================================
// Handoff — Tailwind class matcher
//
// Cheap prefix lookup. We do NOT parse the Tailwind config — the Spec card just
// needs to surface which classes produced which computed property so the
// designer/dev can correlate utility usage with the box model.
// =============================================================================

import type { HandoffMatchedClass } from './types'
import { HANDOFF_LIMITS } from './types'

type PrefixEntry = { prefix: string; cssProperty: string }

// Order matters: longer prefixes must come before shorter ones with the same
// root (e.g. `min-w-` before `w-`) so the first match wins.
const PREFIX_TABLE: PrefixEntry[] = [
  // Padding
  { prefix: 'px-', cssProperty: 'padding-x' },
  { prefix: 'py-', cssProperty: 'padding-y' },
  { prefix: 'pt-', cssProperty: 'padding-top' },
  { prefix: 'pr-', cssProperty: 'padding-right' },
  { prefix: 'pb-', cssProperty: 'padding-bottom' },
  { prefix: 'pl-', cssProperty: 'padding-left' },
  { prefix: 'p-',  cssProperty: 'padding' },

  // Margin
  { prefix: 'mx-', cssProperty: 'margin-x' },
  { prefix: 'my-', cssProperty: 'margin-y' },
  { prefix: 'mt-', cssProperty: 'margin-top' },
  { prefix: 'mr-', cssProperty: 'margin-right' },
  { prefix: 'mb-', cssProperty: 'margin-bottom' },
  { prefix: 'ml-', cssProperty: 'margin-left' },
  { prefix: 'm-',  cssProperty: 'margin' },

  // Gap
  { prefix: 'gap-x-', cssProperty: 'column-gap' },
  { prefix: 'gap-y-', cssProperty: 'row-gap' },
  { prefix: 'gap-',   cssProperty: 'gap' },

  // Sizing
  { prefix: 'min-w-', cssProperty: 'min-width' },
  { prefix: 'max-w-', cssProperty: 'max-width' },
  { prefix: 'min-h-', cssProperty: 'min-height' },
  { prefix: 'max-h-', cssProperty: 'max-height' },
  { prefix: 'w-',     cssProperty: 'width' },
  { prefix: 'h-',     cssProperty: 'height' },

  // Color / background / border
  { prefix: 'bg-',     cssProperty: 'background-color' },
  { prefix: 'border-', cssProperty: 'border' },
  { prefix: 'rounded-', cssProperty: 'border-radius' },

  // Typography
  { prefix: 'text-',     cssProperty: 'text' }, // could be color, size, or alignment
  { prefix: 'font-',     cssProperty: 'font' }, // could be family or weight
  { prefix: 'leading-',  cssProperty: 'line-height' },
  { prefix: 'tracking-', cssProperty: 'letter-spacing' },

  // Flex / grid layout
  { prefix: 'flex-',    cssProperty: 'flex' },
  { prefix: 'items-',   cssProperty: 'align-items' },
  { prefix: 'justify-', cssProperty: 'justify-content' },
  { prefix: 'content-', cssProperty: 'align-content' },
]

/**
 * Strip leading Tailwind modifier segments before prefix lookup.
 *
 * Tailwind variants are colon-delimited: `hover:p-3`, `md:bg-default`,
 * `dark:text-white`, `group-hover:flex`, `[&:hover]:p-4`. The matcher only
 * cares about the trailing utility — but we preserve the original class
 * string in the output so the Spec card can render it verbatim.
 *
 * Arbitrary-variant brackets (`[&:hover]:`) are skipped as a single segment.
 *
 * Exported so the semantic-token recognizer can share the same logic
 * (otherwise `md:bg-default` would be dropped by both matchers).
 */
export function stripModifiers(cls: string): string {
  let i = 0
  while (i < cls.length) {
    if (cls[i] === '[') {
      const close = cls.indexOf(']:', i)
      if (close < 0) return cls.slice(i)
      i = close + 2
      continue
    }
    const colon = cls.indexOf(':', i)
    if (colon < 0) return cls.slice(i)
    i = colon + 1
  }
  return ''
}

// Tailwind utility values follow a constrained shape: a number, an arbitrary
// bracketed expression, or one of a small known keyword/t-shirt-size set.
// Custom class names like `my-component`, `text-link-default`, `border-radius`
// accidentally satisfy a prefix lookup but their suffix doesn't look like a
// real Tailwind value — reject them so they fall through to the All-classes
// footer (and the fallback Element header) instead of being mis-rendered as
// spec rows with nonsense values.
// Known Tailwind value tokens (size keywords, flex/grid keywords, weight names,
// text alignment, etc.). Not exhaustive — additions only need to cover values
// the Spec card surfaces as chips. Unknown values fall through and the class
// appears in the All-classes footer instead.
const TAILWIND_VALUE_KEYWORDS = new Set([
  // sizing
  'auto', 'full', 'screen', 'none', 'px', 'fit', 'min', 'max',
  'svh', 'dvh', 'lvh', 'svw', 'dvw', 'lvw',
  // t-shirt sizes (text-xs, max-w-sm, …)
  'xs', 'sm', 'base', 'md', 'lg', 'xl',
  '2xs', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
  // flex / grid layout
  'row', 'row-reverse', 'col', 'col-reverse', 'wrap', 'nowrap', 'wrap-reverse',
  // alignment
  'start', 'end', 'center', 'between', 'around', 'evenly', 'stretch', 'baseline', 'normal',
  // text alignment
  'left', 'right', 'justify',
  // font weight
  'thin', 'extralight', 'light', 'medium', 'semibold', 'bold', 'extrabold', 'black',
  // font family
  'sans', 'serif', 'mono',
  // line height keywords
  'tight', 'snug', 'relaxed', 'loose',
  // letter-spacing keywords
  'tighter', 'wide', 'wider', 'widest',
])

function looksLikeTailwindValue(value: string): boolean {
  if (!value) return false
  const first = value.charCodeAt(0)
  if (first >= 48 && first <= 57) return true                  // starts with digit
  if (value.startsWith('[') && value.endsWith(']')) return true // arbitrary value
  if (value.startsWith('-') && value.length > 1) {              // -3, -px, -[10px]
    return looksLikeTailwindValue(value.slice(1))
  }
  if (TAILWIND_VALUE_KEYWORDS.has(value)) return true
  // Color-shade pattern: blue-500, red-200, dark-blue-700, optional /opacity.
  if (/^[a-z][a-z-]*-\d+(\/\d+)?$/.test(value)) return true
  return false
}

function matchPrefix(cls: string): { entry: PrefixEntry; value: string } | null {
  const base = stripModifiers(cls)
  if (!base) return null
  for (const entry of PREFIX_TABLE) {
    if (base.startsWith(entry.prefix) && base.length > entry.prefix.length) {
      const value = base.slice(entry.prefix.length)
      if (!looksLikeTailwindValue(value)) return null
      return { entry, value }
    }
  }
  return null
}

/**
 * Match utility-prefix classes to the spec property they produce.
 *
 * The `computed` parameter is reserved for future joining (e.g. resolving
 * `bg-highlight-default` → the resolved rgb). For now we surface the suffix as `value`;
 * the Spec card UI joins matches against the computed box model itself.
 */
export function matchTailwindClasses(
  classList: string[],
  _computed?: unknown,
): HandoffMatchedClass[] {
  const matched: HandoffMatchedClass[] = []
  const cap = HANDOFF_LIMITS.classNameMax

  for (const raw of classList) {
    if (matched.length >= 200) break
    const cls = raw.length > cap ? raw.slice(0, cap) : raw
    const result = matchPrefix(cls)
    if (!result) continue
    matched.push({
      class: cls,
      cssProperty: result.entry.cssProperty,
      value: result.value,
    })
  }

  return matched
}
