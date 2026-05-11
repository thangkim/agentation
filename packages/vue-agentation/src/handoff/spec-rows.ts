// =============================================================================
// Handoff — Spec card row builder
//
// Pure derivation from a HandoffBoxModel to the rows the spec card renders.
// Joins matched Tailwind utilities + recognized HDS tokens onto the computed
// CSS values so the card can render label · value · class chip · token chip
// without re-implementing the join in the template.
// =============================================================================

import type {
  HandoffBoxModel,
  HandoffBoxSides,
  HandoffComputedStyles,
  HandoffMatchedClass,
  HandoffMatchedToken,
} from './types'

export type HandoffSpecRow = {
  label: string
  value: string
  tailwindClass?: string
  tokenName?: string
  monospace?: boolean
}

export type HandoffSpecRowSet = {
  rows: HandoffSpecRow[]
  /** Classes consumed by `rows` — used to dim them in the All-classes footer. */
  surfaced: string[]
}

const FLEX_DISPLAYS = new Set(['flex', 'inline-flex', 'grid', 'inline-grid'])

function findClassByProperty(
  matches: HandoffMatchedClass[],
  ...properties: string[]
): HandoffMatchedClass | undefined {
  return matches.find((m) => properties.includes(m.cssProperty))
}

function findTokenByProperty(
  tokens: HandoffMatchedToken[],
  property: string,
): HandoffMatchedToken | undefined {
  return tokens.find((t) => t.cssProperty === property)
}

function sidesValue(sides: HandoffBoxSides): string {
  const { top, right, bottom, left } = sides
  if (top === right && right === bottom && bottom === left) return `${top}px`
  if (top === bottom && right === left) return `${top}px ${right}px`
  return `${top}px ${right}px ${bottom}px ${left}px`
}

function isZeroSides(sides: HandoffBoxSides): boolean {
  return sides.top === 0 && sides.right === 0 && sides.bottom === 0 && sides.left === 0
}

function shortFontFamily(family: string): string {
  // Computed fontFamily looks like `"Inter", "Helvetica Neue", sans-serif`.
  // Surface just the first token so the row stays compact.
  const first = family.split(',')[0]?.trim() ?? family
  return first.replace(/^["']|["']$/g, '')
}

function pushIf(rows: HandoffSpecRow[], row: HandoffSpecRow | null) {
  if (row) rows.push(row)
}

function recordSurfaced(set: Set<string>, value: string | undefined) {
  if (value) set.add(value)
}

/**
 * The Tailwind matcher and the HDS token recognizer both fire on classes
 * like `bg-default` — once as a utility (prefix `bg-`), once as a semantic
 * token (root `default`). Showing both as chips is duplicate noise. When
 * the two match the same class string, drop the utility chip; the token
 * carries strictly more information.
 */
function dedupe(row: HandoffSpecRow): HandoffSpecRow {
  if (row.tailwindClass && row.tokenName && row.tailwindClass === row.tokenName) {
    return { ...row, tailwindClass: undefined }
  }
  return row
}

export function buildSpecRows(boxModel: HandoffBoxModel): HandoffSpecRowSet {
  const c = boxModel.computed
  const tw = boxModel.tailwind
  const tk = boxModel.tokens
  const surfaced = new Set<string>()
  const rows: HandoffSpecRow[] = []

  rows.push(dimensionRow('Width', c.width, findClassByProperty(tw, 'width', 'min-width', 'max-width'), surfaced))
  rows.push(dimensionRow('Height', c.height, findClassByProperty(tw, 'height', 'min-height', 'max-height'), surfaced))

  pushIf(rows, radiusRow(c, tw, surfaced))

  const flexLike = c.display && FLEX_DISPLAYS.has(c.display)
  if (flexLike) {
    pushIf(rows, directionRow(c, tw, surfaced))
    pushIf(rows, alignmentRow(c, tw, surfaced))
    pushIf(rows, gapRow(c, tw, surfaced))
  }

  pushIf(rows, paddingRow(c, tw, surfaced))
  pushIf(rows, marginRow(c, tw, surfaced))
  pushIf(rows, borderRow(c, tw, surfaced))
  pushIf(rows, fillRow(c, tw, tk, surfaced))
  pushIf(rows, textColorRow(c, tw, tk, surfaced))
  pushIf(rows, fontRow(c, tw, tk, surfaced))

  return { rows: rows.map(dedupe), surfaced: Array.from(surfaced) }
}

function dimensionRow(
  label: string,
  px: number,
  match: HandoffMatchedClass | undefined,
  surfaced: Set<string>,
): HandoffSpecRow {
  recordSurfaced(surfaced, match?.class)
  return { label, value: `${px}px`, tailwindClass: match?.class, monospace: true }
}

function radiusRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.borderRadius || c.borderRadius === '0px') return null
  const match = findClassByProperty(tw, 'border-radius')
  recordSurfaced(surfaced, match?.class)
  return { label: 'Corner radius', value: c.borderRadius, tailwindClass: match?.class, monospace: true }
}

function directionRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.flexDirection) return null
  const match = findClassByProperty(tw, 'flex')
  recordSurfaced(surfaced, match?.class)
  return { label: 'Direction', value: c.flexDirection, tailwindClass: match?.class }
}

function alignmentRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  const justify = c.justifyContent
  const items = c.alignItems
  if (!justify && !items) return null
  const value = [items ?? 'normal', justify ?? 'normal'].join(' · ')
  const itemsMatch = findClassByProperty(tw, 'align-items')
  const justifyMatch = findClassByProperty(tw, 'justify-content')
  recordSurfaced(surfaced, itemsMatch?.class)
  recordSurfaced(surfaced, justifyMatch?.class)
  const chip = [itemsMatch?.class, justifyMatch?.class].filter(Boolean).join(' ') || undefined
  return { label: 'Alignment', value, tailwindClass: chip }
}

function gapRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.gap) return null
  const match = findClassByProperty(tw, 'gap', 'row-gap', 'column-gap')
  recordSurfaced(surfaced, match?.class)
  return { label: 'Gap', value: c.gap, tailwindClass: match?.class, monospace: true }
}

function paddingRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.padding)) return null
  const composite = findClassByProperty(tw, 'padding')
  const axes = [
    findClassByProperty(tw, 'padding-x'),
    findClassByProperty(tw, 'padding-y'),
  ].filter(Boolean) as HandoffMatchedClass[]
  const match = composite ?? axes[0]
  recordSurfaced(surfaced, composite?.class)
  for (const a of axes) recordSurfaced(surfaced, a.class)
  const extraSides = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left']
  for (const prop of extraSides) recordSurfaced(surfaced, findClassByProperty(tw, prop)?.class)
  return { label: 'Padding', value: sidesValue(c.padding), tailwindClass: match?.class, monospace: true }
}

function marginRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.margin)) return null
  const composite = findClassByProperty(tw, 'margin')
  const axes = ['margin-x', 'margin-y', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left']
  for (const a of axes) recordSurfaced(surfaced, findClassByProperty(tw, a)?.class)
  recordSurfaced(surfaced, composite?.class)
  return { label: 'Margin', value: sidesValue(c.margin), tailwindClass: composite?.class, monospace: true }
}

function borderRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.border)) return null
  const match = findClassByProperty(tw, 'border')
  recordSurfaced(surfaced, match?.class)
  return { label: 'Border', value: sidesValue(c.border), tailwindClass: match?.class, monospace: true }
}

function fillRow(
  c: HandoffComputedStyles,
  tw: HandoffMatchedClass[],
  tk: HandoffMatchedToken[],
  surfaced: Set<string>,
): HandoffSpecRow | null {
  if (!c.backgroundColor) return null
  const match = findClassByProperty(tw, 'background-color')
  const token = findTokenByProperty(tk, 'background-color')
  recordSurfaced(surfaced, match?.class)
  recordSurfaced(surfaced, token?.class)
  return {
    label: 'Fill',
    value: c.backgroundColor,
    tailwindClass: match?.class,
    tokenName: token?.tokenName,
    monospace: true,
  }
}

function textColorRow(
  c: HandoffComputedStyles,
  tw: HandoffMatchedClass[],
  tk: HandoffMatchedToken[],
  surfaced: Set<string>,
): HandoffSpecRow | null {
  if (!c.color) return null
  const match = findClassByProperty(tw, 'text')
  // Typography tokens also live under `text-…` Tailwind classes but expose
  // `cssProperty: 'font'`. Filter to `color` so we only pick HDS color tokens.
  const token = findTokenByProperty(tk, 'color')
  recordSurfaced(surfaced, match?.class)
  recordSurfaced(surfaced, token?.class)
  return {
    label: 'Text color',
    value: c.color,
    tailwindClass: match?.class,
    tokenName: token?.tokenName,
    monospace: true,
  }
}

function fontRow(
  c: HandoffComputedStyles,
  tw: HandoffMatchedClass[],
  tk: HandoffMatchedToken[],
  surfaced: Set<string>,
): HandoffSpecRow | null {
  // Prefer the HDS semantic typography class — it encodes font-size + line-height
  // + weight together, so the spec card surfaces the token as the source of
  // truth and treats resolved metrics as reference only. Note: the row
  // intentionally omits `tailwindClass`; the token chip is sufficient and the
  // Tailwind prefix matcher will have flagged the same class for the
  // All-classes footer's surfaced set.
  const typographyToken = findTokenByProperty(tk, 'font')
  if (typographyToken) {
    recordSurfaced(surfaced, typographyToken.class)
    const reference: string[] = []
    if (c.fontSize) reference.push(c.fontSize)
    if (c.lineHeight) reference.push(`/ ${c.lineHeight}`)
    if (c.fontFamily) reference.push(`· ${shortFontFamily(c.fontFamily)}`)
    return {
      label: 'Typography',
      value: reference.length > 0 ? reference.join(' ') : typographyToken.tokenName,
      tokenName: typographyToken.tokenName,
      monospace: true,
    }
  }

  if (!c.fontFamily && !c.fontSize) return null
  const parts: string[] = []
  if (c.fontSize) parts.push(c.fontSize)
  if (c.fontWeight && c.fontWeight !== '400') parts.push(c.fontWeight)
  if (c.fontFamily) parts.push(shortFontFamily(c.fontFamily))
  const match = findClassByProperty(tw, 'font') ?? findClassByProperty(tw, 'text')
  const lineHeightMatch = findClassByProperty(tw, 'line-height')
  recordSurfaced(surfaced, match?.class)
  recordSurfaced(surfaced, lineHeightMatch?.class)
  return { label: 'Font', value: parts.join(' · '), tailwindClass: match?.class, monospace: true }
}
