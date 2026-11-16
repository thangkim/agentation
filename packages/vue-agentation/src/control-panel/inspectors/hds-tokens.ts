// =============================================================================
// HDS Tokens — design-system token options for inspect panel properties
// =============================================================================
//
// Each editable property that has HDS tokens maps to a TokenSpec: the token
// classes to offer, the class family a new token replaces on the element, and
// the CSS properties the token sets.
//
// Token values are never hard-coded here. They are resolved by rendering a
// hidden probe element with the class and reading its computed style, so the
// panel always shows what the page actually renders (HDS ships v3-compiled CSS
// next to this app's v4 utilities; the probe sees the winner). Every class
// listed here is safelisted in assets/css/tailwind.css (@source inline) so the
// probe and the real class swap always have CSS to resolve against.
//

import { getStyleOf } from '../../utils/frame-pierce'
import { textColors, borderColors } from '@holistics/configs/tokens/tailwind.tokens.mjs'

export interface TokenSpec {
  /** Token classes offered in the dropdown, in display order */
  tokens: string[]
  /** Classes already on the element that a new token replaces */
  family: RegExp
  /** CSS properties the token sets — probed for values, applied inline */
  cssProps: string[]
  /** Properties compared when detecting which token the element already uses */
  matchProps?: string[]
}

// -----------------------------------------------------------------------------
// Token lists — keep in sync with the @source inline() safelist in tailwind.css
// -----------------------------------------------------------------------------

