// =============================================================================
// Design tokens — token options for inspect panel properties
// =============================================================================
//
// Each editable property that has tokens in the element's design system (see
// design-system.ts, decided per document) maps to a TokenSpec: the token classes to offer, the class
// family a new token replaces on the element, and the CSS properties the token
// sets.
//
// Token values are never hard-coded here. They are resolved by rendering a
// hidden probe element with the class and reading its computed style, so the
// panel always shows what the page actually renders (HDS ships v3-compiled CSS
// next to the prototypes app's v4 utilities; the probe sees the winner).
//
// An element in an iframe gets its own document's tokens first. Where that
// document has none for a property, the top page's design system stands in,
// but only its parts that carry their own values: tokens given by value, text
// styles given by value, and the page's CSS variables (offered as values, still
// named `var(--x)`). A class only works where the frame's CSS defines it, so
// class groups never cross. Each `var(--x)` in such a value is kept where the
// frame defines `--x`, replaced by the page's own value where only the page
// does, and the token is dropped where neither does, so every token offered
// renders in the frame. `getTokenField` says which document the tokens came
// from, or why there are none.
//

import { getStyleOf } from '../../utils/frame-pierce'
import { getRemoteDesignTokens, isRemoteDocument, type RemoteTokens } from '../../utils/remote-frame'
import { getDesignSystem, getRegisteredDesignSystem, onDesignSystemChange, type DesignSystem } from './design-system'
import type { TypeStyle, ValueRole, ValueToken, ValueTokens, VariableRole, VariableToken, VariableTokens } from './design-systems/types'

export interface TokenSpec {
  /** Token classes offered in the dropdown, in display order */
  tokens: string[]
  /** Classes already on the element that a new token replaces */
  family: RegExp
  /** CSS properties the token sets — probed for values, applied inline */
  cssProps: string[]
  /** Properties compared when detecting which token the element already uses */
  matchProps?: string[]
  /** Set when the tokens are CSS variables (`var(--ink)`): what each resolves to in the element's document. */
  variables?: Map<string, Record<string, string>>
  /**
   * Set when the tokens are named values rather than classes (a text style such
   * as `title`): the declarations each writes inline, one per `cssProps` entry
   * ('' clears a property the style leaves to the page).
   */
  writes?: Map<string, Record<string, string>>
}

/** A token that is a CSS variable reference rather than a utility class. */
export function isVariableToken(token: string): boolean {
  return token.startsWith('var(--')
}

// A variable token replaces no class: nothing matches.
const NO_CLASS = /(?!)/

function variableSpec(list: VariableToken[], cssProps: string[]): TokenSpec {
  const variables = new Map<string, Record<string, string>>()
  for (const { name, values } of list) variables.set(`var(${name})`, values)
  return { tokens: [...variables.keys()], family: NO_CLASS, cssProps, variables }
}

// What a value-based text style can set, and what decides that an element already uses it.
const TYPE_STYLE_PROPS = ['font-size', 'line-height', 'font-weight', 'font-family', 'letter-spacing']
const TYPE_STYLE_MATCH = ['font-size', 'line-height', 'font-weight']

function typeStyleSpec(styles: TypeStyle[]): TokenSpec {
  const writes = new Map<string, Record<string, string>>()
  for (const { name, values } of styles) {
    if (!writes.has(name)) writes.set(name, Object.fromEntries(TYPE_STYLE_PROPS.map(prop => [prop, values[prop] ?? ''])))
  }
  return { tokens: [...writes.keys()], family: NO_CLASS, cssProps: TYPE_STYLE_PROPS, matchProps: TYPE_STYLE_MATCH, writes }
}

// A value token (`on-surface`, `lg`) writes its one value on every property of the field.
function valueSpec(list: ValueToken[], cssProps: string[]): TokenSpec {
  const writes = new Map<string, Record<string, string>>()
  for (const { name, value } of list) {
    if (!writes.has(name)) writes.set(name, Object.fromEntries(cssProps.map(prop => [prop, value])))
  }
  return { tokens: [...writes.keys()], family: NO_CLASS, cssProps, writes }
}

