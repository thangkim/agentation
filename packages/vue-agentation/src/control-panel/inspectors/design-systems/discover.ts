// =============================================================================
// Discovery — the token vocabulary a page's own CSS defines
// =============================================================================
//
// With no design system registered, the panel offers the utility classes the
// page really ships, read from its stylesheets: a rule whose selector is one
// bare class (`.text-title`, `.rounded-xl`, `.p-0\.5`) is a token, and what the
// rule sets decides its group (`text-title` sets a font size, so it is a text
// style; `text-weak` sets only a colour). Variants (`hover:…`, `md:…`), arbitrary
// values (`p-[13px]`) and component classes (`.kpi`) never match a group.
//
// A stylesheet the page cannot read (another origin without CORS) contributes
// nothing, and a page that ships no such classes gets an empty vocabulary: no
// dropdown is better than a list of classes that change nothing.
//

import type { DesignSystem } from './types'

interface Scan {
  /** Every bare class with a rule, mapped to the properties its rules set. */
  classes: Map<string, Set<string>>
}

const SIMPLE_CLASS = /^\.((?:[a-zA-Z0-9_-]|\\.)+)$/
const ESCAPE = /\\([0-9a-fA-F]{1,6}\s?|.)/g

function unescapeClass(raw: string): string {
  return raw.replace(ESCAPE, (_, ch: string) =>
    /^[0-9a-fA-F]{1,6}\s?$/.test(ch) ? String.fromCodePoint(parseInt(ch, 16)) : ch,
  )
}

/** Stylesheets of the toolbar itself: its own classes are not the page's tokens. */
function isOwnSheet(sheet: CSSStyleSheet): boolean {
  const node = sheet.ownerNode as Element | null
  if (!node || typeof node.getAttribute !== 'function') return false
  if (node.id === 'agentation-extension-styles' || node.hasAttribute('data-agentation-root')) return true
  return (node.getAttribute('data-vite-dev-id') ?? '').includes('vue-agentation')
}

export function readRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules
  } catch {
    // Another origin without CORS: the page can use it, the toolbar cannot read it.
    return null
  }
}

export function sheetsOf(doc: Document): CSSStyleSheet[] {
  const sheets = Array.from(doc.styleSheets)
  const adopted = (doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets
  if (adopted?.length) sheets.push(...adopted)
  return sheets.filter(sheet => !isOwnSheet(sheet))
}

/** Changes when a stylesheet is added, removed or gains rules (dev servers inject CSS late). */
export function styleSignature(doc: Document): string {
  let rules = 0
  const sheets = sheetsOf(doc)
  for (const sheet of sheets) rules += readRules(sheet)?.length ?? 0
  return `${sheets.length}:${rules}`
}

function collect(rules: CSSRuleList, out: Map<string, Set<string>>, depth: number) {
  if (depth > 8) return
  for (const rule of Array.from(rules)) {
    const style = (rule as CSSStyleRule).style
    const selector = (rule as CSSStyleRule).selectorText
    if (style && typeof selector === 'string') {
      for (const part of selector.split(',')) {
        const match = part.trim().match(SIMPLE_CLASS)
        if (!match) continue
        const name = unescapeClass(match[1])
        let props = out.get(name)
        if (!props) out.set(name, (props = new Set()))
        for (let i = 0; i < style.length; i++) props.add(style[i])
      }
    }
    // @media, @supports and @layer blocks (Tailwind v4 puts utilities in @layer utilities).
    // Nested style rules are not looked into: their selectors depend on the parent.
    const nested = (rule as CSSGroupingRule).cssRules
    if (nested && !style) collect(nested, out, depth + 1)
  }
}

export function scanDocument(doc: Document): Scan {
  const classes = new Map<string, Set<string>>()
  for (const sheet of sheetsOf(doc)) {
    const rules = readRules(sheet)
    if (rules) collect(rules, classes, 0)
  }
  return { classes }
}

// -----------------------------------------------------------------------------
// Classification
// -----------------------------------------------------------------------------

// A token is a plain name: `p-0.5` is one, `text-[12px]` and `text-sm/6` are not.
const TOKEN_NAME = /^[a-zA-Z0-9_.-]+$/
const RADIUS_ORDER = ['none', 'xs', 'sm', '', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', 'pill', 'full']
const SPACING_CLASS = /^(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y)-(\d+(?:\.\d+)?)$/
const RADIUS_CLASS = /^rounded(?:-([a-z0-9]+))?$/
const BORDER_WIDTH_CLASS = /^border(?:-(\d+))?$/
const CORNERS = ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius']
const SIDE_WIDTHS = ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width']
const SIDE_COLORS = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color']

const has = (props: Set<string>, name: string) => props.has(name)
const hasAll = (props: Set<string>, names: string[]) => names.every(name => props.has(name))

function byRadiusOrder(a: string, b: string): number {
  const ia = RADIUS_ORDER.indexOf(a)
  const ib = RADIUS_ORDER.indexOf(b)
  return (ia < 0 ? RADIUS_ORDER.length : ia) - (ib < 0 ? RADIUS_ORDER.length : ib)
}

/** The vocabulary the scanned CSS defines. Groups the page has no classes for are left out. */
export function classify(scan: Scan, name = 'page'): DesignSystem {
  const textStyles: string[] = []
  const textColors: string[] = []
  const borderColors: string[] = []
  const shadows: string[] = []
  const radii = new Set<string>()
  const spacing = new Set<string>()
  const borderWidths = new Set<string>()

  for (const [cls, props] of scan.classes) {
    if (!TOKEN_NAME.test(cls)) continue
    if (cls.startsWith('text-')) {
      if (has(props, 'font-size')) textStyles.push(cls)
      else if (has(props, 'color')) textColors.push(cls)
      continue
    }
    if (cls.startsWith('shadow')) {
      if (has(props, 'box-shadow')) shadows.push(cls)
      continue
    }
    const radius = cls.match(RADIUS_CLASS)
    if (radius) {
      if (has(props, 'border-radius') || hasAll(props, CORNERS)) radii.add(radius[1] ?? '')
      continue
    }
    const width = cls.match(BORDER_WIDTH_CLASS)
    if (width) {
      if (has(props, 'border-width') || hasAll(props, SIDE_WIDTHS)) borderWidths.add(width[1] ?? '')
      continue
    }
    if (cls.startsWith('border-')) {
      const setsWidth = SIDE_WIDTHS.some(p => props.has(p)) || props.has('border-width')
      if (!setsWidth && (has(props, 'border-color') || hasAll(props, SIDE_COLORS))) borderColors.push(cls)
      continue
    }
    const step = cls.match(SPACING_CLASS)
    if (step) spacing.add(step[1])
  }

  const system: DesignSystem = { name }
  if (textStyles.length) system.textStyles = textStyles
  if (textColors.length) system.textColors = textColors
  if (borderColors.length) system.borderColors = borderColors
  if (shadows.length) system.shadows = shadows
  if (radii.size) system.radii = [...radii].sort(byRadiusOrder)
  if (spacing.size) system.spacing = [...spacing].sort((a, b) => parseFloat(a) - parseFloat(b))
  if (borderWidths.size) system.borderWidths = [...borderWidths].sort((a, b) => (parseFloat(a || '1') - parseFloat(b || '1')))
  return system
}

/** True when the scanned CSS defines at least `min` of `classes`. */
export function definesClasses(scan: Scan, classes: string[] | undefined, min: number): boolean {
  if (!classes) return false
  let count = 0
  for (const cls of classes) {
    if (scan.classes.has(cls) && ++count >= min) return true
  }
  return false
}
