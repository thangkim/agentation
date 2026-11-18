// =============================================================================
// DesignSystem — the token vocabulary the inspect panel offers
// =============================================================================
//
// Agentation knows no design system. Each project says which utility classes
// are its tokens, and the panel offers exactly those. Values are never part of
// the descriptor: the panel reads them from the page by probing the class (see
// design-tokens.ts), so the dropdown shows what the page really renders.
//
// A group left out has no token dropdown: the property falls back to a plain
// control. A list that names classes the page does not define would be worse
// than no list, because picking one changes nothing.
//

/** A CSS custom property offered as a token, and what it resolves to in the document the system describes. */
export interface VariableToken {
  /** `--ink` */
  name: string
  /** Computed value per CSS property the token is offered for, e.g. `{ color: 'rgb(24, 20, 31)' }`. */
  values: Record<string, string>
}

/**
 * Tokens that are CSS variables instead of utility classes. A document whose
 * styling is plain CSS over custom properties (an anfra Data App) has no
 * `.text-title` to swap in; its design system is `--ink`, `--border`,
 * `--shadow-e1`. Picking one writes `color: var(--ink)` inline.
 */
export type VariableTokens = { [role in VariableRole]?: VariableToken[] }

/** The roles a CSS variable can play, from the properties a document's CSS uses it in. */
export const VARIABLE_ROLES = [
  'textColors',
  'borderColors',
  'fills',
  'shadows',
  'radii',
  'fontFamilies',
  'fontSizes',
  'fontWeights',
  'lineHeights',
  'letterSpacings',
] as const

export type VariableRole = typeof VARIABLE_ROLES[number]

/**
 * A text style given by its values instead of a class: `title` is 20px / 28px
 * at 600. Picking one writes the values inline. Comes from a published
 * descriptor's `typography`, or from the rules of a page's own CSS.
 */
export interface TypeStyle {
  /** `title`, or the selector of the rule it was read from (`h1`, `.kicker`) */
  name: string
  /** CSS property to the value written inline; always has `font-size` */
  values: Record<string, string>
}

export interface DesignSystem {
  /** Shown in diagnostics and written next to the tokens in handoff notes. */
  name: string
  /** Full class names that set size, line height and weight together, e.g. `text-title`. */
  textStyles?: string[]
  /** Full class names, e.g. `text-weak`. */
  textColors?: string[]
  /** Full class names, e.g. `border-strong`. */
  borderColors?: string[]
  /** Full class names, e.g. `shadow-e1`. */
  shadows?: string[]
  /** `rounded` suffixes in display order; an empty string is the bare `rounded`. */
  radii?: string[]
  /** Spacing steps for padding, margin, gap and inset utilities, e.g. `4`, `0.5`. */
  spacing?: string[]
  /** `border` width suffixes in display order; an empty string is the bare `border`. */
  borderWidths?: string[]
  /** Text styles that are values, not classes. Used where no class text style exists. */
  typeStyles?: TypeStyle[]
  /** Tokens that are CSS variables. Set by discovery (a page's own CSS, or a frame's agent); not part of a published descriptor. */
  variables?: VariableTokens
}

const CLASS_NAME = /^-?[a-z0-9][a-z0-9_.:/-]*$/i
const MAX_ITEMS = 500
const MAX_LENGTH = 80

const CLASS_GROUPS = ['textStyles', 'textColors', 'borderColors', 'shadows'] as const
const STEP_GROUPS = ['radii', 'spacing', 'borderWidths'] as const

function strings(value: unknown, pattern: RegExp, allowEmpty: boolean): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: string[] = []
  for (const item of value.slice(0, MAX_ITEMS)) {
    if (typeof item !== 'string' || item.length > MAX_LENGTH) continue
    if (item === '' ? allowEmpty : pattern.test(item)) out.push(item)
  }
  return out
}

/**
 * Reads a descriptor that came from outside the toolbar (a JSON file the page
 * links to). Anything that is not a plain class name is dropped; null when the
 * value is not a descriptor at all.
 */
export function parseDesignSystem(value: unknown): DesignSystem | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null
  const system: DesignSystem = { name: raw.name.trim().slice(0, 60) }
  for (const key of CLASS_GROUPS) {
    const list = strings(raw[key], CLASS_NAME, false)
    if (list?.length) system[key] = list
  }
  for (const key of STEP_GROUPS) {
    const list = strings(raw[key], /^[a-z0-9][a-z0-9.-]*$/i, true)
    if (list?.length) system[key] = list
  }
  const typeStyles = parseTypography(raw.typography)
  if (typeStyles.length) system.typeStyles = typeStyles
  return system
}

// The DESIGN.md `typography` keys a text style can set, and the CSS property each writes.
const TYPOGRAPHY_PROPS: Record<string, string> = {
  fontSize: 'font-size',
  lineHeight: 'line-height',
  fontWeight: 'font-weight',
  fontFamily: 'font-family',
  letterSpacing: 'letter-spacing',
}
const STYLE_NAME = /^[a-z0-9][a-z0-9 _.-]{0,39}$/i
// A single CSS value: nothing that could end the declaration or open a block.
const CSS_VALUE = /^[^;{}<>\\]{1,200}$/

/**
 * Reads a DESIGN.md-style `typography` map (`{ title: { fontSize: '20px', … } }`)
 * into text styles. A style without a font size is dropped; unknown keys are ignored.
 */
function parseTypography(value: unknown): TypeStyle[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const out: TypeStyle[] = []
  for (const [name, spec] of Object.entries(value as Record<string, unknown>).slice(0, MAX_ITEMS)) {
    if (!STYLE_NAME.test(name) || !spec || typeof spec !== 'object') continue
    const values: Record<string, string> = {}
    for (const [key, prop] of Object.entries(TYPOGRAPHY_PROPS)) {
      const raw = (spec as Record<string, unknown>)[key]
      const text = typeof raw === 'number' ? String(raw) : raw
      if (typeof text === 'string' && CSS_VALUE.test(text.trim())) values[prop] = text.trim()
    }
    if (values['font-size']) out.push({ name, values })
  }
  return out
}