/** The inline declarations applying `token` writes, when it is a named value rather than a class. */
export function tokenWrites(token: string, spec: TokenSpec): Record<string, string> | null {
  return spec.writes?.get(token) ?? null
}

// Variable roles that each map to one panel property.
const VARIABLE_PROPS: [VariableRole, string][] = [
  ['fills', 'background-color'],
  ['fontFamilies', 'font-family'],
  ['fontSizes', 'font-size'],
  ['fontWeights', 'font-weight'],
  ['lineHeights', 'line-height'],
  ['letterSpacings', 'letter-spacing'],
]

const SPACING_PREFIX: Record<string, string> = {
  'padding': 'p',
  'padding-top': 'pt',
  'padding-right': 'pr',
  'padding-bottom': 'pb',
  'padding-left': 'pl',
  'margin': 'm',
  'margin-top': 'mt',
  'margin-right': 'mr',
  'margin-bottom': 'mb',
  'margin-left': 'ml',
  'gap': 'gap',
  'top': 'top',
  'right': 'right',
  'bottom': 'bottom',
  'left': 'left',
}

const RADIUS_PREFIX: Record<string, string> = {
  'border-radius': 'rounded',
  'border-top-left-radius': 'rounded-tl',
  'border-top-right-radius': 'rounded-tr',
  'border-bottom-right-radius': 'rounded-br',
  'border-bottom-left-radius': 'rounded-bl',
}

const BORDER_WIDTH_PREFIX: Record<string, string> = {
  'border-width': 'border',
  'border-top-width': 'border-t',
  'border-right-width': 'border-r',
  'border-bottom-width': 'border-b',
  'border-left-width': 'border-l',
}

// Pseudo-properties for the "X & Y" padding and margin modes: one class sets both sides of an axis.
const AXIS_PREFIX: Record<string, { prefix: string; sides: [string, string] }> = {
  'padding-x': { prefix: 'px', sides: ['padding-left', 'padding-right'] },
  'padding-y': { prefix: 'py', sides: ['padding-top', 'padding-bottom'] },
  'margin-x': { prefix: 'mx', sides: ['margin-left', 'margin-right'] },
  'margin-y': { prefix: 'my', sides: ['margin-top', 'margin-bottom'] },
}

const RAW_TEXT_SIZES = ['2xs', 'xs', 'sm', 'base', 'lg', 'xl', '2xl']
const RAW_PALETTE = '(?:white|black|transparent|(?:blue|gray|green|red|orange|purple)-\\d+)'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const oneOf = (items: string[]) => items.map(escapeRe).join('|')

const withStep = (prefix: string, step: string) => (step ? `${prefix}-${step}` : prefix)

// -----------------------------------------------------------------------------
// Spec lookup
// -----------------------------------------------------------------------------

// How a role of CSS variables becomes a field: by reference where the document
// defines them, or as values when the page's variables stand in for a frame (below).
type VariableBuilder = (list: VariableToken[], cssProps: string[]) => TokenSpec