export const SPACING_STEPS = ['0', '0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '8', '10', '12', '16']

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
const RADIUS_STEPS = ['none', 'sm', '', 'md', 'lg', 'full']

const BORDER_WIDTH_PREFIX: Record<string, string> = {
  'border-width': 'border',
  'border-top-width': 'border-t',
  'border-right-width': 'border-r',
  'border-bottom-width': 'border-b',
  'border-left-width': 'border-l',
}
const BORDER_WIDTH_STEPS = ['0', '', '2', '4']

export const SHADOW_TOKENS = ['shadow-none', 'shadow-sm', 'shadow', 'shadow-md', 'shadow-lg', 'shadow-xl']

export const TEXT_STYLE_TOKENS = [
  'heading-hero', 'heading-page', 'heading-section',
  'title-sm', 'title-xs', 'title-2xs',
  'body-sm', 'body-xs',
  'description-xs', 'description-2xs',
  'link-xs', 'link-2xs',
  'data-title', 'data-number',
  'code-xs', 'code-2xs',
].map(name => `text-${name}`)

const RAW_TEXT_SIZES = ['2xs', 'xs', 'sm', 'base', 'lg', 'xl', '2xl']
const RAW_PALETTE = '(?:white|black|transparent|(?:blue|gray|green|red|orange|purple)-\\d+)'

// Light-theme semantic names only — the dark-* variants belong to dark mode.
const lightKeys = (map: Record<string, string>) => Object.keys(map).filter(key => !key.startsWith('dark-'))

export const TEXT_COLOR_TOKENS = lightKeys(textColors).map(key => `text-${key}`)
export const BORDER_COLOR_TOKENS = lightKeys(borderColors).map(key => `border-${key}`)

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const oneOf = (items: string[]) => items.map(escapeRe).join('|')

const withStep = (prefix: string, step: string) => (step ? `${prefix}-${step}` : prefix)

// -----------------------------------------------------------------------------
// Spec lookup
// -----------------------------------------------------------------------------

const SPECS: Record<string, TokenSpec> = {}

for (const [prop, prefix] of Object.entries(SPACING_PREFIX)) {
  const isMargin = prop.startsWith('margin')
  const steps = isMargin ? [...SPACING_STEPS, 'auto'] : SPACING_STEPS
  // Setting all sides replaces the axis and side classes too (p-4 replaces px-2, pt-1…).
  const familyPrefix = prefix === 'p' || prefix === 'm' ? `${prefix}[xytrbl]?` : prefix
  SPECS[prop] = {
    tokens: steps.map(step => `${prefix}-${step}`),
    family: new RegExp(`^${isMargin || ['top', 'right', 'bottom', 'left'].includes(prefix) ? '-?' : ''}${familyPrefix}-\\S+$`),
    cssProps: [prop],
  }
}

// Pseudo-properties for the "X & Y" padding and margin modes: one class sets both sides of an axis.
const AXIS_PREFIX: Record<string, { prefix: string; sides: [string, string] }> = {
  'padding-x': { prefix: 'px', sides: ['padding-left', 'padding-right'] },
  'padding-y': { prefix: 'py', sides: ['padding-top', 'padding-bottom'] },
  'margin-x': { prefix: 'mx', sides: ['margin-left', 'margin-right'] },
  'margin-y': { prefix: 'my', sides: ['margin-top', 'margin-bottom'] },
}

for (const [prop, { prefix, sides }] of Object.entries(AXIS_PREFIX)) {
  const steps = prop.startsWith('margin') ? [...SPACING_STEPS, 'auto'] : SPACING_STEPS
  SPECS[prop] = {
    tokens: steps.map(step => `${prefix}-${step}`),
    family: new RegExp(`^${prop.startsWith('margin') ? '-?' : ''}${prefix}-\\S+$`),
    cssProps: sides,
  }
}

for (const [prop, prefix] of Object.entries(RADIUS_PREFIX)) {
  SPECS[prop] = {
    tokens: RADIUS_STEPS.map(step => withStep(prefix, step)),
    family: prefix === 'rounded'
      ? /^rounded(?:-[a-z0-9]+)*$/
      : new RegExp(`^${prefix}(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|full))?$`),
    cssProps: [prop],
  }
}

for (const [prop, prefix] of Object.entries(BORDER_WIDTH_PREFIX)) {
  SPECS[prop] = {
    tokens: BORDER_WIDTH_STEPS.map(step => withStep(prefix, step)),
    family: prefix === 'border'
      ? /^border(?:-[xytrbl])?(?:-\d+)?$/
      : new RegExp(`^${prefix}(?:-\\d+)?$`),
    cssProps: [prop],
  }
}

SPECS['border-color'] = {
  tokens: BORDER_COLOR_TOKENS,
  family: new RegExp(`^border-(?:${oneOf(lightKeys(borderColors))}|light|${RAW_PALETTE})$`),
  cssProps: ['border-color'],
}

SPECS['color'] = {
  tokens: TEXT_COLOR_TOKENS,
  family: new RegExp(`^text-(?:${oneOf(lightKeys(textColors))}|${RAW_PALETTE})$`),
  cssProps: ['color'],
}

SPECS['box-shadow'] = {
  tokens: SHADOW_TOKENS,
  family: /^shadow(?:-(?:none|2xs|xs|sm|md|lg|xl|2xl|inner))?$/,
  cssProps: ['box-shadow'],
}

// Pseudo-property: one HDS text style sets size, line height and weight together.
SPECS['text-style'] = {
  tokens: TEXT_STYLE_TOKENS,
  family: new RegExp(`^text-(?:${oneOf(TEXT_STYLE_TOKENS.map(t => t.slice(5)))}|${oneOf(RAW_TEXT_SIZES)})$`),
  cssProps: ['font-size', 'line-height', 'font-weight', 'font-variant-numeric'],
  matchProps: ['font-size', 'line-height', 'font-weight'],
}

export function getTokenSpec(prop: string): TokenSpec | null {
  return SPECS[prop] ?? null
}

// -----------------------------------------------------------------------------
// Probe — resolve a token class to the values it renders
// -----------------------------------------------------------------------------

let probeHost: HTMLElement | null = null
const probeCache = new Map<string, Record<string, string>>()

function getProbeHost(): HTMLElement {
  if (probeHost && document.body.contains(probeHost)) return probeHost
  probeHost = document.createElement('div')
  probeHost.setAttribute('data-agentation-root', '')
  probeHost.setAttribute('aria-hidden', 'true')
  probeHost.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;'
  document.body.appendChild(probeHost)
  return probeHost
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

export function resolveToken(className: string, cssProps: string[]): Record<string, string> {
  const key = `${className}|${cssProps.join(',')}`
  const cached = probeCache.get(key)
  if (cached) return cached

  const probe = document.createElement('div')
  probe.className = className
  // Border widths only resolve when a border style is present.
  if (cssProps.some(p => p.startsWith('border') && p.endsWith('width'))) probe.style.borderStyle = 'solid'
  getProbeHost().appendChild(probe)
  const computed = getComputedStyle(probe)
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

/** The token the element currently renders, preferring a token class it already carries. */
export function findMatchingToken(element: HTMLElement, spec: TokenSpec): string | null {
  const props = spec.matchProps ?? spec.cssProps
  const computed = getStyleOf(element)
  const matches = (token: string) => {
    const values = resolveToken(token, props)
    return props.every(p => normalizeForMatch(p, values[p]) === normalizeForMatch(p, computed.getPropertyValue(p)))
  }
  const own = spec.tokens.find(token => element.classList.contains(token))
  if (own && matches(own)) return own
  return spec.tokens.find(token => token !== own && matches(token)) ?? null
}

// Tailwind v4 writes "no shadow" as a stack of transparent, zero-size layers.
const EMPTY_SHADOW = /^(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+$/

function normalizeForMatch(prop: string, value: string): string {
  if (prop === 'box-shadow' && EMPTY_SHADOW.test(value)) return 'none'
  return value
}

/** Short value hint shown next to a token in the dropdown. */
export function describeToken(className: string, spec: TokenSpec): string {
  const values = resolveToken(className, spec.cssProps)
  if (spec.matchProps) {
    const [size, lineHeight, weight] = spec.matchProps.map(p => values[p])
    return `${size} / ${lineHeight} · ${weight}`
  }
  const prop = spec.cssProps[0]
  const value = normalizeForMatch(prop, values[prop] ?? '')
  if (prop === 'box-shadow') return value === 'none' ? 'none' : ''
  return prop.endsWith('color') ? rgbToHex(value) : value
}

function rgbToHex(value: string): string {
  const m = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
  if (!m) return value
  const hex = [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('')
  return m[4] !== undefined && Number(m[4]) < 1 ? `#${hex} ${Math.round(Number(m[4]) * 100)}%` : `#${hex}`
}
