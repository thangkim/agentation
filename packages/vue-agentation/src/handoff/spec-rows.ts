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
  /** All Tailwind utility classes that contribute to this row's computed
   *  value (e.g. for padding: `['px-6', 'pt-10', 'pb-10']`). Renders as
   *  separate copyable chips. */
  tailwindClasses?: string[]
  tokenName?: string
  /** Proper CSS declaration(s) for this row, ready to paste into a CSS file
   *  or `style="…"` attribute — e.g. `padding: 40px 24px;` or composite
   *  `align-items: center; justify-content: flex-end;`. Used by the row
   *  copy button. Falls back to `${label}: ${value}` only if absent. */
  cssDeclaration?: string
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

/** Collect every Tailwind class matching any of the given cssProperties, in
 *  matcher order, and record them as surfaced. Returns deduped array. */
function collectMatched(
  tw: HandoffMatchedClass[],
  surfaced: Set<string>,
  ...properties: string[]
): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const m of tw) {
    if (!properties.includes(m.cssProperty)) continue
    if (seen.has(m.class)) continue
    seen.add(m.class)
    result.push(m.class)
    recordSurfaced(surfaced, m.class)
  }
  return result
}

/** Build `prop: value;` */
function cssDecl(prop: string, value: string): string {
  return `${prop}: ${value};`
}

/**
 * The Tailwind matcher and the HDS token recognizer both fire on classes
 * like `bg-default` — once as a utility (prefix `bg-`), once as a semantic
 * token (root `default`). Showing both as chips is duplicate noise. When
 * the two overlap, drop the utility chip; the token carries strictly more
 * information.
 */
function dedupe(row: HandoffSpecRow): HandoffSpecRow {
  if (!row.tokenName || !row.tailwindClasses?.length) return row
  const filtered = row.tailwindClasses.filter((c) => c !== row.tokenName)
  return filtered.length === row.tailwindClasses.length
    ? row
    : { ...row, tailwindClasses: filtered.length ? filtered : undefined }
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
  const value = `${px}px`
  // Map label → CSS property for the row copy button
  const prop = label === 'Width' ? 'width' : 'height'
  return {
    label,
    value,
    tailwindClasses: match ? [match.class] : undefined,
    cssDeclaration: cssDecl(prop, value),
    monospace: true,
  }
}

function radiusRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.borderRadius || c.borderRadius === '0px') return null
  const classes = collectMatched(tw, surfaced, 'border-radius')
  return {
    label: 'Corner radius',
    value: c.borderRadius,
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('border-radius', c.borderRadius),
    monospace: true,
  }
}

function directionRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.flexDirection) return null
  const classes = collectMatched(tw, surfaced, 'flex')
  return {
    label: 'Direction',
    value: c.flexDirection,
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('flex-direction', c.flexDirection),
  }
}

function alignmentRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  const justify = c.justifyContent
  const items = c.alignItems
  if (!justify && !items) return null
  const value = [items ?? 'normal', justify ?? 'normal'].join(' · ')
  const classes = collectMatched(tw, surfaced, 'align-items', 'justify-content')
  // Composite: emit each declaration explicitly
  const decls: string[] = []
  if (items) decls.push(cssDecl('align-items', items))
  if (justify) decls.push(cssDecl('justify-content', justify))
  return {
    label: 'Alignment',
    value,
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: decls.join(' '),
  }
}

function gapRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (!c.gap) return null
  const classes = collectMatched(tw, surfaced, 'gap', 'row-gap', 'column-gap')
  return {
    label: 'Gap',
    value: c.gap,
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('gap', c.gap),
    monospace: true,
  }
}

function paddingRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.padding)) return null
  // Every padding-related Tailwind class that contributes to the value:
  // composite (p-N), axis (px-/py-), each side (pt-/pr-/pb-/pl-).
  const classes = collectMatched(
    tw, surfaced,
    'padding', 'padding-x', 'padding-y',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  )
  return {
    label: 'Padding',
    value: sidesValue(c.padding),
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('padding', sidesValue(c.padding)),
    monospace: true,
  }
}

function marginRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.margin)) return null
  const classes = collectMatched(
    tw, surfaced,
    'margin', 'margin-x', 'margin-y',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  )
  return {
    label: 'Margin',
    value: sidesValue(c.margin),
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('margin', sidesValue(c.margin)),
    monospace: true,
  }
}

function borderRow(c: HandoffComputedStyles, tw: HandoffMatchedClass[], surfaced: Set<string>): HandoffSpecRow | null {
  if (isZeroSides(c.border)) return null
  const classes = collectMatched(tw, surfaced, 'border', 'border-width')
  return {
    label: 'Border',
    value: sidesValue(c.border),
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: cssDecl('border-width', sidesValue(c.border)),
    monospace: true,
  }
}

function fillRow(
  c: HandoffComputedStyles,
  tw: HandoffMatchedClass[],
  tk: HandoffMatchedToken[],
  surfaced: Set<string>,
): HandoffSpecRow | null {
  if (!c.backgroundColor) return null
  const classes = collectMatched(tw, surfaced, 'background-color')
  const token = findTokenByProperty(tk, 'background-color')
  recordSurfaced(surfaced, token?.class)
  return {
    label: 'Fill',
    value: c.backgroundColor,
    tailwindClasses: classes.length ? classes : undefined,
    tokenName: token?.tokenName,
    cssDeclaration: cssDecl('background-color', c.backgroundColor),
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
  const classes = collectMatched(tw, surfaced, 'text', 'color')
  // Typography tokens also live under `text-…` Tailwind classes but expose
  // `cssProperty: 'font'`. Filter to `color` so we only pick HDS color tokens.
  const token = findTokenByProperty(tk, 'color')
  recordSurfaced(surfaced, token?.class)
  return {
    label: 'Text color',
    value: c.color,
    tailwindClasses: classes.length ? classes : undefined,
    tokenName: token?.tokenName,
    cssDeclaration: cssDecl('color', c.color),
    monospace: true,
  }
}

function fontRow(
  c: HandoffComputedStyles,
  tw: HandoffMatchedClass[],
  tk: HandoffMatchedToken[],
  surfaced: Set<string>,
): HandoffSpecRow | null {
  // Prefer the HDS semantic typography class — it encodes font-size +
  // line-height + weight together. When present, the token chip carries
  // strictly more information than any raw Tailwind utility.
  const typographyToken = findTokenByProperty(tk, 'font')
  if (typographyToken) {
    recordSurfaced(surfaced, typographyToken.class)
    const reference: string[] = []
    if (c.fontSize) reference.push(c.fontSize)
    if (c.lineHeight) reference.push(`/ ${c.lineHeight}`)
    if (c.fontFamily) reference.push(`· ${shortFontFamily(c.fontFamily)}`)
    const decls: string[] = []
    if (c.fontSize) decls.push(cssDecl('font-size', c.fontSize))
    if (c.lineHeight) decls.push(cssDecl('line-height', c.lineHeight))
    if (c.fontFamily) decls.push(cssDecl('font-family', c.fontFamily))
    return {
      label: 'Typography',
      value: reference.length > 0 ? reference.join(' ') : typographyToken.tokenName,
      tokenName: typographyToken.tokenName,
      cssDeclaration: decls.join(' '),
      monospace: true,
    }
  }

  if (!c.fontFamily && !c.fontSize) return null
  const parts: string[] = []
  if (c.fontSize) parts.push(c.fontSize)
  if (c.fontWeight && c.fontWeight !== '400') parts.push(c.fontWeight)
  if (c.fontFamily) parts.push(shortFontFamily(c.fontFamily))
  const classes = collectMatched(tw, surfaced, 'font', 'text', 'line-height', 'font-size', 'font-family', 'font-weight')
  const decls: string[] = []
  if (c.fontSize) decls.push(cssDecl('font-size', c.fontSize))
  if (c.fontWeight && c.fontWeight !== '400') decls.push(cssDecl('font-weight', c.fontWeight))
  if (c.fontFamily) decls.push(cssDecl('font-family', c.fontFamily))
  if (c.lineHeight) decls.push(cssDecl('line-height', c.lineHeight))
  return {
    label: 'Font',
    value: parts.join(' · '),
    tailwindClasses: classes.length ? classes : undefined,
    cssDeclaration: decls.join(' '),
    monospace: true,
  }
}