function buildSpecs(ds: DesignSystem, fromVariables: VariableBuilder = variableSpec): Record<string, TokenSpec> {
  const specs: Record<string, TokenSpec> = {}

  if (ds.spacing?.length) {
    for (const [prop, prefix] of Object.entries(SPACING_PREFIX)) {
      const isMargin = prop.startsWith('margin')
      const steps = isMargin ? [...ds.spacing, 'auto'] : ds.spacing
      const isInset = ['top', 'right', 'bottom', 'left'].includes(prefix)
      // Setting all sides replaces the axis and side classes too (p-4 replaces px-2, pt-1…).
      const familyPrefix = prefix === 'p' || prefix === 'm' ? `${prefix}[xytrbl]?` : prefix
      specs[prop] = {
        tokens: steps.map(step => `${prefix}-${step}`),
        family: new RegExp(`^${isMargin || isInset ? '-?' : ''}${familyPrefix}-\\S+$`),
        cssProps: [prop],
      }
    }
    for (const [prop, { prefix, sides }] of Object.entries(AXIS_PREFIX)) {
      const isMargin = prop.startsWith('margin')
      specs[prop] = {
        tokens: (isMargin ? [...ds.spacing, 'auto'] : ds.spacing).map(step => `${prefix}-${step}`),
        family: new RegExp(`^${isMargin ? '-?' : ''}${prefix}-\\S+$`),
        cssProps: sides,
      }
    }
  }

  if (ds.radii?.length) {
    for (const [prop, prefix] of Object.entries(RADIUS_PREFIX)) {
      specs[prop] = {
        tokens: ds.radii.map(step => withStep(prefix, step)),
        family: prefix === 'rounded'
          ? /^rounded(?:-[a-z0-9]+)*$/
          : new RegExp(`^${prefix}(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|full|pill))?$`),
        cssProps: [prop],
      }
    }
  }

  if (ds.borderWidths?.length) {
    for (const [prop, prefix] of Object.entries(BORDER_WIDTH_PREFIX)) {
      specs[prop] = {
        tokens: ds.borderWidths.map(step => withStep(prefix, step)),
        family: prefix === 'border'
          ? /^border(?:-[xytrbl])?(?:-\d+)?$/
          : new RegExp(`^${prefix}(?:-\\d+)?$`),
        cssProps: [prop],
      }
    }
  }

  if (ds.borderColors?.length) {
    specs['border-color'] = {
      tokens: ds.borderColors,
      family: new RegExp(`^(?:${oneOf(ds.borderColors)}|border-light|border-${RAW_PALETTE})$`),
      cssProps: ['border-color'],
    }
  }

  if (ds.textColors?.length) {
    specs['color'] = {
      tokens: ds.textColors,
      family: new RegExp(`^(?:${oneOf(ds.textColors)}|text-${RAW_PALETTE})$`),
      cssProps: ['color'],
    }
  }

  if (ds.shadows?.length) {
    specs['box-shadow'] = {
      tokens: ds.shadows,
      family: /^shadow(?:-[a-z0-9]+)?$/,
      cssProps: ['box-shadow'],
    }
  }

  // Tokens given by value (a published DESIGN.md map) fill the properties no class group covers.
  const values = ds.values
  if (values?.textColors?.length) specs['color'] ??= valueSpec(values.textColors, ['color'])
  if (values?.fills?.length) specs['background-color'] ??= valueSpec(values.fills, ['background-color'])
  if (values?.borderColors?.length) specs['border-color'] ??= valueSpec(values.borderColors, ['border-color'])
  if (values?.shadows?.length) specs['box-shadow'] ??= valueSpec(values.shadows, ['box-shadow'])
  if (values?.radii?.length) {
    for (const prop of Object.keys(RADIUS_PREFIX)) specs[prop] ??= valueSpec(values.radii, [prop])
  }
  if (values?.borderWidths?.length) {
    for (const prop of Object.keys(BORDER_WIDTH_PREFIX)) specs[prop] ??= valueSpec(values.borderWidths, [prop])
  }
  if (values?.spacing?.length) {
    for (const prop of Object.keys(SPACING_PREFIX)) specs[prop] ??= valueSpec(values.spacing, [prop])
    for (const [prop, { sides }] of Object.entries(AXIS_PREFIX)) specs[prop] ??= valueSpec(values.spacing, sides)
  }

  // CSS-variable tokens fill the properties no class or value group covers.
  const vars = ds.variables
  if (vars?.textColors?.length) specs['color'] ??= fromVariables(vars.textColors, ['color'])
  if (vars?.borderColors?.length) specs['border-color'] ??= fromVariables(vars.borderColors, ['border-color'])
  if (vars?.shadows?.length) specs['box-shadow'] ??= fromVariables(vars.shadows, ['box-shadow'])
  if (vars?.radii?.length) {
    for (const prop of Object.keys(RADIUS_PREFIX)) specs[prop] ??= fromVariables(vars.radii, [prop])
  }
  for (const [role, prop] of VARIABLE_PROPS) {
    const list = vars?.[role]
    if (list?.length) specs[prop] ??= fromVariables(list, [prop])
  }

  // Pseudo-property: one text style sets size, line height and weight together.
  if (ds.textStyles?.length) {
    specs['text-style'] = {
      tokens: ds.textStyles,
      family: new RegExp(`^(?:${oneOf(ds.textStyles)}|text-(?:${oneOf(RAW_TEXT_SIZES)}))$`),
      cssProps: ['font-size', 'line-height', 'font-weight', 'font-variant-numeric'],
      matchProps: ['font-size', 'line-height', 'font-weight'],
    }
  }
  // Text styles given by values (a published `typography`, or the page's own CSS rules) where no class style exists.
  if (ds.typeStyles?.length) specs['text-style'] ??= typeStyleSpec(ds.typeStyles)

  return specs
}

