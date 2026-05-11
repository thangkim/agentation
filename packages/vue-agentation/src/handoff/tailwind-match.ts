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

function matchPrefix(cls: string): PrefixEntry | null {
  for (const entry of PREFIX_TABLE) {
    if (cls.startsWith(entry.prefix) && cls.length > entry.prefix.length) {
      return entry
    }
  }
  return null
}

/**
 * Match utility-prefix classes to the spec property they produce.
 *
 * The `computed` parameter is reserved for future joining (e.g. resolving
 * `bg-blue-500` → the resolved rgb). For now we surface the suffix as `value`;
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
    const entry = matchPrefix(cls)
    if (!entry) continue
    matched.push({
      class: cls,
      cssProperty: entry.cssProperty,
      value: cls.slice(entry.prefix.length),
    })
  }

  return matched
}