const specCache = new WeakMap<DesignSystem, Record<string, TokenSpec>>()

function specsOf(ds: DesignSystem): Record<string, TokenSpec> {
  let specs = specCache.get(ds)
  if (!specs) {
    specs = buildSpecs(ds)
    specCache.set(ds, specs)
  }
  return specs
}

export interface TokenField {
  /** The tokens to offer, or null when there is nothing that would render in this document */
  spec: TokenSpec | null
  /**
   * 'document': the element's own document's system. 'page': the top page's system,
   * adapted so each token renders in the element's document. null when spec is null.
   */
  source: 'document' | 'page' | null
  /** Name of the registered design system the tokens come from (e.g. 'anfra'); set when source is 'page' and the page registered one */
  system?: string
  /** Set when spec is null: one short sentence for the UI, e.g. "anfra defines no border width tokens." */
  reason?: string
}

/** Panel properties whose field is always a token field, even with nothing to offer. */
export const TOKEN_FIELDS: ReadonlySet<string> = new Set([
  'text-style',
  'color',
  'background-color',
  'border-color',
  ...Object.keys(BORDER_WIDTH_PREFIX),
  ...Object.keys(RADIUS_PREFIX),
  'box-shadow',
  ...Object.keys(SPACING_PREFIX).filter(prop => prop.startsWith('padding') || prop.startsWith('margin') || prop === 'gap'),
  ...Object.keys(AXIS_PREFIX),
])

/**
 * The tokens for `prop` on elements of `doc`, and where they come from. The
 * element's own document wins; an iframe without tokens for the property falls
 * back to what of the top page's system renders inside it.
 */
export function getTokenField(prop: string, doc: Document = document): TokenField {
  const own = getDesignSystem(doc)
  const spec = own ? specsOf(own)[prop] : undefined
  if (spec) return { spec, source: 'document' }
  const role = roleName(prop)
  if (doc === document) {
    const registered = getRegisteredDesignSystem()
    return none(registered ? `${registered.name} defines no ${role} tokens.` : `No ${role} tokens in this page's CSS.`)
  }
  const remote = isRemoteDocument(doc)
  const tokens = remote ? getRemoteDesignTokens(doc) : null
  if (remote && !tokens) return none('Waiting for the frame to report its tokens.')
  const page = getDesignSystem(document)
  if (!page) return none(`Neither this frame nor the page has ${role} tokens.`)
  const fallback = portableSpecs(doc, page, tokens ?? own)[prop]
  // A discovered system has no name of its own (it is called 'page'), so only a registered one is named.
  if (fallback) return { spec: fallback, source: 'page', ...(getRegisteredDesignSystem() ? { system: page.name } : {}) }
  // The page has tokens for the role, but none of them would render in the frame.
  if (specsOf(page)[prop]) {
    const owner = getRegisteredDesignSystem() ? `${page.name}'s` : "the page's"
    return none(`None of ${owner} ${role} tokens work in this frame.`)
  }
  return none(`Neither this frame nor the page has ${role} tokens.`)
}

function none(reason: string): TokenField {
  return { spec: null, source: null, reason }
}

/** What a property's tokens are called in a reason: `radius`, `text color`, `spacing`. */
function roleName(prop: string): string {
  if (prop === 'text-style') return 'text style'
  if (prop === 'color') return 'text color'
  if (prop === 'background-color') return 'fill'
  if (prop === 'box-shadow') return 'shadow'
  if (prop.endsWith('-radius')) return 'radius'
  if (prop.startsWith('border') && prop.endsWith('-width')) return 'border width'
  if (prop.startsWith('border') && prop.endsWith('-color')) return 'border color'
  if (prop in SPACING_PREFIX || prop in AXIS_PREFIX) return 'spacing'
  return prop.replace(/-/g, ' ')
}

/** The token spec for `prop` on elements of `doc` (see `getTokenField`), or null when there is nothing to offer. */
export function getTokenSpec(prop: string, doc: Document = document): TokenSpec | null {
  return getTokenField(prop, doc).spec
}

// -----------------------------------------------------------------------------
// The page's tokens inside a frame
// -----------------------------------------------------------------------------

// A reference without a fallback; `var(--x, 4px)` renders anywhere as it is.
const VAR_REF = /var\(\s*(--[a-zA-Z0-9_-]+)\s*\)/g
// A value the page resolved can itself hold references (not in Chrome, which substitutes them).
const MAX_VAR_DEPTH = 4
// The page's values follow its theme, so the adapted tokens are checked again after this long.
const PORTABLE_RECHECK_MS = 1000

interface Portable {
  page: DesignSystem
  /** What the frame's own definitions were read from: its agent's report, or its discovered system */
  key: unknown
  checkedAt: number
  signature: string
  specs: Record<string, TokenSpec>
}

let portableCache = new WeakMap<Document, Portable>()
onDesignSystemChange(() => { portableCache = new WeakMap() })

function portableSpecs(doc: Document, page: DesignSystem, key: unknown): Record<string, TokenSpec> {
  const now = Date.now()
  const cached = portableCache.get(doc)
  if (cached && cached.page === page && cached.key === key && now - cached.checkedAt < PORTABLE_RECHECK_MS) return cached.specs
  const specs = buildPortableSpecs(page, definedIn(doc))
  // Unchanged values keep the same specs, so the panel does not probe its options again.
  const signature = specSignature(specs)
  if (cached && cached.page === page && cached.key === key && cached.signature === signature) {
    cached.checkedAt = now
    return cached.specs
  }
  portableCache.set(doc, { page, key, checkedAt: now, signature, specs })
  return specs
}

function specSignature(specs: Record<string, TokenSpec>): string {
  return JSON.stringify(Object.entries(specs).map(([prop, spec]) => [prop, [...(spec.writes ?? [])]]))
}

/** Whether `doc` defines a custom property: on its root for a real document, in its agent's report for a mirror. */
function definedIn(doc: Document): (name: string) => boolean {
  if (isRemoteDocument(doc)) {
    const vars = getRemoteDesignTokens(doc)?.vars ?? {}
    return name => !!vars[name]
  }
  const root = doc.defaultView?.getComputedStyle(doc.documentElement)
  return name => !!root?.getPropertyValue(name).trim()
}

/**
 * The top page's portable tokens, written so each renders in a document that
 * defines the custom properties `defines` accepts: value tokens, text styles
 * given by value, and the page's CSS variables as values named `var(--x)`.
 */
function buildPortableSpecs(page: DesignSystem, defines: (name: string) => boolean): Record<string, TokenSpec> {
  const pageRoot = getComputedStyle(document.documentElement)
  const adapt = (value: string, depth = 0): string | null => {
    let renders = true
    const out = value.replace(VAR_REF, (ref, name: string) => {
      if (defines(name)) return ref
      const literal = pageRoot.getPropertyValue(name).trim()
      const resolved = !literal ? null : depth < MAX_VAR_DEPTH && literal.includes('var(') ? adapt(literal, depth + 1) : literal
      if (resolved === null) renders = false
      return resolved ?? ref
    })
    return renders ? out : null
  }

  const system: DesignSystem = { name: page.name }
  if (page.values) {
    const values: ValueTokens = {}
    for (const role of Object.keys(page.values) as ValueRole[]) {
      const list: ValueToken[] = []
      for (const { name, value } of page.values[role] ?? []) {
        const adapted = adapt(value)
        if (adapted !== null) list.push({ name, value: adapted })
      }
      if (list.length) values[role] = list
    }
    if (Object.keys(values).length) system.values = values
  }

  // A text style renders only if every one of its values does.
  const typeStyles: TypeStyle[] = []
  for (const style of page.typeStyles ?? []) {
    const values: Record<string, string> = {}
    for (const [prop, value] of Object.entries(style.values)) {
      const adapted = adapt(value)
      if (adapted === null) break
      values[prop] = adapted
    }
    if (Object.keys(values).length === Object.keys(style.values).length) typeStyles.push({ name: style.name, values })
  }
  if (typeStyles.length) system.typeStyles = typeStyles

  const variableValues = new Map<string, string>()
  if (page.variables) {
    const variables: VariableTokens = {}
    for (const role of Object.keys(page.variables) as VariableRole[]) {
      const list = (page.variables[role] ?? []).filter(({ name }) => {
        const adapted = variableValues.get(name) ?? adapt(`var(${name})`)
        if (adapted !== null) variableValues.set(name, adapted)
        return adapted !== null
      })
      if (list.length) variables[role] = list
    }
    if (Object.keys(variables).length) system.variables = variables
  }

  return buildSpecs(system, (list, cssProps) =>
    valueSpec(list.map(({ name }) => ({ name: `var(${name})`, value: variableValues.get(name)! })), cssProps))
}

// -----------------------------------------------------------------------------
// Probe — resolve a token class to the values it renders
// -----------------------------------------------------------------------------

// The probe runs in the element's own document, so a same-origin iframe's CSS is the one that answers.
const probeHosts = new WeakMap<Document, HTMLElement>()
let probeCaches = new WeakMap<Document, Map<string, Record<string, string>>>()
onDesignSystemChange(() => { probeCaches = new WeakMap() })

function getProbeHost(doc: Document): HTMLElement {
  const existing = probeHosts.get(doc)
  if (existing && doc.body?.contains(existing)) return existing
  const host = doc.createElement('div')
  host.setAttribute('data-agentation-root', '')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;'
  ;(doc.body ?? doc.documentElement).appendChild(host)
  probeHosts.set(doc, host)
  return host
}

// -----------------------------------------------------------------------------
// Fallback — Tailwind's default scale, for pages that don't ship the class
// -----------------------------------------------------------------------------
//
// The probe only sees a token when the page's own CSS defines the class. On a
// site that isn't built with these utilities (any live website) the probe reads
// 0px, so a swap would pin nothing and the edit would not show. The scale is
// fixed in Tailwind, so the value can be derived from the class name instead.

const SPACING_CLASS = /^(-?)(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|top|right|bottom|left)-(\d+(?:\.\d+)?)$/
const RADIUS_VALUES: Record<string, string> = {
  'none': '0px', 'sm': '2px', '': '4px', 'md': '6px', 'lg': '8px', 'full': '9999px',
}
const RADIUS_CLASS = /^rounded(?:-(?:tl|tr|br|bl))?(?:-(none|sm|md|lg|full))?$/
const BORDER_WIDTH_CLASS = /^border(?:-[xytrbl])?(?:-(\d+))?$/

function fallbackValue(className: string): string | null {
  const spacing = className.match(SPACING_CLASS)
  if (spacing) return `${spacing[1]}${parseFloat(spacing[2]) * 4}px`
  const radius = className.match(RADIUS_CLASS)
  if (radius) return RADIUS_VALUES[radius[1] ?? '']
  const border = className.match(BORDER_WIDTH_CLASS)
  if (border) return `${border[1] ?? 1}px`
  return null
}

function isMissing(prop: string, probed: string | undefined, expected: string): boolean {
  if (!probed) return true
  // A solid border with no width class renders the browser's `medium` (3px)
  if (prop.startsWith('border') && prop.endsWith('width') && (probed === '3px' || probed === 'medium')) return true
  return parseFloat(probed) === 0 && parseFloat(expected) !== 0
}

/** What a variable token resolves to in `doc`, as the document computed it; empty when it does not know the token. */
function variableValues(token: string, cssProps: string[], doc: Document): Record<string, string> {
  const reported = getTokenSpec(cssProps[0], doc)?.variables?.get(token) ?? {}
  const values: Record<string, string> = {}
  for (const prop of cssProps) values[prop] = reported[prop] ?? ''
  return values
}

/** What a set of inline declarations renders as in `doc`, read from a probe that carries them. */
function inlineValues(writes: Record<string, string>, cssProps: string[], doc: Document): Record<string, string> {
  let probeCache = probeCaches.get(doc)
  if (!probeCache) probeCaches.set(doc, (probeCache = new Map()))
  const key = `inline:${JSON.stringify(writes)}|${cssProps.join(',')}`
  const cached = probeCache.get(key)
  if (cached) return cached
  const probe = doc.createElement('div')
  for (const [prop, value] of Object.entries(writes)) if (value) probe.style.setProperty(prop, value)
  getProbeHost(doc).appendChild(probe)
  const computed = (doc.defaultView ?? window).getComputedStyle(probe)
  const values: Record<string, string> = {}
  for (const prop of cssProps) values[prop] = computed.getPropertyValue(prop)
  probe.remove()
  probeCache.set(key, values)
  return values
}

/**
 * What `token` of `spec` renders as in `doc`: its class probed, its variable looked up, or its declarations probed.
 * A mirror document has no browsing context to probe in, so its declarations are probed in the page instead,
 * with each of the frame's variables replaced by the value its agent reported.
 */
function tokenValues(token: string, spec: TokenSpec, cssProps: string[], doc: Document): Record<string, string> {
  const writes = tokenWrites(token, spec)
  if (!writes) return resolveToken(token, cssProps, doc)
  if (!isRemoteDocument(doc)) return inlineValues(writes, cssProps, doc)
  const vars = getRemoteDesignTokens(doc)?.vars ?? {}
  const inPage = Object.fromEntries(Object.entries(writes).map(([prop, value]) => [prop, withFrameValues(value, vars)]))
  return inlineValues(inPage, cssProps, document)
}

/** `value` with each `var(--x)` the frame reported replaced by what it resolves to there. */
function withFrameValues(value: string, vars: NonNullable<RemoteTokens['vars']>, depth = 0): string {
  if (depth > MAX_VAR_DEPTH || !value.includes('var(')) return value
  return value.replace(VAR_REF, (ref, name: string) => (vars[name] ? withFrameValues(vars[name], vars, depth + 1) : ref))
}

export function resolveToken(className: string, cssProps: string[], doc: Document = document): Record<string, string> {
  if (isVariableToken(className)) return variableValues(className, cssProps, doc)
  let probeCache = probeCaches.get(doc)
  if (!probeCache) probeCaches.set(doc, (probeCache = new Map()))
  const key = `${className}|${cssProps.join(',')}`
  const cached = probeCache.get(key)
  if (cached) return cached

  const probe = doc.createElement('div')
  probe.className = className
  // Border widths only resolve when a border style is present.
  if (cssProps.some(p => p.startsWith('border') && p.endsWith('width'))) probe.style.borderStyle = 'solid'
  getProbeHost(doc).appendChild(probe)
  const computed = (doc.defaultView ?? window).getComputedStyle(probe)
  const values: Record<string, string> = {}
  for (const prop of cssProps) values[prop] = computed.getPropertyValue(prop)
  probe.remove()

  const expected = fallbackValue(className)
  if (expected !== null) {
    for (const prop of cssProps) {
      if (isMissing(prop, values[prop], expected)) values[prop] = expected
    }
  }

  probeCache.set(key, values)
  return values
}

/**
 * The token the element currently renders, preferring a token class it already
 * carries, then `preferred` (the token last picked for it) among tokens that render
 * the same (`form-gap` and `sheet-padding` are both 24px).
 */
export function findMatchingToken(element: HTMLElement, spec: TokenSpec, preferred?: string | null): string | null {
  const props = spec.matchProps ?? spec.cssProps
  const computed = getStyleOf(element)
  const doc = element.ownerDocument
  const matchesOn = (token: string, list: string[]) => {
    const values = tokenValues(token, spec, list, doc)
    return list.every(p => normalizeForMatch(p, values[p]) === normalizeForMatch(p, computed.getPropertyValue(p)))
  }
  const own = spec.writes ? undefined : spec.tokens.find(token => element.classList.contains(token))
  if (own && matchesOn(own, props)) return own
  const candidates = spec.tokens.filter(token => token !== own && matchesOn(token, props))
  if (preferred && candidates.includes(preferred)) return preferred
  // Two value styles of the same size (caption and mono-label) differ by what else they write.
  // The one that matches on the most of what it writes wins.
  if (spec.writes && candidates.length > 1) {
    let best: string | null = null
    let bestCount = -1
    for (const token of candidates) {
      const writes = tokenWrites(token, spec)!
      const written = Object.keys(writes).filter(p => writes[p])
      if (written.length > bestCount && matchesOn(token, written)) {
        best = token
        bestCount = written.length
      }
    }
    if (best) return best
  }
  return candidates[0] ?? null
}

// Tailwind v4 writes "no shadow" as a stack of transparent, zero-size layers.
const EMPTY_SHADOW = /^(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+$/

function normalizeForMatch(prop: string, value: string): string {
  if (prop === 'box-shadow' && EMPTY_SHADOW.test(value)) return 'none'
  return value
}

/** Short value hint shown next to a token in the dropdown. */
export function describeToken(className: string, spec: TokenSpec, doc: Document = document): string {
  const values = tokenValues(className, spec, spec.cssProps, doc)
  if (spec.matchProps) {
    const [size, lineHeight, weight] = spec.matchProps.map(p => values[p])
    const hint = `${size} / ${lineHeight} · ${weight}`
    // Value styles of one size can differ only by family (caption, mono-label).
    return tokenWrites(className, spec)?.['font-family'] ? `${hint} · ${firstFamily(values['font-family'] ?? '')}` : hint
  }
  const prop = spec.cssProps[0]
  const value = normalizeForMatch(prop, values[prop] ?? '')
  if (prop === 'box-shadow') return value === 'none' ? 'none' : ''
  // A font stack is long; its first family is the one that names the token.
  if (prop === 'font-family') return firstFamily(value)
  return prop.endsWith('color') ? rgbToHex(value) : value
}

function firstFamily(stack: string): string {
  return stack.split(',')[0].trim().replace(/^(["'])(.*)\1$/, '$2')
}

function rgbToHex(value: string): string {
  const m = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
  if (!m) return value
  const hex = [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('')
  return m[4] !== undefined && Number(m[4]) < 1 ? `#${hex} ${Math.round(Number(m[4]) * 100)}%` : `#${hex}`
}
