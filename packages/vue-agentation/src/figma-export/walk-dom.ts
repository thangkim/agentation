// =============================================================================
// Figma export — DOM walker
//
// Walks the DOM subtree under a root element and produces a FigmaExportNode
// tree. Reads getComputedStyle exactly once per element and yields every 100
// nodes via requestAnimationFrame to keep the main thread responsive.
//
// Sealing rule: when findRegisteredMapping returns a MappingHint, the node
// gets mapping set and children is left empty — no recursion into that subtree.
//
// Infrastructure denylist: any element inside data-agentation-root, -shield,
// -context-menu, -feedback-toolbar, _core/ marker elements is skipped.
// =============================================================================

import type { FigmaExportNode, ComputedStyles, BoxSides, TokenRef, MappingHint, TextSegment, TextLine, TextLineItem } from './types'
import { FIGMA_EXPORT_LIMITS } from './limits'
import { findRegisteredMapping, findSlotContentMappings, HDS_COMPONENT_MAP, BUTTON_TYPE_VALUES, TAG_THEME_VALUES } from './hds-component-map'
import { HDS_ICON_LIBRARY } from './hds-icon-library'
import { HDS_ICON_NAME_ALIASES } from './hds-icon-name-aliases'
import { detectComponentChain, type ComponentChainEntry } from '../handoff/component-detection'
import { recognizeSemanticTokens, recognizeDivideTokens } from '../handoff/design-system-context'
import { TAILWIND_TO_FIGMA_TOKEN_NAME } from './tailwind-to-figma-token-name'
import {
  buildVarIndex,
  lookupAuthoredVars,
  varNameToTokenName,
  type VarIndex,
  type AuthoredVarProperty,
} from './cssom-var-index'
import { scrubSvgForFigma } from './svg-scrubber'
import { flattenSvgForCapture } from './flatten-svg'

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type WalkOptions = {
  /** When true, capture direct text node content (PII gate). Default false. */
  includeTextContent?: boolean
  /**
   * When true, capture inline SVG markup. Same PII boundary as textContent.
   * Default false.
   */
  includeSvgSource?: boolean
  /** Override node counter (shared state for multi-root export). Internal. */
  _counter?: { count: number }
  /**
   * CSSOM `var(--color-*)` index, built once at the start of a walk. Reused
   * across the recursion so per-element lookups don't re-scan stylesheets.
   * Internal — populated by walkDom / walkMultipleRoots.
   */
  _varIndex?: VarIndex
  /**
   * Maps every walked source Element → its emitted FigmaExportNode. Populated
   * in walkNode for every visited element, queried at slot-content capture
   * sites so a slot vnode rooted deep inside the component's chrome (e.g. an
   * HModal body `<p>` nested inside HDS's body wrapper) can be matched back
   * to the FigmaExportNode that was walked at depth N. Internal — initialized
   * by walkDom / walkMultipleRoots and threaded through the recursion.
   */
  _elNodeMap?: WeakMap<Element, FigmaExportNode>
}

export type WalkResult =
  | { ok: true; root: FigmaExportNode; nodeCount: number }
  | { ok: false; reason: string; nodeCount: number }

// ---------------------------------------------------------------------------
// Infrastructure denylist
// ---------------------------------------------------------------------------

const DENYLIST_ATTRS = [
  '[data-agentation-root]',
  '[data-agentation-shield]',
  '[data-agentation-context-menu]',
  '[data-feedback-toolbar]',
  '[data-annotation-marker]',
  '[data-annotation-popup]',
  '[data-control-panel]',
  '[data-control-panel-dropdown]',
]

function isDenylisted(el: Element): boolean {
  for (const attr of DENYLIST_ATTRS) {
    if (el.closest(attr)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Style extraction — getComputedStyle called exactly once per element
// ---------------------------------------------------------------------------

function pxVal(raw: string): number {
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

/**
 * Parse a min/max sizing constraint into an absolute pixel number, or
 * undefined when there's no usable constraint. Figma's minWidth/maxWidth/
 * minHeight/maxHeight are absolute pixels, so we drop the CSS no-constraint
 * keywords (`none`, `auto`), percentage/viewport units (not representable as a
 * fixed bound), and non-positive values (`0px` min is the default; `0` max is
 * degenerate).
 */
function pxConstraint(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  if (raw === 'none' || raw === 'auto') return undefined
  // getComputedStyle leaves %, vw/vh, and other relative units unresolved for
  // min/max-* — parseFloat would silently treat '50%' as 50px.
  if (/[%]|v[wh]|fit-content|max-content|min-content/.test(raw)) return undefined
  const n = parseFloat(raw)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return n
}

// Resolve a CSS length string against a base dimension. Handles px and %.
// Returns null when the value is `auto`, empty, or unparseable so callers
// branch (stretch-by-insets, fall back to measurement, etc.).
function resolveLengthOrPercent(value: string | undefined, base: number): number | null {
  if (!value || value === 'auto') return null
  if (value.endsWith('%')) {
    const pct = parseFloat(value)
    if (Number.isNaN(pct)) return null
    return (pct / 100) * base
  }
  const px = pxVal(value)
  return Number.isFinite(px) ? px : null
}

function resolveTranslateAxis(value: string, base: number): number {
  if (value.endsWith('%')) {
    const pct = parseFloat(value)
    return Number.isNaN(pct) ? 0 : (pct / 100) * base
  }
  const px = pxVal(value)
  return Number.isFinite(px) ? px : 0
}

// Parse CSS `transform` for translate offsets only. Returns (tx, ty) in px,
// resolving percent values against the element's OWN width/height per CSS
// spec. rotate/scale/skew/matrix-without-translate are out of scope here.
function parseTranslateForRect(
  transform: string | undefined,
  elementWidth: number,
  elementHeight: number,
): { tx: number; ty: number } {
  if (!transform || transform === 'none') return { tx: 0, ty: 0 }
  let tx = 0
  let ty = 0
  const matrix = transform.match(/^matrix(3d)?\(([^)]+)\)/)
  if (matrix) {
    const parts = matrix[2]!.split(',').map((s) => parseFloat(s.trim()))
    if (matrix[1]) {
      if (parts.length >= 14) { tx = parts[12]!; ty = parts[13]! }
    } else if (parts.length >= 6) {
      tx = parts[4]!; ty = parts[5]!
    }
    return { tx: Number.isFinite(tx) ? tx : 0, ty: Number.isFinite(ty) ? ty : 0 }
  }
  const re = /translate(X|Y)?\(([^)]+)\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(transform)) !== null) {
    const axis = m[1]
    const args = m[2]!.split(',').map((s) => s.trim())
    if (axis === 'X') {
      tx += resolveTranslateAxis(args[0]!, elementWidth)
    } else if (axis === 'Y') {
      ty += resolveTranslateAxis(args[0]!, elementHeight)
    } else {
      tx += resolveTranslateAxis(args[0]!, elementWidth)
      if (args.length > 1) ty += resolveTranslateAxis(args[1]!, elementHeight)
    }
  }
  return { tx, ty }
}

// Strip translate*() and matrix*() components from a CSS transform string,
// keeping any remaining rotate / scale / skew. Returns undefined when
// nothing remains. matrix(a,b,c,d,tx,ty) bakes translate into the matrix —
// no surgical removal possible, so we drop the entire matrix call.
function stripTranslateFromTransform(transform: string | undefined): string | undefined {
  if (!transform || transform === 'none') return undefined
  if (/^matrix(3d)?\(/.test(transform)) return undefined
  const stripped = transform
    .replace(/translate(X|Y)?\([^)]+\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return stripped.length === 0 ? undefined : stripped
}

/**
 * Normalize CSS color for comparison — browsers return various formats
 * (rgb(), rgba(), hex, named) so we need consistent comparison. Rounds
 * channel values to avoid floating-point precision issues.
 *
 * Modern browsers return space-separated format: `rgb(0 128 0)`
 * Older browsers return comma-separated: `rgb(0, 128, 0)`
 * Both must be handled.
 */
function normalizeColorForComparison(color: string): string {
  const trimmed = color.trim().toLowerCase()
  // Extract rgb/rgba channels — handle both comma and space separators
  // Modern: rgb(0 128 0) or rgb(0 128 0 / 0.5)
  // Legacy: rgb(0, 128, 0) or rgba(0, 128, 0, 0.5)
  const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/)
  if (rgbMatch) {
    const r = Math.round(parseFloat(rgbMatch[1]!))
    const g = Math.round(parseFloat(rgbMatch[2]!))
    const b = Math.round(parseFloat(rgbMatch[3]!))
    const a = rgbMatch[4] ? Math.round(parseFloat(rgbMatch[4]!) * 100) / 100 : 1
    return `${r},${g},${b},${a}`
  }
  return trimmed
}

// ---------------------------------------------------------------------------
// Modern-color normalization for CSS strings with embedded <color>
//
// `getComputedStyle` resolves standalone color properties (color,
// background-color, border-color, …) to rgb/rgba, but the CSS Color 4 spec
// preserves the authored color notation when a <color> is embedded inside a
// function value — box-shadow, filter: drop-shadow(), background-image
// gradients, mask/border-image gradients, etc. Our downstream parsers only
// handle rgb/hsl/hex/named colors, so an `oklch(...)` or `color(display-p3 …)`
// in any of those strings silently falls back to opaque black.
//
// Hand the color back to the browser via canvas.fillStyle: the setter accepts
// any CSS color value and the getter serializes it as rgb/rgba/hex — exactly
// what the parsers want, and the browser owns the colorimetry instead of us
// reimplementing OKLab → sRGB by hand.
// ---------------------------------------------------------------------------

// Color functions whose computed-value serialization is NOT pre-resolved to
// rgb/rgba. The pattern locates them inside arbitrary CSS strings (gradient
// interiors, shadow layers, drop-shadow arguments).
const MODERN_COLOR_FN_RE =
  /\b(?:oklch|oklab|lab|lch|hwb|color(?:-mix)?)\(/gi

let __colorProbe: HTMLElement | null | undefined
function getColorProbe(): HTMLElement | null {
  if (__colorProbe !== undefined) return __colorProbe
  if (typeof document === 'undefined' || !document.documentElement) {
    __colorProbe = null
    return null
  }
  try {
    const probe = document.createElement('div')
    // Off-screen, no layout impact, no interaction. Must be attached to the
    // document for getComputedStyle to fully resolve.
    probe.style.cssText =
      'position:fixed;top:-9999px;left:-9999px;width:0;height:0;visibility:hidden;pointer-events:none;'
    document.documentElement.appendChild(probe)
    __colorProbe = probe
  } catch {
    __colorProbe = null
  }
  return __colorProbe ?? null
}

/**
 * Hand a single CSS `<color>` token to the browser and read back the
 * normalized rgb/rgba string. Uses a hidden probe element + `getComputedStyle`
 * rather than canvas.fillStyle because `getComputedStyle(...).color` is spec'd
 * to ALWAYS serialize as rgb/rgba — canvas implementations in some Chromium
 * versions either reject modern color syntax or serialize the getter back in
 * the same color space (e.g. returning `oklch(...)` verbatim), which would
 * leave the downstream parser still unable to read it.
 *
 * Returns the input verbatim when the browser rejects the color (style.color
 * setter is a no-op for invalid values, leaving the property empty).
 */
function resolveCssColorViaBrowser(color: string): string {
  const probe = getColorProbe()
  if (!probe) return color
  // Reset first so a rejected setter doesn't leak the previous value.
  probe.style.color = ''
  try {
    probe.style.color = color
  } catch {
    return color
  }
  if (!probe.style.color) return color
  const resolved = window.getComputedStyle(probe).color
  return resolved || color
}

/**
 * Replace every modern-color function (oklch/oklab/lab/lch/hwb/color/
 * color-mix) inside `value` with its browser-resolved rgb/rgba form. Other
 * tokens (rgb/rgba/hsl/hex/named, numeric lengths, keywords like `inset`)
 * are left untouched. Handles nested parens (color-mix can contain other
 * color functions).
 */
export function normalizeCssColors(value: string | undefined): string | undefined {
  if (!value) return value
  if (!MODERN_COLOR_FN_RE.test(value)) return value
  // Reset lastIndex since the shared regex is /g and we tested above.
  MODERN_COLOR_FN_RE.lastIndex = 0

  let out = ''
  let cursor = 0
  while (cursor < value.length) {
    MODERN_COLOR_FN_RE.lastIndex = cursor
    const found = MODERN_COLOR_FN_RE.exec(value)
    if (!found) {
      out += value.slice(cursor)
      break
    }
    // Append text between cursor and match start.
    out += value.slice(cursor, found.index)
    // Find the matching close paren for this function call, honouring nesting.
    const fnStart = found.index
    let depth = 0
    let scan = fnStart
    for (; scan < value.length; scan++) {
      const ch = value[scan]
      if (ch === '(') depth++
      else if (ch === ')') {
        depth--
        if (depth === 0) {
          scan++
          break
        }
      }
    }
    const colorToken = value.slice(fnStart, scan)
    out += resolveCssColorViaBrowser(colorToken)
    cursor = scan
  }
  return out
}

function sides4(
  s: CSSStyleDeclaration,
  top: string,
  right: string,
  bottom: string,
  left: string,
): BoxSides<number> {
  return {
    top: pxVal(s.getPropertyValue(top)),
    right: pxVal(s.getPropertyValue(right)),
    bottom: pxVal(s.getPropertyValue(bottom)),
    left: pxVal(s.getPropertyValue(left)),
  }
}

/**
 * Element subtypes the walker handles uniformly. Was previously HTMLElement
 * only, which silently dropped inline SVG (decorative icons, glyphs, charts)
 * from any cloned subtree — `<span><svg /></span>` walked as a span with no
 * children because `instanceof HTMLElement` is false for SVG. Widening to
 * cover SVGElement lets the walker capture the SVG as a node, then
 * `svgSource` carries the inline XML and `figma.createNodeFromSvg` renders
 * the vectors on the destination. The helpers below only touch
 * Element/HTMLOrSVGElement-shared properties (classList, dataset, tagName,
 * computed styles), so widening is safe.
 */
type Walkable = HTMLElement | SVGElement

function extractComputedStyles(_el: Walkable, styles: CSSStyleDeclaration): ComputedStyles {
  return extractComputedStylesFromDeclaration(styles)
}

/**
 * Element-agnostic variant — works off a CSSStyleDeclaration directly so it
 * can be reused for pseudo-element styles obtained via
 * `getComputedStyle(parent, '::before')`. The element-only call above is
 * preserved for call-site readability (the walker passes `el` around for
 * unrelated reasons) and forwards here.
 */
function extractComputedStylesFromDeclaration(styles: CSSStyleDeclaration): ComputedStyles {
  const display = styles.display
  const lineHeightRaw = styles.lineHeight
  const lineHeight: ComputedStyles['lineHeight'] =
    lineHeightRaw === 'normal' ? 'normal' : pxVal(lineHeightRaw)

  const zIndexRaw = styles.zIndex
  const zIndex = zIndexRaw && zIndexRaw !== 'auto' ? parseInt(zIndexRaw, 10) : undefined

  const transformRaw = styles.transform
  const transform = transformRaw && transformRaw !== 'none' ? transformRaw : undefined

  const bgImage = styles.backgroundImage
  // Same normalization story as box-shadow: gradients (linear-gradient,
  // radial-gradient, conic-gradient) keep authored oklch/oklab/lab/lch/color()
  // tokens inside their stop list, and the downstream gradient parser can't
  // read those. Round-trip through the browser.
  const backgroundImage = bgImage && bgImage !== 'none' ? normalizeCssColors(bgImage) : undefined

  // Background positioning / sizing / repeat — captured only when non-default
  // so unrelated elements don't carry extra payload. The plugin maps these
  // to Figma's per-paint `scaleMode` + `imageTransform` for url() IMAGE fills
  // (gradient paints don't consume them — Figma fits gradients to bbox).
  const bgPositionRaw = styles.backgroundPosition
  const backgroundPosition = backgroundImage && bgPositionRaw && bgPositionRaw !== '0% 0%'
    ? bgPositionRaw
    : undefined
  const bgSizeRaw = styles.backgroundSize
  const backgroundSize = backgroundImage && bgSizeRaw && bgSizeRaw !== 'auto'
    ? bgSizeRaw
    : undefined
  const bgRepeatRaw = styles.backgroundRepeat
  const backgroundRepeat = backgroundImage && bgRepeatRaw && bgRepeatRaw !== 'repeat'
    ? bgRepeatRaw
    : undefined

  // filter: drop-shadow(...) embeds a <color> the same way box-shadow does.
  const filterRaw = styles.filter
  const filter = filterRaw && filterRaw !== 'none' ? normalizeCssColors(filterRaw) : undefined

  const backdropRaw = styles.backdropFilter
  const backdropFilter = backdropRaw && backdropRaw !== 'none' ? normalizeCssColors(backdropRaw) : undefined

  // CSS Color 4: `getComputedStyle` resolves standalone color properties to
  // rgb, but PRESERVES the authored color notation when a <color> is embedded
  // inside a function value — box-shadow, drop-shadow, gradients. See
  // `normalizeCssColors` above for the rationale and the canvas.fillStyle
  // round-trip we use to defer colorimetry to the browser.
  const boxShadowRaw = normalizeCssColors(styles.boxShadow)

  // Flex-specific props apply only to flex/inline-flex.
  const isFlex = display === 'flex' || display === 'inline-flex'
  // gap/rowGap/columnGap also apply to CSS Grid — capture them whenever the
  // container is a layout root (flex OR grid), not flex-only.
  const isGrid = display === 'grid' || display === 'inline-grid'
  const isLayoutRoot = isFlex || isGrid

  return {
    display,
    position: styles.position,
    ...(isFlex && {
      flexDirection: styles.flexDirection || undefined,
      justifyContent: styles.justifyContent || undefined,
      alignItems: styles.alignItems || undefined,
      alignContent: styles.alignContent || undefined,
      flexWrap: styles.flexWrap || undefined,
    }),
    ...(isLayoutRoot && {
      gap: pxVal(styles.gap) || undefined,
      rowGap: pxVal(styles.rowGap) || undefined,
      columnGap: pxVal(styles.columnGap) || undefined,
    }),
    // flex-grow/shrink are child properties — capture on any element so the
    // layout engine can detect spacer divs (flex-grow > 0) that break geometry
    // reconciliation and should trigger CSS-driven flex fallback.
    ...(parseFloat(styles.flexGrow) > 0 && { flexGrow: parseFloat(styles.flexGrow) }),
    ...(parseFloat(styles.flexShrink) !== 1 && { flexShrink: parseFloat(styles.flexShrink) }),
    // align-self override on this element (relevant when an ancestor is
    // flex). Captured only when non-default; the plugin's instance
    // layout-fit heuristic consumes `'stretch'` to flip the counter axis
    // to FILL.
    ...(styles.alignSelf && styles.alignSelf !== 'auto' && { alignSelf: styles.alignSelf }),
    padding: sides4(styles, 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'),
    margin: sides4(styles, 'margin-top', 'margin-right', 'margin-bottom', 'margin-left'),
    border: {
      width: sides4(
        styles,
        'border-top-width',
        'border-right-width',
        'border-bottom-width',
        'border-left-width',
      ),
      color: styles.borderColor,
      style: styles.borderStyle,
    },
    borderRadius: {
      tl: pxVal(styles.borderTopLeftRadius),
      tr: pxVal(styles.borderTopRightRadius),
      br: pxVal(styles.borderBottomRightRadius),
      bl: pxVal(styles.borderBottomLeftRadius),
    },
    backgroundColor: styles.backgroundColor,
    ...(backgroundImage && { backgroundImage }),
    ...(backgroundPosition && { backgroundPosition }),
    ...(backgroundSize && { backgroundSize }),
    ...(backgroundRepeat && { backgroundRepeat }),
    color: styles.color,
    fontFamily: styles.fontFamily,
    fontSize: pxVal(styles.fontSize),
    fontWeight: pxVal(styles.fontWeight) || 400,
    lineHeight,
    letterSpacing: pxVal(styles.letterSpacing),
    textAlign: styles.textAlign,
    textTransform: styles.textTransform,
    textDecoration: styles.textDecoration,
    opacity: parseFloat(styles.opacity) || 1,
    boxShadow: boxShadowRaw || 'none',
    ...(filter && { filter }),
    ...(backdropFilter && { backdropFilter }),
    overflow: styles.overflow,
    ...(transform && { transform }),
    ...(zIndex !== undefined && !isNaN(zIndex) && { zIndex }),
    // Min/max sizing constraints — captured only when they resolve to an
    // absolute pixel bound (see pxConstraint). Applied as Figma's native
    // minWidth/maxWidth/minHeight/maxHeight so resizable auto-layout frames
    // honour the CSS clamp instead of freezing at the captured pixel size.
    ...(pxConstraint(styles.minWidth) !== undefined && { minWidth: pxConstraint(styles.minWidth) }),
    ...(pxConstraint(styles.maxWidth) !== undefined && { maxWidth: pxConstraint(styles.maxWidth) }),
    ...(pxConstraint(styles.minHeight) !== undefined && { minHeight: pxConstraint(styles.minHeight) }),
    ...(pxConstraint(styles.maxHeight) !== undefined && { maxHeight: pxConstraint(styles.maxHeight) }),
  }
}

// ---------------------------------------------------------------------------
// Text content — direct text nodes only (no descendent element text)
// ---------------------------------------------------------------------------

function extractDirectText(el: Element): string | undefined {
  const parts: string[] = []
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent ?? '').trim()
      if (t) parts.push(t)
    }
  }
  const result = parts.join(' ').trim()
  if (!result) return undefined
  if (result.length > FIGMA_EXPORT_LIMITS.textMax) {
    return result.slice(0, FIGMA_EXPORT_LIMITS.textMax - 1) + '…'
  }
  return result
}

// ---------------------------------------------------------------------------
// SVG fetch with same-origin proxy fallback
// ---------------------------------------------------------------------------

async function fetchSvgWithFallback(src: string): Promise<string | null> {
  // Direct fetch first — fastest path, no proxy hop, works when the CDN
  // returns Access-Control-Allow-Origin.
  try {
    const direct = await fetch(src)
    if (direct.ok) {
      const text = await direct.text()
      if (/<svg[\s>]/i.test(text.slice(0, 2048))) {
        console.info(`[figma-export] inlined SVG ${src} via direct fetch (${text.length} bytes)`)
        return text
      }
    }
  } catch { /* CORS / network — fall through */ }

  // Proxy fallback — Nuxt server route at /api/figma-svg-proxy refetches
  // server-side and returns the XML with permissive CORS. Same-origin, so
  // no CORS dance needed from the browser.
  try {
    const proxyUrl = `/api/figma-svg-proxy?url=${encodeURIComponent(src)}`
    const viaProxy = await fetch(proxyUrl)
    if (viaProxy.ok) {
      const text = await viaProxy.text()
      if (/<svg[\s>]/i.test(text.slice(0, 2048))) {
        console.info(`[figma-export] inlined SVG ${src} via proxy (${text.length} bytes)`)
        return text
      }
      console.warn(`[figma-export] proxy returned non-SVG body for ${src}`)
    } else {
      console.warn(`[figma-export] proxy returned ${viaProxy.status} for ${src}`)
    }
  } catch (err) {
    console.warn(`[figma-export] proxy fetch errored for ${src}:`, err)
  }

  return null
}

// ---------------------------------------------------------------------------
// Token detection
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Component mapping resolution
//
// Two enrichments on top of the raw `detectComponent` + `findRegisteredMapping`
// pair:
//
// 1. **Slot text injection.** `<HButton>Save</HButton>` carries the label as
//    slot content, not a `label` prop. The default-slot text is detected and
//    spliced into whichever vueProp the registry's first `text` mapping
//    expects (e.g. HButton's `label`). Without this, slot-style usage renders
//    with empty Figma text slots.
//
// 2. **Ancestor climb for unmapped leaves.** Many HDS wrappers expose a sub-
//    component as the leaf Vue component for a shared DOM root (HSelectTrigger
//    inside HSelect, HSelectOptionLabel inside HSelect's value display, etc.).
//    The sub-component isn't registered, but its parent is. The walker climbs
//    the Vue ancestor chain on the same el and tries each named ancestor with
//    the leaf's props — usually those props line up enough for the registry
//    to produce at least a partial mapping.
// ---------------------------------------------------------------------------

type ResolvedComponent = {
  name: string
  props: Record<string, unknown>
  mapping: MappingHint | undefined
  /** Vue instance that produced this resolution — used for ancestor dedup. */
  instance?: unknown
}

// Return the set of OUTERMOST DOM elements that the user's default slot
// content renders to, for a given HDS component instance (HModal, HDrawer,
// HCollapsibleSection, HPopover, …).
//
// Why we DON'T call `instance.slots.default()`:
//   Compiled slot functions create FRESH vnodes on every call. Those vnodes
//   have never been patched, so `vnode.el` is `undefined` — which is why an
//   earlier attempt at this fix produced an empty Figma slot in real
//   prototypes (the unit tests pre-set `.el` on mock vnodes and so passed
//   despite the live behaviour being broken).
//
// Why we walk `instance.subTree`:
//   `subTree` is the PATCHED render output. Every vnode in it has `.el` set
//   to the actual DOM node Vue mounted. Among those vnodes, the ones the
//   USER authored (slot content) are distinguished by `vnode.ctx` — Vue 3
//   sets `vnode.ctx` to the rendering instance that called `h()`. For HDS-
//   internal vnodes that's HModal/HModalImpl/etc. For slot content vnodes
//   that's the CONSUMER (the user's page component or whatever wrote
//   `<HModal>…</HModal>`).
//
// Algorithm:
//   1. Walk `instance.subTree` and gather every component instance reachable
//      via `vnode.component`. That's the HDS-internal chain.
//   2. Walk `instance.subTree` again. For each vnode whose `.el` is an
//      Element AND whose `ctx` is OUTSIDE the internal set, treat it as a
//      slot root — capture and stop descending (its subtree is part of the
//      slot payload, not a separate slot root).
//   3. For component vnodes whose `.el` is a Comment anchor (fragment-rooted
//      slot content like `<HCard>…</HCard>`), drill into `vnode.component
//      .subTree` to find the real root element.
function getDefaultSlotEls(instance: unknown): Set<Element> {
  const out = new Set<Element>()
  const inst = instance as { subTree?: unknown } | null
  if (!inst?.subTree) return out

  const internal = new Set<unknown>()
  internal.add(instance)
  collectInternalInstances(inst.subTree, internal)

  walkSubTreeForSlotEls(inst.subTree, instance, internal, out)
  return out
}

/** Collect every HDS-internal component instance (HModal → HModalImpl →
 *  HDismissibleLayer → …) reachable from this component's subTree. Vnodes
 *  authored by these instances are NOT slot content. */
function collectInternalInstances(vn: unknown, set: Set<unknown>): void {
  if (!vn || typeof vn !== 'object') return
  const node = vn as {
    component?: { subTree?: unknown } | null
    children?: unknown
    ssContent?: unknown
    ssFallback?: unknown
  }
  if (node.component) {
    set.add(node.component)
    if (node.component.subTree) collectInternalInstances(node.component.subTree, set)
  }
  // Suspense — both branches are part of the internal render output.
  if (node.ssContent) collectInternalInstances(node.ssContent, set)
  if (node.ssFallback) collectInternalInstances(node.ssFallback, set)
  if (Array.isArray(node.children)) {
    for (const c of node.children) collectInternalInstances(c, set)
  }
}

function walkSubTreeForSlotEls(
  vn: unknown,
  ownerInstance: unknown,
  internal: Set<unknown>,
  out: Set<Element>,
): void {
  if (!vn || typeof vn !== 'object') return
  const node = vn as {
    el?: unknown
    ctx?: unknown
    component?: { subTree?: unknown } | null
    children?: unknown
    ssContent?: unknown
    ssFallback?: unknown
  }

  // Slot content vnode? — `.ctx` is set to the rendering instance that called
  // `h()`. When that ctx is OUTSIDE the HDS-internal chain we just collected,
  // this vnode was authored by the consumer (user code), so it's slot content.
  // The ownerInstance check guards against the rootInstance.subTree's own
  // root vnode, which has ctx === ownerInstance.parent on Teleport-rooted
  // components and would otherwise match — but its DOM child IS the rendered
  // body wrapper, not slot content.
  if (
    node.ctx != null &&
    node.ctx !== ownerInstance &&
    !internal.has(node.ctx)
  ) {
    // Element vnode → capture directly.
    if (node.el instanceof Element) {
      out.add(node.el)
      return
    }
    // Component vnode whose `.el` is a Comment anchor (fragment-rooted) —
    // drill into its subTree to find the rendered root element.
    if (node.component?.subTree) {
      const drilled = findFirstEl(node.component.subTree)
      if (drilled) out.add(drilled)
      return
    }
    // Fragment vnode containing slot children — recurse into children but
    // keep treating them as potential slot roots (each child is its own root).
    if (Array.isArray(node.children)) {
      for (const c of node.children) {
        walkSubTreeForSlotEls(c, ownerInstance, internal, out)
      }
    }
    return
  }

  // Suspense / Teleport / component vnode — drill into its render output to
  // find slot content deeper inside.
  if (node.ssContent) {
    walkSubTreeForSlotEls(node.ssContent, ownerInstance, internal, out)
    return
  }
  if (node.component?.subTree) {
    walkSubTreeForSlotEls(node.component.subTree, ownerInstance, internal, out)
    return
  }
  // Element / Fragment with children — recurse.
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      walkSubTreeForSlotEls(c, ownerInstance, internal, out)
    }
  }
}

/** Drill an arbitrary vnode tree for the first `.el` that's a real Element
 *  (skips Comment anchors and Text nodes). Used when a slot vnode's own `.el`
 *  is a Comment because the slot rendered a fragment-rooted component. */
function findFirstEl(vn: unknown): Element | null {
  if (!vn || typeof vn !== 'object') return null
  const node = vn as {
    el?: unknown
    component?: { subTree?: unknown } | null
    children?: unknown
  }
  if (node.el instanceof Element) return node.el
  if (node.component?.subTree) return findFirstEl(node.component.subTree)
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      const found = findFirstEl(c)
      if (found) return found
    }
  }
  return null
}

/**
 * Plain text authored into a named slot, read straight off the slot vnodes'
 * string children. Mirrors `extractDefaultSlotText` (handoff/component-
 * detection) — it deliberately avoids `.el`, which is null on a freshly-
 * invoked slot function (see `getDefaultSlotEls`'s note), so this survives the
 * re-invocation we need at export time. Inline element children (e.g. a link
 * `<button>`) contribute no text here; the returned string is therefore a
 * stable *substring* of the rendered element's full textContent — enough to
 * locate that element in the already-walked subtree.
 */
function extractNamedSlotPlainText(instance: unknown, slotName: string): string {
  const slots = (instance as { slots?: Record<string, unknown> } | null)?.slots
  const fn = slots?.[slotName]
  if (typeof fn !== 'function') return ''
  let vnodes: unknown
  try {
    vnodes = (fn as () => unknown)()
  } catch {
    return ''
  }
  const parts: string[] = []
  collectVNodeText(vnodes, parts)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

function collectVNodeText(vn: unknown, parts: string[]): void {
  if (Array.isArray(vn)) {
    for (const c of vn) collectVNodeText(c, parts)
    return
  }
  if (!vn || typeof vn !== 'object') return
  const node = vn as { children?: unknown }
  if (typeof node.children === 'string') {
    const t = node.children.trim()
    if (t) parts.push(t)
    return
  }
  if (Array.isArray(node.children)) collectVNodeText(node.children, parts)
}

/**
 * Find the captured node in `root`'s subtree whose OWN text content (direct
 * text or richText, not a descendant's) contains `needle`. Container nodes
 * (which carry element children, not own text) never match, so this resolves
 * to the leaf paragraph that rendered the slot — not an ancestor wrapper.
 */
function findOwnTextNode(root: FigmaExportNode, needle: string): FigmaExportNode | undefined {
  const segs = collectNodeTextSegments(root)
  if (segs) {
    const joined = segs.map(s => s.text).join('').replace(/\s+/g, ' ').trim()
    if (joined.includes(needle)) return root
  }
  for (const child of root.children) {
    const found = findOwnTextNode(child, needle)
    if (found) return found
  }
  return undefined
}

/**
 * Pull a flat TextSegment[] from a captured node so it can be threaded into a
 * TEXT cpd's bound TextNode with per-range styling. Prefers the node's
 * richText (path A `segments` directly; path B `lines` flattened to their
 * text runs, dropping inline non-text items which a TEXT node can't host).
 * Falls back to a single segment synthesised from the node's own text +
 * computed style when no richText is present.
 */
function collectNodeTextSegments(node: FigmaExportNode | undefined): TextSegment[] | undefined {
  if (!node) return undefined
  const rt = node.richText
  if (rt) {
    if (rt.kind === 'segments') return rt.segments
    if (rt.kind === 'lines') {
      const segs: TextSegment[] = []
      for (const line of rt.lines) {
        for (const item of line.items) {
          if (item.kind === 'text') segs.push(...item.segments)
        }
      }
      return segs.length > 0 ? segs : undefined
    }
  }
  if (typeof node.text === 'string' && node.text.length > 0) {
    return [{ text: node.text, computed: node.computed, tokens: node.tokens }]
  }
  return undefined
}

/**
 * Attach a rich-text slot override to the mapped node's nested Header instance.
 * Reuses an existing Header NestedOverride (e.g. the one carrying the title's
 * `↳ Label`) so a single setProperties batch + restyle covers the header.
 */
function attachHeaderRichTextOverride(
  node: FigmaExportNode,
  figmaSlot: string,
  segments: TextSegment[],
): void {
  const mapping = node.mapping
  if (!mapping) return
  const nested = (mapping.nestedOverrides = mapping.nestedOverrides ?? [])
  let header = nested.find(n => n.layerName === 'Header' && n.index === undefined)
  if (!header) {
    header = { layerName: 'Header' }
    nested.push(header)
  }
  header.slotOverrides = header.slotOverrides ?? {}
  header.slotOverrides[figmaSlot] = { type: 'rich-text', segments: structuredClone(segments) }
}

// Shared Figma component key for the Menu Container (HSelectOptions /
// HDropdownOptions / HDropdown all map to the same master). Used for two
// targeted fixes:
//   1. Token suppression — the HDS internal template carries `border-gray-300`
//      / `shadow-md` on this wrapper; the Figma master already provides them
//      via semantic bindings, so emitting them as overrides only swaps a
//      semantic for a primitive of the same color.
//   2. Slot-content fallback — these components render their rows from a Vue
//      prop (`options[]`), not from user-authored default-slot vnodes, so the
//      ctx-filtered slot walk in `getDefaultSlotEls` returns empty. We
//      instead collect rendered per-row components from the walked subtree.
const MENU_CONTAINER_FIGMA_KEY = '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce'

// Popper-like masters whose authored width is a placeholder — the live
// instance sizes to its anchor or content (HPopover matches `anchor` /
// `matchAnchorSize`; Menu Container matches the Select/Dropdown trigger).
// For these, emit `instanceSize.w` from the captured rect AND drop leaked
// chrome tokens, so the Figma master's semantic border / shadow bindings
// stay intact instead of being painted over with primitive equivalents.
const POPPER_FIGMA_KEYS: ReadonlySet<string> = new Set([
  MENU_CONTAINER_FIGMA_KEY,
  '6dca7afb107a75ba4563dd24e4f0e56d0ab1133e', // HPopover
])

// Masters where the published intrinsic width is a placeholder that should be
// replaced with the captured browser width. Unlike POPPER_FIGMA_KEYS this set
// only triggers the `instanceSize.w` rewrite — no token suppression. HTabs
// fits this profile: the Tabs/Horizontal master is authored at varying widths
// per `No. Tabs` variant, and Tabs/Vertical is fixed at 248px regardless of
// content, but in real prototypes the developer sets the container width via
// CSS (flex layouts, dashboards, settings panels) — that captured rect should
// override the master's baked dim.
const CAPTURE_WIDTH_FIGMA_KEYS: ReadonlySet<string> = new Set([
  'f4feb4b9fc5a19b22fe5465c6af9192e28fe3cb3', // Tabs / Horizontal
  'b3cfeb3cf061d06df5bdcf512814b16a0c2b4adf', // Tabs / Vertical
])

const MENU_ROW_VUE_NAMES = new Set([
  'HSelectOption',
  'HDropdownOptionDefault',
  'HDropdownOptionGroup',
  'HDropdownOptionDivider',
])

function collectMenuRowDescendants(
  parent: FigmaExportNode,
  out: FigmaExportNode[],
): void {
  for (const child of parent.children) {
    if (child.vueComponent && MENU_ROW_VUE_NAMES.has(child.vueComponent.name)) {
      out.push(child)
      continue
    }
    collectMenuRowDescendants(child, out)
  }
}

function enrichPropsWithSlotText(
  entry: ComponentChainEntry,
  el?: Walkable,
): Record<string, unknown> {
  const props: Record<string, unknown> = { ...entry.props }

  // Default-slot text fallback for components whose label is passed via slot
  // instead of a prop (e.g. `<HButton>Save</HButton>`).
  if (entry.slotText) {
    // Component-specific default-slot synthetics — capture before the generic
    // "first text mapping" fallback so the right registry row gets the value.
    // HShortcut emits _shortcutText for the outer Shortcut TEXT cpd.
    // HHeroBanner has NO `description` Vue prop; default-slot text drives
    // both hasDescription? gate and ↳ Description TEXT via _descriptionText.
    if (entry.name === 'HShortcut') {
      if (props._shortcutText === undefined) props._shortcutText = entry.slotText
    } else if (entry.name === 'HHeroBanner') {
      if (props._descriptionText === undefined) props._descriptionText = entry.slotText
    } else {
      const registryEntry = HDS_COMPONENT_MAP.find(
        e => e.vueName === entry.name && e.mappingMode === 'full',
      )
      if (registryEntry) {
        const textMapping = registryEntry.propMap.find(m => m.kind === 'text')
        if (textMapping && props[textMapping.vueProp] === undefined) {
          props[textMapping.vueProp] = entry.slotText
        }
      }
    }
  }

  // HSelect: derive the selected option's label so the Figma `Value` slot
  // shows the user-facing text (and `State` flips to `Selected`) instead of
  // sitting at the default placeholder. The registry consumes this via a
  // synthetic `_resolvedValue` prop.
  if (entry.name === 'HSelect') {
    const modelValue = props.modelValue
    const options = props.options
    if (modelValue !== undefined && Array.isArray(options)) {
      const match = options.find(
        (o): o is { value: unknown; label?: unknown } =>
          !!o && typeof o === 'object' && 'value' in (o as object) &&
          (o as { value: unknown }).value === modelValue,
      )
      if (match && typeof match.label === 'string') {
        props._resolvedValue = match.label
      }
    }
  }

  // TreeNode: unpack the `node` prop object into top-level synthetic props the
  // registry's variant/text/boolean-presence entries consume. Also reads the
  // row's DOM `data-state` attribute for the State variant. Without this hook
  // the registry resolves but emits empty overrides.
  if (entry.name === 'TreeNode') {
    enrichTreeNodeProps(props, el, entry.instance)
  }

  // HField: `necessityIndicator` is a tri-state enum (`'asterisk' | 'never' |
  // undefined`) but the Figma Form Field's nested Title Text instance only
  // exposes a BOOLEAN `Required?` toggle. `isPresent` would treat both
  // `'asterisk'` and `'never'` as truthy, flipping the asterisk on in both
  // cases. Synthesise `_hasAsterisk` so the registry's nested-boolean-presence
  // entry only flips when the user explicitly opted in.
  if (entry.name === 'HField') {
    props._hasAsterisk = props.necessityIndicator === 'asterisk'
  }

  // Phase 5 Task 5.2 — registry-declared synthetic compute. Each component's
  // `syntheticProps` map in hds-component-map.ts declares the `_<prop>` keys
  // it expects; the walker derives them here from `entry.props`, the captured
  // DOM, or the resolved slot vnodes. Pure prop-derivation lives in this
  // function; DOM/slot/parent-propagation synthetics live alongside.
  applyPropDerivedSynthetics(entry.name, props, entry.instance)
  applyDomDerivedSynthetics(entry.name, props, el)
  applySlotDerivedSynthetics(entry.name, props, entry.instance)
  applyParentPropagationSynthetics(entry.name, props, entry.instance, el)

  return props
}

/**
 * Walk Vue's `instance.parent` chain until we find an ancestor whose
 * component name matches one of `names`. Returns the matched ancestor's
 * instance, or undefined when none is reachable.
 */
function findParentInstance(
  instance: unknown,
  names: ReadonlySet<string>,
): { props?: Record<string, unknown>; vnode?: { props?: Record<string, unknown> } } | undefined {
  let current = (instance as { parent?: unknown } | null)?.parent
  let depth = 0
  while (current && depth < 24) {
    const type = (current as { type?: { __name?: string; name?: string } }).type
    const n = type?.__name ?? type?.name
    if (n && names.has(n)) {
      return current as { props?: Record<string, unknown>; vnode?: { props?: Record<string, unknown> } }
    }
    current = (current as { parent?: unknown }).parent
    depth++
  }
  return undefined
}

const HSELECT_PARENT_NAMES: ReadonlySet<string> = new Set(['HSelect'])
const HDROPDOWN_PARENT_NAMES: ReadonlySet<string> = new Set(['HDropdown', 'HDropdownOptions'])
const HTREE_PARENT_NAMES: ReadonlySet<string> = new Set(['HTree', 'Tree'])

/**
 * Phase 5 Task 5.2 — synthetic props that depend on a parent component's
 * Vue runtime state. Per-row options (HSelectOption / HDropdownOptionDefault /
 * TreeNode) live inside a wrapper that owns selection / checkable /
 * showLine state; the walker walks up the Vue parent chain to pull those
 * values onto each row's prop set.
 */
function applyParentPropagationSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance: unknown,
  el?: Walkable,
): void {
  if (name === 'HSelectOption') {
    // _state from DOM data-state (runtime hover/active/selected/focused).
    if (props._state === undefined && el && typeof (el as Element).getAttribute === 'function') {
      const ds = (el as Element).getAttribute('data-state')
      if (typeof ds === 'string' && ds.length > 0) props._state = ds
    }
    // Fallback: HSelectOption emits its visual state as class names
    // (`selected`, `focused`) and as Vue props (`selected`, `focused`), not
    // via data-state. `disabled` is owned by a separate registry row, so we
    // leave it alone here. SELECT_OPTION_STATE_VALUES maps:
    //   selected → 'Selected', focused (keyboard nav highlight) → 'Hovered'.
    if (props._state === undefined) {
      if (props.selected === true) props._state = 'selected'
      else if (props.focused === true) props._state = 'hovered'
    }
    const parent = findParentInstance(instance, HSELECT_PARENT_NAMES)
    if (!parent) return
    const parentProps = (parent.props ?? {}) as Record<string, unknown>
    const checkable = parentProps.checkable === true
    if (props._checkable === undefined) props._checkable = checkable
    if (props._isChecked === undefined) {
      const showCheckmark = parentProps.showCheckmark === true
      const multiple = parentProps.multiple === true
      const modelValue = parentProps.modelValue
      // Option value lives on the SelectTmNode wrapper. Read from the
      // pre-serialization vnode if available; fall back to props.value if
      // the consumer flattened the option.
      const vnodeProps = (instance as { vnode?: { props?: Record<string, unknown> } } | null)?.vnode?.props
      const node = vnodeProps?.node as { rawNode?: { value?: unknown } } | undefined
      const rawValue = node?.rawNode?.value ?? props.value
      const selected = multiple
        ? Array.isArray(modelValue) && (modelValue as unknown[]).some(m => m === rawValue)
        : modelValue !== undefined && modelValue === rawValue
      // hasCheck? only fires in checkmark-mode AND when option is selected.
      // checkable=true delegates the visual to the nested Checkbox instance.
      props._isChecked = Boolean(selected && showCheckmark && !checkable)
    }
    return
  }

  if (name === 'HDropdownOptionDefault') {
    // _state from DOM data-state (HDropdownOptionDefault rows expose a
    // `data-state` attribute on the row root for hover/active/disabled).
    if (props._state === undefined && el && typeof (el as Element).getAttribute === 'function') {
      const ds = (el as Element).getAttribute('data-state')
      if (typeof ds === 'string' && ds.length > 0) props._state = ds
    }
    return
  }

  if (name === 'TreeNode') {
    const parent = findParentInstance(instance, HTREE_PARENT_NAMES)
    // _isExpanded — derived from parent HTree.expandedKeys + this row's node
    // key. Figma cpd defaults `is Expanded` to True; without an explicit
    // override, ALL rows would render as expanded — the cause of the user-
    // reported "all expanded by default" regression.
    if (props._isExpanded === undefined) {
      const rowKey = readTreeNodeKey(instance, el)
      const expandedKeys = parent ? (parent.props ?? {}).expandedKeys : undefined
      const isExpanded = Array.isArray(expandedKeys) && rowKey !== undefined
        ? expandedKeys.some(k => k === rowKey)
        : false
      props._isExpanded = isExpanded
    }
    if (parent) {
      const parentProps = (parent.props ?? {}) as Record<string, unknown>
      if (props._showCheckbox === undefined) {
        props._showCheckbox = parentProps.checkable === true
      }
      if (props._showVerticalLine === undefined) {
        const nestLevelStr = props._nestLevel
        const nestLevel = typeof nestLevelStr === 'string' ? Number(nestLevelStr) : 0
        props._showVerticalLine = parentProps.showLine === true && nestLevel > 0
      }
    }
    // _hasEmptyGap: alignment row needs an empty 16px chevron slot when this
    // node has no children but at least one tree-manager sibling at the same
    // parent does. Read the live tmNode from vnode.props (the serialized
    // snapshot loses parent.children at MAX_DEPTH).
    if (props._hasEmptyGap === undefined) {
      props._hasEmptyGap = computeHasEmptyGap(props, instance, el)
    }
    return
  }

  // Silence unused-warning for HDROPDOWN_PARENT_NAMES until a future
  // synthetic consumes it (e.g. HDropdownOptionDefault _state propagation
  // from parent state machine — currently DOM-derived is enough).
  void HDROPDOWN_PARENT_NAMES
}

/**
 * Read the per-row TreeNode `node.key` for parent-expanded-keys matching.
 * Tries the row instance's own vnode.props first, then drills the
 * `.hui-tree-node-content` descendant where the real HDS shape parks the
 * node prop (TreeNode receives only `index` from <Tree>'s v-for).
 */
function readTreeNodeKey(instance: unknown, el?: Walkable): unknown {
  const ownProps = (instance as { vnode?: { props?: { node?: { key?: unknown } } } } | null)?.vnode?.props
  const ownNode = ownProps?.node
  if (ownNode && typeof ownNode === 'object' && 'key' in ownNode) {
    return (ownNode as { key?: unknown }).key
  }
  if (el && typeof (el as Element).querySelector === 'function') {
    const contentEl = (el as Element).querySelector('.hui-tree-node-content') as Element | null
    if (contentEl) {
      const inst = (contentEl as unknown as {
        __vueParentComponent?: { vnode?: { props?: { node?: { key?: unknown } } } }
      }).__vueParentComponent
      const node = inst?.vnode?.props?.node
      if (node && typeof node === 'object' && 'key' in node) {
        return (node as { key?: unknown }).key
      }
    }
  }
  return undefined
}

/**
 * TreeNode `_hasEmptyGap`: emit `true` for any LEAF row (no children).
 * The chevron column is 16px wide; reserving it on leaves keeps label
 * alignment consistent across trees on the same page — including
 * standalone single-row trees and trees where every visible row is a leaf.
 *
 * Parent rows return `false` because their chevron already occupies the
 * column. Original logic gated on "at least one sibling has children",
 * but the user-reported semantic is: every leaf reserves the slot.
 */
function computeHasEmptyGap(
  props: Record<string, unknown>,
  _instance: unknown,
  _el?: Walkable,
): boolean {
  return props._hasChild !== true
}

/**
 * Phase 5 Task 5.2 — synthetic props read from named-slot presence on the
 * resolved Vue instance. Slot content packets (kind: 'slot-content' propMap
 * rows) are filled by the slot-content flow in walkNode; this helper only
 * emits presence booleans that downstream BOOLEAN cpd rows consume.
 */
function applySlotDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance: unknown,
): void {
  const slots = (instance as { slots?: Record<string, unknown> } | null)?.slots
  if (!slots || typeof slots !== 'object') return

  function namedSlotIsPresent(slotName: string): boolean {
    const slot = (slots as Record<string, unknown>)[slotName]
    if (typeof slot !== 'function') return false
    try {
      const vnodes = (slot as () => unknown)()
      return Array.isArray(vnodes) && vnodes.length > 0
    } catch {
      return false
    }
  }

  if (name === 'HDrawer') {
    // _hasActions gates the outer `hasActions?` BOOLEAN (registry row pending
    // Task 5.5.B). Named slot is `actions` per HDrawer's Vue API.
    if (props._hasActions === undefined) {
      props._hasActions = namedSlotIsPresent('actions')
    }
    return
  }

  if (name === 'HCopyBox') {
    // _hasAdditionalButtons gates the outer `2nd button?` BOOLEAN. Named slot
    // is `additionalButtons` per HCopyBox's Vue API.
    if (props._hasAdditionalButtons === undefined) {
      props._hasAdditionalButtons = namedSlotIsPresent('additionalButtons')
    }
    return
  }

  if (name === 'HModal') {
    // The Header `↳ Description` TEXT cpd is normally fed by the `description`
    // prop (a plain string). HModal also exposes a `#description` slot for
    // rich content (inline links/bold) — when used, there's no prop, so the
    // prop-derived `_hasDescription` is false and the header description would
    // be hidden. Flip it on from slot presence; the rich content itself is
    // threaded post-walk (rich-text override on the Header), since the slot's
    // rendered element isn't available until its subtree is walked.
    if (props._hasDescription !== true && namedSlotIsPresent('description')) {
      props._hasDescription = true
    }
    return
  }
}

/**
 * Phase 5 Task 5.2 — synthetic props read from the rendered DOM. Used for
 * runtime state that isn't on the Vue prop surface (input.indeterminate,
 * aria-checked, image.src). The element is the component's resolved root.
 */
function applyDomDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  el?: Walkable,
): void {
  if (!el || typeof (el as Element).querySelector !== 'function') return

  if (name === 'HCheckbox') {
    // Indeterminate state lives on the DOM input, not on Vue props. Walker
    // reads input.indeterminate (or [aria-checked=mixed] for non-native a11y).
    if (props._isIndeterminate === undefined) {
      const input = (el as Element).querySelector('input[type="checkbox"]')
      if (input && (input as HTMLInputElement).indeterminate === true) {
        props._isIndeterminate = true
      } else {
        const aria = (el as Element).getAttribute?.('aria-checked')
        const innerAria = (el as Element).querySelector('[aria-checked="mixed"]')
        if (aria === 'mixed' || innerAria) props._isIndeterminate = true
        else props._isIndeterminate = false
      }
    }
    return
  }

  if (name === 'HRadio') {
    // Radio "checked" lives on the parent HRadioGroup (modelValue ===
    // this.value), not on HRadio. Read the runtime DOM signal — Reka-UI
    // exposes data-state="checked" on the visible button; bare native inputs
    // expose aria-checked="true".
    if (props._isChecked === undefined) {
      const root = el as Element
      const ds = root.getAttribute?.('data-state')
      const inner = root.querySelector('[data-state="checked"], [aria-checked="true"]')
      const input = root.querySelector('input[type="radio"]') as HTMLInputElement | null
      const checked =
        ds === 'checked' ||
        root.getAttribute?.('aria-checked') === 'true' ||
        Boolean(inner) ||
        Boolean(input?.checked)
      props._isChecked = checked
    }
    return
  }

  if (name === 'HAvatar') {
    // HAvatar's Image variant ships a placeholder fill in Figma; the prototype's
    // actual photo URL is on the <img> element rendered when the consumer
    // passed an `image` prop. Capture currentSrc/src so the applier can write
    // it as an ImagePaint after setProperties resolves Type=Image (applier
    // hook lands in 5.2.G).
    if (props._imageFill === undefined) {
      const img = (el as Element).querySelector('img') as HTMLImageElement | null
      const src = img?.currentSrc || img?.getAttribute('src') || undefined
      if (src) props._imageFill = src
    }
    return
  }
}

/**
 * Resolve a ButtonProps-shaped Vue object into a Figma-cpd payload for the
 * `nested-array-payload` mapping kind. Shared by HCollapsibleSection's
 * `_headerButtonSlots` (Task 5.8.D) and HFloatingToolbar's
 * `_toolbarActionSlots` (Task 5.8.C) — both render baked HButton INSTANCEs
 * whose cpd surface is the same Button componentSet.
 *
 * Returns a payload with pre-resolved Figma variant strings (Type via
 * BUTTON_TYPE_VALUES, Theme via Light/Dark casing, State via
 * active/disabled, Icon Only when label absent + icon present) and slot
 * overrides with icon keys pre-resolved through HDS_ICON_LIBRARY (with
 * HDS_ICON_NAME_ALIASES bridging).
 */
function resolveButtonPropsToFigmaPayload(
  b: Record<string, unknown>,
): { variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> } {
  const variantOverrides: Record<string, string> = {}
  const slotOverrides: Record<string, unknown> = {}

  const labelStr = typeof b.label === 'string' ? (b.label as string) : ''
  if (labelStr.length > 0) {
    slotOverrides['Label'] = { type: 'text', value: labelStr }
  }

  const iconName = typeof b.icon === 'string' ? (b.icon as string) : ''
  if (iconName.length > 0) {
    slotOverrides['Icon Left'] = { type: 'boolean', value: true }
    const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
    const iconKey = HDS_ICON_LIBRARY[resolved]
    if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
  }

  const iconRightName = typeof b.iconRight === 'string' ? (b.iconRight as string) : ''
  if (iconRightName.length > 0) {
    slotOverrides['Icon Right'] = { type: 'boolean', value: true }
    const resolved = HDS_ICON_NAME_ALIASES[iconRightName] ?? iconRightName
    const iconKey = HDS_ICON_LIBRARY[resolved]
    if (iconKey) slotOverrides['↳ Icon Right'] = { type: 'instance-swap', figmaKey: iconKey }
  }

  if (typeof b.shortcut === 'string' && (b.shortcut as string).length > 0) {
    slotOverrides['hasShortcut?'] = { type: 'boolean', value: true }
  }

  const typeStr = typeof b.type === 'string' ? (b.type as string) : null
  if (typeStr) {
    variantOverrides['Type'] = BUTTON_TYPE_VALUES[typeStr] ?? typeStr
  }
  if (typeof b.size === 'string') variantOverrides['Size'] = b.size as string
  if (typeof b.theme === 'string') {
    variantOverrides['Theme'] = b.theme === 'dark' ? 'Dark' : 'Light'
  }
  if (b.disabled === true) variantOverrides['State'] = 'Disabled'
  else if (b.active === true) variantOverrides['State'] = 'Active'
  if (labelStr.length === 0 && iconName.length > 0) {
    variantOverrides['Icon Only'] = 'True'
  }

  return { variantOverrides, slotOverrides }
}

/**
 * Phase 5 Task 5.2 — synthetic props computed purely from `entry.props`.
 * Mutates `props` in place; emits `_<prop>` keys consumed by the registry.
 * Side-effect free re. DOM/parent/slot context (those live in their own
 * helpers).
 */
function applyPropDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance?: unknown,
): void {
  if (name === 'HTag') {
    // borderStyle='dashed' → _isDashed=true. Other styles (solid/dotted/double/
    // hidden/none) → false. Drives the future `Dashed border?` VARIANT row.
    if (props.borderStyle !== undefined) {
      props._isDashed = props.borderStyle === 'dashed'
    }
    return
  }

  if (name === 'HTextInput' || name === 'HTextArea') {
    // _isInputted: true iff modelValue is a non-empty scalar. Empty string —
    // the natural "no input yet" state — must NOT trigger Inputted. We can't
    // use the registry's `presence` mapping alone because its `isPresent`
    // treats empty string as present (Vue bare-boolean idiom). Numbers /
    // booleans coerce through String() so a numeric input with `modelValue: 0`
    // also reads as inputted.
    const v = props.modelValue
    if (v !== undefined && v !== null && String(v).length > 0) {
      props._isInputted = true
    }
    return
  }

  if (name === 'HModal') {
    // Figma's outer Modal cpd exposes Footer as a BOOLEAN slot
    // (Footer#23449:23, defaultValue=true). Vue inverts the sense via
    // `noFooter`. `noFooter` is a boolean attribute, so Vue serializes a bare
    // `<HModal noFooter>` as the empty string '' (meaning true) — treat both
    // `true` and `''` as "no footer". A strict `!== true` check would read the
    // bare-attribute '' as "footer shown" and render Figma's footer chrome on
    // top of a footerless modal. Undefined → footer shown (Vue default).
    const noFooter = props.noFooter === true || props.noFooter === ''
    props._hasFooter = !noFooter
    // Nested Header has Description#23449:18 BOOLEAN with defaultValue=true.
    // When Vue omits the description prop, we must explicitly override the
    // slot to false — otherwise the Figma placeholder leaks through.
    const desc = props.description
    props._hasDescription = typeof desc === 'string' ? desc.length > 0 : desc != null
    // dismissButton / resolveButton accept either a bare label string or a
    // ButtonProps object ({ label, type, disabled, ... }). The footer's
    // Secondary Action / Primary Action button instances expose a `Label`
    // TEXT cpd — unwrap the label so nested-text rows can thread it. Without
    // this the Figma footer keeps its baked default labels (Cancel / Save).
    props._dismissLabel = unwrapButtonLabel(props.dismissButton)
    props._resolveLabel = unwrapButtonLabel(props.resolveButton)
    return
  }

  if (name === 'HSelect') {
    // _hasTag: multi-select trigger flips to tag-chip layout once ≥2 options
    // resolve from modelValue. Single-select or fewer matches → false.
    const multiple = props.multiple === true
    if (multiple) {
      const modelValue = props.modelValue
      const options = props.options
      if (Array.isArray(modelValue) && Array.isArray(options)) {
        let matched = 0
        for (const opt of options) {
          if (opt && typeof opt === 'object' && 'value' in (opt as object)) {
            const v = (opt as { value: unknown }).value
            if (modelValue.some(m => m === v)) matched++
          }
        }
        props._hasTag = matched >= 2
      } else {
        props._hasTag = false
      }
    } else {
      props._hasTag = false
    }
    return
  }

  if (name === 'HFloatingToolbar') {
    // First button group has 6 baked Button INSTANCEs named 'Button 1' …
    // 'Button 6'. Button 1 is always visible; Buttons 2–6 are gated by
    // BOOLEAN cpd on the inner '_Floating toolbar / Button group'
    // instance (Button 2#28339:58 … Button 6#28339:25). Verified 2026-05-26
    // via use_figma on COMPONENT_SET 27358:75831 + group set
    // cc1754f8dd5cd695601140d4d7e786648c50624a.
    //
    // The 2nd group (2nd: Button 1, 2nd: Button 2 + Separator) is not
    // threaded here — out of scope for 5.8.C; future overflow handler.
    const actions = props.actions
    props._hasText = Array.isArray(actions) && actions.some(
      a => a && typeof a === 'object' && Boolean((a as { label?: unknown }).label),
    )
    if (Array.isArray(actions)) {
      const occupied = actions.filter(
        (a) => a != null && typeof a === 'object',
      ) as Array<Record<string, unknown>>
      const MAX_TOOLBAR_ACTIONS = 6
      // Visibility gates for Buttons 2–6 (Button 1 always shows).
      props._hasButton2 = occupied.length >= 2
      props._hasButton3 = occupied.length >= 3
      props._hasButton4 = occupied.length >= 4
      props._hasButton5 = occupied.length >= 5
      props._hasButton6 = occupied.length >= 6

      const slots: Array<ReturnType<typeof resolveButtonPropsToFigmaPayload>> = []
      const limit = Math.min(occupied.length, MAX_TOOLBAR_ACTIONS)
      for (let i = 0; i < limit; i++) {
        slots.push(resolveButtonPropsToFigmaPayload(occupied[i]))
      }
      props._toolbarActionSlots = slots
    }
    return
  }

  if (name === 'HSegmentedControl') {
    // Segmented Control master (COMPONENT_SET 26725:183604) bakes N nested
    // segment INSTANCEs named `#1 Item` … `#6 Item` (position-from-start,
    // verified consistent via use_figma 2026-05-27). Each item exposes
    // `Label` (TEXT), `hasLeftIcon?` (BOOLEAN), `↳ Icon` (INSTANCE_SWAP),
    // `State` (VARIANT: Default / Selected). The outer cpd is only the
    // `No. Segments` count — per-segment content threads through these
    // nested instances.
    const items = props.items
    if (Array.isArray(items)) {
      const MAX_SEGMENTS = 6
      props._segmentCount = Math.max(2, Math.min(MAX_SEGMENTS, items.length)).toString()

      const modelValue = props.modelValue
      // Vue `size` is parent-level ("sm" | "md") but Figma exposes Size on each
      // nested segment instance — apply it uniformly across every segment.
      const size = props.size === 'sm' || props.size === 'md' ? (props.size as string) : undefined
      const slots: Array<Record<string, unknown>> = []
      for (let i = 0; i < Math.min(items.length, MAX_SEGMENTS); i++) {
        const item = items[i] as Record<string, unknown> | undefined
        if (!item || typeof item !== 'object') {
          slots.push({})
          continue
        }
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}

        const label = typeof item.label === 'string' ? (item.label as string) : ''
        if (label.length > 0) slotOverrides['Label'] = { type: 'text', value: label }

        const iconName = typeof item.icon === 'string' ? (item.icon as string) : ''
        if (iconName.length > 0) {
          slotOverrides['hasLeftIcon?'] = { type: 'boolean', value: true }
          const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
          const iconKey = HDS_ICON_LIBRARY[resolved]
          if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
        }

        // Active segment: items[i].value === modelValue → Selected, else Default.
        variantOverrides['State'] =
          modelValue !== undefined && item.value === modelValue ? 'Selected' : 'Default'

        // Parent size propagates to every segment's own Size variant.
        if (size) variantOverrides['Size'] = size

        slots.push({ variantOverrides, slotOverrides })
      }
      props._segmentItems = slots
    }
    return
  }

  if (name === 'HTabs') {
    // Tab COMPONENT_SET cpd (MCP-verified 2026-05-28 against 20589:262772):
    //   Label#... TEXT, hasIcon?#... BOOLEAN, ↳ Icon#... INSTANCE_SWAP,
    //   State VARIANT (Default/Hover/Selected/Selected Hover),
    //   isDisabled? VARIANT (False/True). Orientation/Size variants are
    //   already correct in the baked nested instances per parent variant,
    //   so we don't override them.
    const tabs = props.tabs
    if (Array.isArray(tabs)) {
      const isVertical = props.orientation === 'vertical'
      const min = isVertical ? 1 : 2
      const max = isVertical ? 15 : 10
      const n = Math.max(min, Math.min(max, tabs.length))
      props._tabCount = n.toString()

      const selected = props.selected
      const items: Array<Record<string, unknown>> = []
      for (let i = 0; i < n; i++) {
        const tab = tabs[i] as Record<string, unknown> | undefined
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}
        if (tab && typeof tab === 'object') {
          const label = typeof tab.label === 'string' ? (tab.label as string) : ''
          if (label.length > 0) slotOverrides['Label'] = { type: 'text', value: label }

          const iconName = typeof tab.icon === 'string' ? (tab.icon as string) : ''
          if (iconName.length > 0) {
            slotOverrides['hasIcon?'] = { type: 'boolean', value: true }
            const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
            const iconKey = HDS_ICON_LIBRARY[resolved]
            if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
          }

          // Active tab: tabs[i].id === selected → State=Selected.
          if (selected !== undefined && tab.id === selected) {
            variantOverrides['State'] = 'Selected'
          }
          if (tab.disabled === true) variantOverrides['isDisabled?'] = 'True'
        }
        items.push({ variantOverrides, slotOverrides })
      }
      props._tabItems = items
    }

    // fillWidth: only meaningful for Horizontal (Vertical Tabs already lay
    // tabs out at uniform counter-axis width). Signal to the registry +
    // plugin via `_tabsFillHorizontal` — the registry maps it to
    // `nestedChildFill` so the plugin distributes the N tabs across the
    // Tabs width after creation.
    //
    // Bare boolean coercion: Vue serializes `<HTabs fillWidth>` as the empty
    // string (vnode.props.fillWidth === ''), NOT `true`. Same idiom the
    // registry's `resolveVariantValue` already handles for VARIANT-typed
    // boolean props. Accept both forms here so `<HTabs fillWidth>` and
    // `<HTabs :fillWidth="true">` produce the same result.
    const fillWidth = props.fillWidth
    if (props.orientation !== 'vertical' && (fillWidth === true || fillWidth === '')) {
      props._tabsFillHorizontal = true
    }
    return
  }

  if (name === 'HAvatarGroup') {
    // _avatarSlots: per-position payload for the 5 baked nested Avatar
    // INSTANCEs (Task 5.8.F). Each occupied position resolves Type from
    // AvatarInfo.image / .initials presence and Badge from AvatarInfo.badge
    // ('sm' → Small, 'lg' → Large). Empty positions emit an empty payload
    // so the registry resolver can keep array indices aligned with the
    // nested-array-payload mapping. Surplus avatars beyond 5 are dropped to
    // match the master variant layout (Avatar Group COMPONENT_SET has
    // exactly 5 baked Avatar instances per variant, verified via use_figma
    // on 19991:263008 — 2026-05-26).
    if (props._avatarSlots === undefined) {
      const avatars = props.avatars
      if (Array.isArray(avatars)) {
        const MAX_AVATAR_SLOTS = 5
        const slots: Array<{ variantOverrides: Record<string, string> }> = []
        const limit = Math.min(avatars.length, MAX_AVATAR_SLOTS)
        for (let i = 0; i < limit; i++) {
          const a = avatars[i] as { image?: unknown; initials?: unknown; badge?: unknown } | null | undefined
          const variantOverrides: Record<string, string> = {}
          if (a && typeof a === 'object') {
            const hasImage = typeof a.image === 'string' && (a.image as string).length > 0
            const hasInitials = typeof a.initials === 'string' && (a.initials as string).length > 0
            if (hasImage) variantOverrides.Type = 'Image'
            else if (hasInitials) variantOverrides.Type = 'Text'
            if (a.badge === 'sm') variantOverrides.Badge = 'Small'
            else if (a.badge === 'lg') variantOverrides.Badge = 'Large'
          }
          slots.push({ variantOverrides })
        }
        props._avatarSlots = slots
      }
    }
    return
  }

  if (name === 'HBreadcrumb') {
    // Breadcrumb master (COMPONENT_SET 17878:304048) has cpd:
    //   - `No. items` VARIANT: 1..4 (visible crumb count)
    // Each variant bakes N Breadcrumb/Item INSTANCEs + (N-1) Separator
    // INSTANCEs. Item layer naming depends on position-from-end:
    //   No. items=4 → `Up 3 Level Item`, `Up 2 Level Item`, `Up 1 Level Item`, `Current Level Item`
    //   No. items=3 → `Up 2 Level Item`, `Up 1 Level Item`, `Current Level Item`
    //   No. items=2 → `Up 1 Level Item`, `Current Level Item`
    //   No. items=1 → `Current Level Item`
    // Each Item INSTANCE exposes `Label` (TEXT), `State` (VARIANT:
    // Default/Hovered/Selected/Disabled), `Icon Only?` (VARIANT), `Icon Left?`
    // (BOOLEAN), `↳ Icon Left` (INSTANCE_SWAP). Verified via use_figma on
    // 17878:304048 (2026-05-27).
    //
    // Strategy: emit a length-4 `_breadcrumbSlots` array with leading empty
    // entries so item[i] lands in the right "position-from-end" slot. The
    // engine's nested-array-payload skips empty payloads, so left-padding
    // works against the fixed `['Up 3', 'Up 2', 'Up 1', 'Current']` name list.
    const items = props.items
    if (Array.isArray(items)) {
      const MAX_CRUMBS = 4
      const showRoot = props.showRoot !== false
      const effective = showRoot ? items : items.slice(1)
      const visibleCount = Math.max(1, Math.min(MAX_CRUMBS, effective.length))
      props._itemCount = visibleCount.toString()

      // Build slot array left-padded so items occupy the last `visibleCount`
      // positions (matching the master's position-from-end convention).
      const slots: Array<Record<string, unknown>> = []
      const offset = MAX_CRUMBS - visibleCount
      for (let i = 0; i < offset; i++) slots.push({})
      for (let i = 0; i < visibleCount; i++) {
        const item = effective[i] as Record<string, unknown> | undefined
        if (!item || typeof item !== 'object') {
          slots.push({})
          continue
        }
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}

        const label = typeof item.label === 'string' ? (item.label as string) : ''
        if (label.length > 0) {
          slotOverrides['Label'] = { type: 'text', value: label }
        }

        const iconName = typeof item.icon === 'string' ? (item.icon as string) : ''
        if (iconName.length > 0) {
          slotOverrides['Icon Left?'] = { type: 'boolean', value: true }
          const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
          const iconKey = HDS_ICON_LIBRARY[resolved]
          if (iconKey) slotOverrides['↳ Icon Left'] = { type: 'instance-swap', figmaKey: iconKey }
        }

        // State: Disabled wins, else last crumb is Selected, else Default.
        const isLast = i === visibleCount - 1
        if (item.disabled === true) variantOverrides['State'] = 'Disabled'
        else if (isLast) variantOverrides['State'] = 'Selected'
        else variantOverrides['State'] = 'Default'

        slots.push({ variantOverrides, slotOverrides })
      }
      props._breadcrumbSlots = slots
    }
    return
  }

  if (name === 'HTagList') {
    // Tag List master (COMPONENT_SET 26575:227633) has cpd:
    //   - `No. Tags` VARIANT: 1..5 (visible chip slot count)
    //   - `showRemainingCount?` BOOLEAN: gates the trailing "+N" counter chip
    // Each variant bakes N nested Tag INSTANCEs with unique layer names
    // `#1 Tag`..`#N Tag` (verified via use_figma 2026-05-27). Each baked Tag
    // exposes `Text`, `Closable?`, `Theme` cpd so per-position label/theme/
    // closeable propagate via nested-array-payload (5.8.A index primitive).
    // Counter chip text ("+N") is baked per-variant — no TEXT cpd; deferred
    // HDS follow-up.
    const modelValue = props.modelValue
    if (Array.isArray(modelValue)) {
      const MAX_TAG_SLOTS = 5
      const total = modelValue.length
      const visible = Math.min(total, MAX_TAG_SLOTS)
      // Clamp visible to [1,5] for the variant. Empty arrays fall through to
      // master default '1' rather than emitting an invalid '0'.
      if (visible >= 1) props._noTags = visible.toString()
      props._showRemainingCount = total > visible

      const closeable = props.closeable === true
      const themeKey = typeof props.theme === 'string' ? (props.theme as string) : undefined
      const themeResolved = themeKey ? TAG_THEME_VALUES[themeKey] : undefined

      const slots: Array<{ variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }> = []
      for (let i = 0; i < visible; i++) {
        const item = modelValue[i]
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}
        // Per-chip label: only string items are threadable. Object items
        // (custom T with `getLabel`) leak the master default until a future
        // synthesizer can safely invoke user functions.
        if (typeof item === 'string' && item.length > 0) {
          slotOverrides['Text'] = { type: 'text', value: item }
        }
        // Closable? master default across variants is true; always emit so
        // the slot reflects the Vue prop (default Vue HTagList → false).
        slotOverrides['Closable?'] = { type: 'boolean', value: closeable }
        if (themeResolved) variantOverrides['Theme'] = themeResolved
        slots.push({ variantOverrides, slotOverrides })
      }
      props._tagSlots = slots
    }
    return
  }

  if (name === 'HCollapsibleSection') {
    // Header has 2 baked Button INSTANCEs gated by BOOLEAN cpd
    // (Left button?#31439:5 + Right button?#31439:8) on the nested
    // `_Collapsible section: header` instance. Vue ships a tuple of up to 3
    // ButtonPropsWithOnClick but only the first 2 occupied positions render;
    // the third is silently dropped to match the master variant layout
    // (verified 2026-05-26 via use_figma against COMPONENT_SET 33131:11480).
    const buttons = props.buttons
    if (Array.isArray(buttons)) {
      const occupied = buttons.filter(
        (b) => b != null && typeof b === 'object',
      ) as Array<Record<string, unknown>>
      props._hasLeftButton = occupied.length >= 1
      props._hasRightButton = occupied.length >= 2

      const MAX_HEADER_BUTTONS = 2
      const slots: Array<ReturnType<typeof resolveButtonPropsToFigmaPayload>> = []
      const limit = Math.min(occupied.length, MAX_HEADER_BUTTONS)
      for (let i = 0; i < limit; i++) {
        slots.push(resolveButtonPropsToFigmaPayload(occupied[i]))
      }
      props._headerButtonSlots = slots
    }
    return
  }

  if (name === 'HDropdownOptionGroup') {
    // HDropdownOptionGroup receives the group definition as a single `option`
    // prop. Surface `option.label` as `_groupLabel` for the nested-text row.
    const option = props.option
    if (option && typeof option === 'object') {
      const label = (option as { label?: unknown }).label
      if (typeof label === 'string') props._groupLabel = label
    }
    return
  }

  if (name === 'HDropdownOptionDefault') {
    // HDropdownOptionDefault receives the option as a single `option` prop.
    // Promote option fields to top-level so the registry's `vueProp: 'label'`
    // / `'description'` / `'icons'` / `'shortcut'` / `'disabled'` rows fire.
    // Then derive _hasChildren / _icon2 / _icon3 from the same source.
    const option = props.option
    if (option && typeof option === 'object') {
      const opt = option as Record<string, unknown>
      if (props.label === undefined && typeof opt.label === 'string') props.label = opt.label
      if (props.description === undefined && typeof opt.description === 'string') props.description = opt.description
      if (props.shortcut === undefined && typeof opt.shortcut === 'string') props.shortcut = opt.shortcut
      if (props.disabled === undefined && typeof opt.disabled === 'boolean') props.disabled = opt.disabled
      if (props.icons === undefined && opt.icons !== undefined) props.icons = opt.icons
      // Array.isArray as the parent signal — see HSelectOption comment;
      // props serializer caps at MAX_DEPTH and may truncate child items.
      props._hasChildren = Array.isArray(opt.children)
      const icons = opt.icons
      if (Array.isArray(icons)) {
        if (typeof icons[1] === 'string') props._icon2 = icons[1]
        if (typeof icons[2] === 'string') props._icon3 = icons[2]
      }
    }
    return
  }

  if (name === 'HSelectOption') {
    // HSelectOption receives a SelectTmNode wrapper (`node`); the consumer-
    // passed option lives in `node.rawNode`. Promote rawNode fields to top-
    // level for the registry's label/description/icon/shortcut/disabled rows,
    // and derive parent/submenu indicators.
    //
    // The prop serializer in component-detection.ts strips class instances
    // (proto !== Object.prototype), so `props.node` is undefined here for the
    // common case where HSelect renders rows from its options[] (each option
    // arrives wrapped in a SelectTmNode class instance). Read live from
    // `instance.vnode.props.node` as a fallback — that's the same channel
    // applyParentPropagationSynthetics already uses for `_isChecked`.
    const vnodeNode = (instance as { vnode?: { props?: Record<string, unknown> } } | null)
      ?.vnode?.props?.node
    const node = props.node ?? vnodeNode
    const rawOption = (() => {
      if (!node || typeof node !== 'object') return undefined
      const raw = (node as { rawNode?: unknown }).rawNode
      return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined
    })()
    if (rawOption) {
      if (props.label === undefined && typeof rawOption.label === 'string') props.label = rawOption.label
      if (props.description === undefined && typeof rawOption.description === 'string') props.description = rawOption.description
      if (props.icon === undefined && typeof rawOption.icon === 'string') props.icon = rawOption.icon
      if (props.shortcut === undefined && typeof rawOption.shortcut === 'string') props.shortcut = rawOption.shortcut
      // disabled may live on HSelectOption's own props (selected/disabled are
      // SelectSlotOptionProps) OR on the rawNode itself. Prefer the prop.
      if (props.disabled === undefined && typeof rawOption.disabled === 'boolean') props.disabled = rawOption.disabled
      // Treat `Array.isArray(children)` as the parent signal — the props
      // serializer caps at MAX_DEPTH=3 and may truncate children items to []
      // for deeply-nested SelectTmNode shapes. Leaf options omit the field
      // entirely (undefined → Array.isArray=false).
      const hasChildren = Array.isArray(rawOption.children)
      const asSubmenu = rawOption.childrenAsSubmenu === true
      props._isAccordionParent = hasChildren && !asSubmenu
      props._hasSubmenu = hasChildren && asSubmenu
    } else {
      props._isAccordionParent = false
      props._hasSubmenu = false
    }
    return
  }

  if (name === 'HHeroBanner') {
    // button / secondaryButton: Vue accepts string | ButtonPropsPreTyped.
    // Unwrap to a label string for the nested-text rows targeting the inner
    // Primary Button / Secondary Button HButton instances.
    props._buttonLabel = unwrapButtonLabel(props.button)
    props._secondaryButtonLabel = unwrapButtonLabel(props.secondaryButton)
    return
  }

  if (name === 'HAccordion') {
    // `button` is string | ButtonPropsPreTyped — unwrap to the label for the
    // nested right-Button instance (layerName 'Button').
    props._buttonLabel = unwrapButtonLabel(props.button)
    return
  }

  if (name === 'HPopoverOnboarding') {
    props._leftButtonLabel = unwrapButtonLabel(props.leftButton)
    props._rightButtonLabel = unwrapButtonLabel(props.rightButton)
    return
  }
}

/**
 * Vue's `button` / `leftButton` / `rightButton` / `secondaryButton` props
 * accept either a string label or a `ButtonPropsPreTyped` object. Walker
 * synthetics targeting nested HButton instances need just the label, so
 * unwrap object form and return the `.label` string. Returns `undefined`
 * when the value is missing or has no usable label — the consumer can then
 * fall through to defaults / boolean-presence gating elsewhere.
 */
function unwrapButtonLabel(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const label = (value as { label?: unknown }).label
    if (typeof label === 'string') return label
  }
  return undefined
}

function enrichTreeNodeProps(
  props: Record<string, unknown>,
  el?: Walkable,
  instance?: unknown,
): void {
  // HDS shape (per node_modules/.../Tree/TreeNode.vue.d.ts):
  //   - TreeNode receives `node: TmNode<N>` — the treemate wrapper with
  //     `.level`, `.key`, `.rawNode`, parent/siblings, etc.
  //   - TreeNodeContent receives `node: N` (the RAW node) — NO `.level`.
  //
  // The prop serializer can lose TmNode internals (depth limit + function
  // values). Read the LIVE TmNode directly off the entry's own instance —
  // NOT `el.__vueParentComponent`, which for descendant elements may
  // resolve to a child component (e.g., TreeNodeContent) and lose the
  // wrapper. Falls back to drilling .hui-tree-node-content for test
  // fixtures where the instance is shape-only.
  const ownTmNode = (instance as { vnode?: { props?: { node?: unknown } } } | undefined)?.vnode?.props?.node
  let nodeProp: unknown = (ownTmNode && typeof ownTmNode === 'object') ? ownTmNode : props.node
  if ((!nodeProp || typeof nodeProp !== 'object') && el && typeof (el as Element).querySelector === 'function') {
    const contentEl = (el as Element).querySelector('.hui-tree-node-content') as Element | null
    if (contentEl) {
      const inst = (contentEl as unknown as { __vueParentComponent?: { vnode?: { props?: Record<string, unknown> } } }).__vueParentComponent
      const contentNode = inst?.vnode?.props?.node
      if (contentNode && typeof contentNode === 'object') nodeProp = contentNode
    }
  }
  if (nodeProp && typeof nodeProp === 'object') {
    const n = nodeProp as Record<string, unknown>
    // HDS shape variance: `node` may be the TmNode wrapper (label/icon/etc.
    // live on `.rawNode`) OR the rawNode directly. Read both.
    const raw = (n.rawNode && typeof n.rawNode === 'object'
      ? (n.rawNode as Record<string, unknown>)
      : n) as Record<string, unknown>
    if (props._label === undefined && typeof raw.label === 'string') {
      props._label = raw.label
    }
    if (props._icon === undefined && typeof raw.icon === 'string') {
      props._icon = raw.icon
    }
    if (props._description === undefined && typeof raw.description === 'string') {
      props._description = raw.description
    }
    if (props._hasChild === undefined) {
      const isLeaf = raw.isLeaf === true
      const childCount = Array.isArray(raw.children) ? (raw.children as unknown[]).length : 0
      props._hasChild = !isLeaf && childCount > 0
    }
    if (props._nestLevel === undefined) {
      // HDS shape variance: `.hui-tree-node-content` may receive the TmNode
      // wrapper directly (`n.level`) OR a rawNode-shaped object whose
      // `.tmNode.level` carries the depth. Read both — without the dual
      // path, child rows beyond root all collapse to level 0 and the
      // vertical line cpd (gated on nestLevel > 0) never fires.
      const directLevel = typeof n.level === 'number' ? n.level : undefined
      const tmNode = n.tmNode as { level?: number } | undefined
      const wrappedLevel = typeof tmNode?.level === 'number' ? tmNode.level : undefined
      const rawLevel = directLevel ?? wrappedLevel ?? 0
      const clamped = Math.max(0, Math.min(3, rawLevel))
      props._nestLevel = clamped.toString()
    }
  }
  if (props._state === undefined && el && typeof el.getAttribute === 'function') {
    const ds = el.getAttribute('data-state')
    if (typeof ds === 'string' && ds.length > 0) props._state = ds
  }
}

function resolveComponent(
  el: Walkable,
  ancestorMappedInstances?: ReadonlySet<unknown>,
): ResolvedComponent | undefined {
  // Vue stores its component metadata on the rendered host node via
  // `__vueParentComponent`, which lives on both HTML and SVG elements.
  // detectComponentChain only walks parentElement + that field, so casting
  // here is safe — and SVG nodes (e.g. inline icons) typically aren't Vue
  // components themselves, in which case the chain comes back empty.
  const chain = detectComponentChain(el as HTMLElement)
  if (chain.length === 0) return undefined

  // Try each level from leaf to root. Each level uses its OWN extracted Vue
  // props — HSelectTrigger's `underline: false` is different from HSelect's
  // `theme: 'underline'`, so reusing leaf props at the wrapper level would
  // produce mostly-empty mappings.
  //
  // Dedup against ancestors: when a chain entry's Vue instance was already
  // mapped on an ANCESTOR node of this element, skip it here. This is the
  // overlay→panel case for HModal — overlay and panel both surface the
  // SAME HModal instance (the overlay div wraps the panel in HDS HModal's
  // template), so without dedup the walker would apply HModal mapping at
  // both levels and the plugin would render HModal-inside-HModal. Dedup is
  // by instance identity, so recursive components like HCard-inside-HCard
  // (distinct instances) still get mapped at every level.
  for (const entry of chain) {
    if (ancestorMappedInstances && entry.instance && ancestorMappedInstances.has(entry.instance)) {
      continue
    }
    const enriched = enrichPropsWithSlotText(entry, el)
    const mapping = findRegisteredMapping(entry.name, enriched)
    if (mapping) {
      return { name: entry.name, props: enriched, mapping, instance: entry.instance }
    }
  }

  // Nothing in the chain matched a registered component — keep the leaf's
  // identity so the packet still carries the Vue name (helpful for debugging).
  const leaf = chain[0]
  return {
    name: leaf.name,
    props: enrichPropsWithSlotText(leaf, el),
    mapping: undefined,
    instance: leaf.instance,
  }
}

function extractTokens(
  el: Walkable,
  styles: CSSStyleDeclaration,
  varIndex?: VarIndex,
): TokenRef[] | undefined {
  const classList = Array.from(el.classList)
  const ownTokens = classList.length ? recognizeSemanticTokens(classList) : []

  // `divide-y` / `divide-x` paints a border on each sibling via a `~`
  // selector, so a parent's `divide-{color}` is the effective border colour
  // for THIS child even though the class isn't on this element. Surface it
  // here as a synthetic `border-color` token — but ONLY when this child
  // actually has a non-zero border width on some side. `divide-y` skips the
  // first sibling (via `~`); without that gate the plugin's bindPaintVariable
  // would auto-create a default-weight stroke and visually paint a full box.
  const hasOwnBorderColor = ownTokens.some(t => t.cssProperty === 'border-color')
  const parent = el.parentElement
  const hasComputedBorder =
    pxVal(styles.getPropertyValue('border-top-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-right-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-bottom-width')) > 0 ||
    pxVal(styles.getPropertyValue('border-left-width')) > 0
  const divideTokens = !hasOwnBorderColor && parent && hasComputedBorder
    ? recognizeDivideTokens(Array.from(parent.classList))
    : []

  const tokens = [...ownTokens, ...divideTokens]
  // Figma export captures the currently-rendered state. Modifier-prefixed
  // utilities (`hover:bg-hover`, `md:text-default`, `dark:border-strong`, …)
  // describe styles that may not be active right now — binding them would
  // mis-style static nodes. The recognizer still emits them because the
  // engineer-facing handoff uses that info; we just drop them here.
  const staticOnly = tokens.filter(t => !t.class.includes(':'))
  // Phase 1.4: drop sizing-related tokens at the source. The plugin used to
  // bind these as Figma variables, but the variable value then drove layout
  // instead of the captured pixel value — flex containers reflowed and
  // composites resized away from the captured bbox. Aesthetic tokens (color,
  // typography, shadow) are unaffected because their values don't shape
  // layout.
  const aestheticOnly = staticOnly.filter(t => !SIZING_CSS_PROPERTIES.has(t.cssProperty))
  // Translate Tailwind class names → canonical Figma Variable paths so the
  // packet reads naturally next to Figma's own variable picker
  // (`text-weak` → `text/weak`). Tokens without a known Figma counterpart
  // (typography utilities, shadow utilities, custom roots) keep their
  // original class name — the plugin's style-binder maps those by Tailwind
  // class directly.
  const classTokenRefs: TokenRef[] = aestheticOnly.map(t => ({
    cssProperty: t.cssProperty,
    tokenName: TAILWIND_TO_FIGMA_TOKEN_NAME[t.tokenName] ?? t.tokenName,
  }))

  // CSSOM authored-var lookup. Fills gaps for custom CSS classes that
  // reference palette vars directly (e.g. `.my-text { color: var(--color-
  // gray-600) }`) and the Tailwind v4 `ring-*` / `shadow-*` color path
  // (which writes the color into `--tw-ring-color: var(--color-blue-50)`).
  // Class-based recognition wins per cssProperty — CSSOM only emits tokens
  // for properties no class already covered, so HDS semantic tokens
  // (`text-default`) keep their canonical `text/default` form.
  const cssomTokens = varIndex
    ? extractAuthoredVarTokens(el, classTokenRefs, varIndex)
    : []

  const merged = [...classTokenRefs, ...cssomTokens]
  return merged.length > 0 ? merged : undefined
}

/**
 * Translate authored `var(--color-*)` references on `el` into TokenRefs the
 * plugin can bind. Dedups against `classTokens` so a property already covered
 * by class-based recognition isn't overwritten by a primitive palette token
 * (HDS semantic intent wins over palette literal).
 */
function extractAuthoredVarTokens(
  el: Element,
  classTokens: TokenRef[],
  varIndex: VarIndex,
): TokenRef[] {
  const authored = lookupAuthoredVars(el, varIndex)
  const seenProps = new Set(classTokens.map(t => t.cssProperty))
  const out: TokenRef[] = []
  for (const prop of Object.keys(authored) as AuthoredVarProperty[]) {
    if (seenProps.has(prop)) continue
    const varName = authored[prop]
    if (!varName) continue
    const tokenName = varNameToTokenName(varName)
    if (!tokenName) continue
    out.push({ cssProperty: prop, tokenName })
  }
  return out
}

// CSS properties dropped from token bindings to keep them from driving layout.
const SIZING_CSS_PROPERTIES = new Set<string>([
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'gap', 'row-gap', 'column-gap',
  'border-radius',
  'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-left-radius', 'border-bottom-right-radius',
  'border-width',
  'border-top-width', 'border-right-width',
  'border-bottom-width', 'border-left-width',
  'width', 'height',
  'min-width', 'max-width', 'min-height', 'max-height',
])

// ---------------------------------------------------------------------------
// Visibility filter
//
// Returns true when an element should be excluded from the export tree.
// Called inside walkNode after the bounding rect is computed; returning true
// skips the element and its entire subtree (walkNode returns null).
//
// The rect.width/height === 0 check is guarded by computed style so that
// jsdom environments (where getBoundingClientRect always returns 0×0) don't
// produce false positives on unstyled elements whose computed width is 'auto'.
// ---------------------------------------------------------------------------

/**
 * Returns true when an inline element's computed style implies it should
 * render as its own Figma Frame (with bg/padding/radius/border/shadow)
 * rather than collapse into per-range text styling. Drives the path A vs
 * path B choice for inline-flow parents — see `walkNode`'s inline-flow
 * short-circuit.
 */
export function hasVisibleBoxStyling(styles: CSSStyleDeclaration): boolean {
  const bg = styles.backgroundColor
  // `transparent` keyword, `rgba(..., 0)` with explicit 0 alpha, OR
  // 3-channel rgb() with all zeros are the only "no paint" cases. Anything
  // else (including rgb(255,0,0)) is visible.
  const isTransparent =
    !bg ||
    bg === 'transparent' ||
    /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/.test(bg)
  if (!isTransparent) return true
  if (pxVal(styles.paddingTop) > 0) return true
  if (pxVal(styles.paddingRight) > 0) return true
  if (pxVal(styles.paddingBottom) > 0) return true
  if (pxVal(styles.paddingLeft) > 0) return true
  if (pxVal(styles.borderTopWidth) > 0) return true
  if (pxVal(styles.borderRightWidth) > 0) return true
  if (pxVal(styles.borderBottomWidth) > 0) return true
  if (pxVal(styles.borderLeftWidth) > 0) return true
  if (pxVal(styles.borderTopLeftRadius) > 0) return true
  if (pxVal(styles.borderTopRightRadius) > 0) return true
  if (pxVal(styles.borderBottomRightRadius) > 0) return true
  if (pxVal(styles.borderBottomLeftRadius) > 0) return true
  if (styles.boxShadow && styles.boxShadow !== 'none') return true
  return false
}

/**
 * Elements with intrinsic non-text rendering surfaces. These must always
 * become their own Figma node (image fill, vector, mapped instance, etc.)
 * regardless of their box styling, because Figma's per-range text APIs
 * can't represent their visual content.
 */
export const NON_TEXT_ELEMENTS = new Set([
  'svg', 'img', 'picture', 'canvas', 'video', 'iframe',
  'button', 'input', 'select', 'textarea',
])

/**
 * True when an inline element can be folded into per-range text styling.
 * False for elements with intrinsic non-text rendering or visible box paint.
 */
export function isTextRangeEligible(
  el: Element,
  styles: CSSStyleDeclaration,
): boolean {
  const tag = el.tagName.toLowerCase()
  if (NON_TEXT_ELEMENTS.has(tag)) {
    // Carve-out: a <button> used as an inline text link — purely textual
    // content with no box paint (transparent bg, no padding / border /
    // radius / shadow) — folds into a per-range styled text run rather than
    // becoming its own Figma node. The browser renders such a link as part
    // of the surrounding sentence; a real action button (HButton) carries
    // bg / padding / radius, so hasVisibleBoxStyling traps it on the
    // standalone path. Other intrinsic surfaces (svg/img/input/select/
    // textarea) never qualify. allInlineChildrenAreTextRangeEligible keeps
    // a button with a nested icon (svg) on the standalone path.
    if (
      tag === 'button' &&
      !hasVisibleBoxStyling(styles) &&
      allInlineChildrenAreTextRangeEligible(el)
    ) {
      return true
    }
    return false
  }
  if (hasVisibleBoxStyling(styles)) return false
  return true
}

const INLINE_DISPLAYS = new Set(['inline', 'inline-block', 'inline-flex'])

/**
 * Classify an element as an inline-flow container — its children are some
 * mix of text nodes and inline-display elements (no block-level children),
 * AND there is rendered text content somewhere (so the parent really is a
 * paragraph, not a chrome wrapper).
 *
 * Returns false when:
 *   - any element child is non-inline-display (block child kills inline flow);
 *   - the element has no element children (it's just a text leaf — keep using
 *     the `text:` fast path);
 *   - none of the direct text + inline descendants carry non-whitespace text
 *     (a wrapper full of decorative empty spans isn't a paragraph).
 */
export function isInlineFlowContainer(el: Element): boolean {
  let sawText = false
  let sawInline = false
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent ?? '')
      if (t.trim().length > 0) sawText = true
      // whitespace-only text nodes between elements are ignored
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as Element
      const display = window.getComputedStyle(childEl).display
      if (!INLINE_DISPLAYS.has(display)) return false
      sawInline = true
    }
    // comments / processing instructions: ignored
  }
  // Must contain inline elements AND have actual text content somewhere —
  // either at this level or inside a descendant.
  if (!sawInline) return false
  if (sawText) return true
  return (el.textContent ?? '').trim().length > 0
}

/**
 * Walk every inline element descendant of `el` and return false the moment
 * any one of them fails `isTextRangeEligible`. Drives path A vs path B
 * routing for an already-classified inline-flow container.
 */
export function allInlineChildrenAreTextRangeEligible(el: Element): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const childEl = node as Element
    const childStyles = window.getComputedStyle(childEl)
    if (!isTextRangeEligible(childEl, childStyles)) return false
    // Recurse — nested inline descendants must also be eligible.
    if (!allInlineChildrenAreTextRangeEligible(childEl)) return false
  }
  return true
}

/**
 * Depth-first build a flat list of TextSegments for an inline-flow container.
 * Each segment owns the resolved computed style of its parent element —
 * CSS inheritance (bold inside italic, color from ancestor) is already
 * applied by the browser, so segments don't merge styles manually.
 *
 * Whitespace handling: `Text.nodeValue` preserves source whitespace
 * verbatim (newlines + indentation from the template). CSS only collapses
 * at LAYOUT time, not in the DOM. We mimic the browser's collapsing
 * rules in `normalizeSegmentWhitespace` after recursion: collapse
 * whitespace runs to single space, dedupe cross-boundary whitespace,
 * and trim leading/trailing space at the paragraph edges.
 *
 * `<br>` becomes a literal `\n` segment.
 * `<a href>` ancestors propagate their href to descendant segments.
 */
export function buildSegments(
  el: Element,
  ancestorHref?: string,
  inheritedTextTokens?: TokenRef[],
  ancestorComputedColor?: string,
): TextSegment[] {
  const raw = buildSegmentsRaw(el, ancestorHref, inheritedTextTokens, ancestorComputedColor)
  return normalizeSegmentWhitespace(raw)
}

function buildSegmentsWithColor(
  el: Element,
  ancestorHref: string | undefined,
  inheritedTextTokens: TokenRef[] | undefined,
  ancestorComputedColor: string,
): TextSegment[] {
  return buildSegments(el, ancestorHref, inheritedTextTokens, ancestorComputedColor)
}

/**
 * Mimic CSS `white-space: normal` collapsing across the flat segment list:
 *   1. Inside each text segment, collapse runs of whitespace to one space
 *      (preserve `\n` segments from `<br>` verbatim).
 *   2. If segment[i] ends with a space AND segment[i+1] starts with a space,
 *      drop the leading space on segment[i+1] (browsers dedupe at inline
 *      box boundaries).
 *   3. Trim the leading space of the first segment and the trailing space
 *      of the last (paragraph-edge trim).
 *   4. Drop any segments whose text became empty.
 */
function normalizeSegmentWhitespace(segments: TextSegment[]): TextSegment[] {
  const norm: TextSegment[] = segments.map(s =>
    s.text === '\n' ? s : { ...s, text: s.text.replace(/[\s ]+/g, ' ') },
  )
  for (let i = 1; i < norm.length; i++) {
    const prev = norm[i - 1]!
    const cur = norm[i]!
    if (prev.text === '\n' || cur.text === '\n') continue
    if (prev.text.endsWith(' ') && cur.text.startsWith(' ')) {
      norm[i] = { ...cur, text: cur.text.slice(1) }
    }
  }
  if (norm.length > 0) {
    const first = norm[0]!
    if (first.text !== '\n') norm[0] = { ...first, text: first.text.replace(/^ /, '') }
    const last = norm[norm.length - 1]!
    if (last.text !== '\n') norm[norm.length - 1] = { ...last, text: last.text.replace(/ $/, '') }
  }
  return norm.filter(s => s.text.length > 0)
}

function buildSegmentsRaw(
  el: Element,
  ancestorHref?: string,
  inheritedTextTokens?: TokenRef[],
  ancestorComputedColor?: string,
): TextSegment[] {
  const out: TextSegment[] = []
  const ownStyles = window.getComputedStyle(el)
  const ownTokens = extractTokens(el as Walkable, ownStyles) ?? []
  const ownTextTokens = ownTokens.filter(t =>
    TEXT_INHERITABLE_CSS_PROPERTIES.has(t.cssProperty),
  )
  const ownProps = new Set(ownTextTokens.map(t => t.cssProperty))
  // Only inherit color tokens when the computed color matches the ancestor's.
  // If the child has a different computed color (more specific CSS rule), use
  // the raw color instead — the inherited token would override the correct
  // computed value in the renderer's applyColorToken pass.
  const ownComputedColor = ownStyles.color
  const colorMatchesAncestor = !ancestorComputedColor ||
    normalizeColorForComparison(ownComputedColor) === normalizeColorForComparison(ancestorComputedColor)
  const inheritFromAbove = (inheritedTextTokens ?? []).filter(t => {
    if (!ownProps.has(t.cssProperty)) {
      // Don't inherit color token if the computed colors differ
      if (t.cssProperty === 'color' && !colorMatchesAncestor) return false
      return true
    }
    return false
  })
  const segmentTokens = [...ownTextTokens, ...inheritFromAbove]
  const computed = extractComputedStyles(el as Walkable, ownStyles)

  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? ''
      if (text.length === 0) continue
      out.push({
        text,
        computed,
        ...(segmentTokens.length > 0 && { tokens: segmentTokens }),
        ...(ancestorHref && { href: ancestorHref }),
      })
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as Element
      const tag = childEl.tagName.toLowerCase()
      if (tag === 'br') {
        out.push({
          text: '\n',
          computed,
          ...(segmentTokens.length > 0 && { tokens: segmentTokens }),
          ...(ancestorHref && { href: ancestorHref }),
        })
        continue
      }
      const nextHref = tag === 'a'
        ? (childEl as HTMLAnchorElement).getAttribute('href') ?? ancestorHref
        : ancestorHref
      // Recursive call goes through the RAW builder — normalization runs
      // once at the top level, not on each nested fragment. Pass this
      // element's computed color so children can compare for inheritance.
      const nested = buildSegmentsRaw(childEl, nextHref ?? undefined, segmentTokens, ownComputedColor)
      for (const seg of nested) out.push(seg)
    }
  }

  return out
}

// CSS visibility taxonomy:
//   display: none       → no box generated; nothing to walk.
//   visibility: hidden  → box generated, layout-relevant, just unpainted.
//                         MUST emit so auto-layout reconciliation sees the
//                         spacer's size (e.g. HTreeNode leaf indent).
//   opacity: 0          → box + layout-relevant, just unpainted. Treated like
//                         visibility:hidden for capture; designers re-enable
//                         opacity in Figma when the prototype intentionally
//                         fades content in/out.
function isLayoutRemoved(s: CSSStyleDeclaration, rect: DOMRect): boolean {
  if (s.display === 'none') return true
  // Flex-grow spacers (e.g. `<div class="flex-1"></div>`) often have rect
  // height/width = 0 because they have no content, but they're layout-relevant
  // — they push siblings apart. Don't filter them.
  if (parseFloat(s.flexGrow) > 0) return false
  // 0×0 bounding rect with explicit 0 width/height: not in layout.
  if (rect.width === 0 || rect.height === 0) {
    if (s.width === '0px' || s.height === '0px') return true
  }
  return false
}

function isPaintSuppressed(s: CSSStyleDeclaration): boolean {
  if (s.visibility === 'hidden' || s.visibility === 'collapse') return true
  if (parseFloat(s.opacity) === 0) return true
  return false
}

// ---------------------------------------------------------------------------
// Node counter — shared mutable counter for async walker
// ---------------------------------------------------------------------------

let _nodeId = 0
function nextNodeId(): string {
  return `n${++_nodeId}`
}

// ---------------------------------------------------------------------------
// Core recursive walker
// ---------------------------------------------------------------------------

/**
 * CSS-inherited text properties. The renderer can only bind a `color` / `font`
 * variable when its token sits on the TEXT node that renders the actual text —
 * a token on a FRAME with no own text is silently dropped by `bindTokens`. CSS
 * cascades these properties down from ancestors via inheritance, so we mirror
 * that during the walk: pass each level's own-or-inherited tokens downward,
 * and when we reach a text-bearing element with no own equivalent, attach the
 * inherited token so the renderer can bind the variable.
 *
 * Without this, `<div class="text-gray-700"><p>hello</p></div>` would emit the
 * P node with no `color` token, so the text renders as raw rgb(55, 65, 81)
 * instead of the `Light/Gray/700` variable.
 */
const TEXT_INHERITABLE_CSS_PROPERTIES = new Set(['color', 'font'])

async function walkNode(
  el: Walkable,
  parentRect: { left: number; top: number },
  depth: number,
  opts: WalkOptions,
  counter: { count: number },
  inheritedTextTokens?: TokenRef[],
  ancestorComputedColor?: string,
  // Vue instances already mapped on an ancestor node; passed through so
  // descendants skip surfacing the same mapping (overlay→panel HModal case).
  ancestorMappedInstances?: ReadonlySet<unknown>,
): Promise<FigmaExportNode | null> {
  // Depth guard
  if (depth > FIGMA_EXPORT_LIMITS.depthMax) return null

  // Node count guard
  if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) return null

  // Read computed style once
  const styles = window.getComputedStyle(el)
  const rect = el.getBoundingClientRect()

  // Skip layout-removed elements (display:none, zero-sized) and their entire
  // subtrees BEFORE incrementing the counter — those nodes consume no
  // browser layout so they must not consume slots from the nodesMax budget.
  // Paint-suppressed elements (visibility:hidden, opacity:0) DO consume
  // layout space per CSS spec — fall through and emit them with the
  // `paintSuppressed` flag set so the renderer can drop their paint.
  if (isLayoutRemoved(styles, rect)) return null
  const paintSuppressed = isPaintSuppressed(styles)

  counter.count++

  // Yield every 100 nodes to avoid blocking the main thread
  if (counter.count % 100 === 0) {
    await new Promise<void>(r => requestAnimationFrame(() => r()))
  }

  // Rect is PARENT-relative so Figma can set child.x/y directly without
  // double-applying the parent's offset. Figma frames are parent-relative.
  const nodeRect = {
    x: Math.round(rect.left - parentRect.left),
    y: Math.round(rect.top - parentRect.top),
    w: Math.round(rect.width),
    h: Math.round(rect.height),
  }

  let tokens = extractTokens(el, styles, opts._varIndex)
  const resolved = resolveComponent(el, ancestorMappedInstances)
  const vueComponent = resolved
    ? { name: resolved.name, props: resolved.props }
    : undefined
  const mapping = resolved?.mapping
  // Popper masters (Menu Container, HPopover) carry their border + shadow on
  // the HDS-internal template (`border-gray-300` / `shadow-md`). Those
  // resolve to primitive tokens (`Light/Gray/300`, `shadow-md`) and would
  // otherwise be applied as overrides on the mapped instance — visually
  // identical to the master's semantic `border/default` but a real swap in
  // Figma. Master owns the chrome; drop the tokens here.
  if (tokens && mapping && POPPER_FIGMA_KEYS.has(mapping.figmaKey)) {
    tokens = undefined
  }
  // Popper masters are authored at a fixed placeholder width, but the live
  // instance sizes to its anchor / content (Menu Container → Select/Dropdown
  // trigger width; HPopover → anchor / content). Carry the captured WIDTH
  // through `instanceSize` so the plugin calls `inst.resize(...)` after
  // creation. Height intentionally omitted — it must keep HUG so the slot
  // content drives it; setting `h` would lock the popper regardless of body.
  if (mapping && !mapping.instanceSize &&
      (POPPER_FIGMA_KEYS.has(mapping.figmaKey) || CAPTURE_WIDTH_FIGMA_KEYS.has(mapping.figmaKey))) {
    mapping.instanceSize = { w: nodeRect.w }
  }
  // Build the mapped-instances set we pass to children. Only seed it from the
  // parent set if a mapping was actually attached here (no need to extend
  // the closure otherwise) — this keeps the common case allocation-free.
  const mappedInstancesForChildren: ReadonlySet<unknown> | undefined =
    mapping && resolved?.instance
      ? new Set<unknown>([
          ...(ancestorMappedInstances ?? []),
          resolved.instance,
        ])
      : ancestorMappedInstances
  // Class list — the Figma plugin reads Tailwind sizing utilities (`w-*`,
  // `h-*`, `flex-1`, `w-full`, …) directly from here to decide per-axis
  // FIXED/FILL/HUG, since computed pixel values can't distinguish an
  // explicit dimension from `auto`.
  const classList = Array.from(el.classList)

  // Phase 1.3: `computed` is always present. Previously skipped for full+full
  // mapped nodes (sealed instances never need computed styles), but Phase 1.2
  // unsealed mapped nodes — the plugin may clone any subtree in default mode
  // or as a smart-mode fallback, so it needs computed uniformly.
  const computed = extractComputedStyles(el, styles)

  // Augment `tokens` with CSS-inherited color/font from ancestors when this
  // node lacks its own equivalent. Always pass own-or-inherited downward so
  // the cascade reaches the actual text-bearing descendant.
  const ownTextTokens = (tokens ?? []).filter(t => TEXT_INHERITABLE_CSS_PROPERTIES.has(t.cssProperty))
  const ownTextProps = new Set(ownTextTokens.map(t => t.cssProperty))
  // Only inherit color tokens when the computed color matches the ancestor's.
  // If the child has its own different computed color (more specific CSS rule
  // OR custom class that doesn't match any HDS token), use the raw computed
  // color instead — the inherited token would resolve to a Figma variable and
  // override the correct color in the renderer. Example: a green badge with
  // `style="color: rgb(21, 128, 61)"` inside a `text-default` paragraph must
  // not inherit `text/default` or it renders as the parent's dark gray.
  const ownComputedColor = styles.color
  const colorMatchesAncestor = !ancestorComputedColor ||
    normalizeColorForComparison(ownComputedColor) === normalizeColorForComparison(ancestorComputedColor)
  const inheritFromAbove = (inheritedTextTokens ?? []).filter(t => {
    if (ownTextProps.has(t.cssProperty)) return false
    if (t.cssProperty === 'color' && !colorMatchesAncestor) return false
    return true
  })
  // The set we propagate to children: own takes priority per cssProperty,
  // gaps fall through to whatever came from above.
  const textTokensForChildren: TokenRef[] = [...ownTextTokens, ...inheritFromAbove]

  const node: FigmaExportNode = {
    id: nextNodeId(),
    tag: el.tagName.toLowerCase(),
    rect: nodeRect,
    computed,
    ...(tokens && { tokens }),
    ...(classList.length > 0 && { classes: classList }),
    ...(vueComponent && { vueComponent }),
    ...(mapping && { mapping }),
    ...(paintSuppressed && { paintSuppressed: true }),
    children: [],
  }

  // Register this element → its FigmaExportNode in the walk-scoped map so the
  // slot-content capture below can look up slot vnodes whose `.el` lives
  // anywhere in the subtree (HDS components nest slot content inside a
  // wrapper element, so direct-child lookup is insufficient).
  opts._elNodeMap?.set(el, node)

  // Text content (PII gate)
  if (opts.includeTextContent) {
    const text = extractDirectText(el)
    if (text) node.text = text
  }

  // If this element carries direct text, attach inherited color/font tokens
  // it doesn't already define. Covers both rendering paths:
  //   - TEXT leaf       (text + no element children) → token binds to the
  //                      TextNode's fills directly via bindTokens
  //   - synthetic text  (text + element children)    → appendSyntheticTextChild
  //                      filters parent tokens for color/font onto the
  //                      synthetic TextNode
  if (node.text && inheritFromAbove.length > 0) {
    node.tokens = [...(node.tokens ?? []), ...inheritFromAbove]
  }

  // Inline SVG source (structural, not PII — but gated the same way).
  //
  // Pipeline:
  //   1. flatten — resolve <use href="#id"> sprite refs, url(#id) defs, and
  //      currentColor against the LIVE DOM. The output is self-contained
  //      vector XML that no longer depends on host-page context.
  //   2. scrub — strip <style> / <foreignObject> / <filter> constructs Figma
  //      can't render. Run after flatten so any defs we just inlined that
  //      happen to be unsupported get stripped consistently.
  if (opts.includeSvgSource && el.tagName.toLowerCase() === 'svg') {
    const flattened = flattenSvgForCapture(el as unknown as SVGElement)
    if (flattened.length <= FIGMA_EXPORT_LIMITS.svgMax) {
      node.svgSource = scrubSvgForFigma(flattened)
      // SVGs colored via `currentColor` (the default pattern for HDS /
      // @holistics/icon icons and Vue scoped-CSS SVGs) take their paint from
      // the inherited `color`. When that color resolves to a recognized HDS
      // token, hand the plugin both the rgb (so it can identify the matching
      // paints in the createNodeFromSvg result) and the token (so it can
      // rebind those paints to the right Figma Variable). Drops to the raw
      // baked rgb when no ancestor color token is recognized.
      const colorToken = textTokensForChildren.find(t => t.cssProperty === 'color')
      if (colorToken && styles.color) {
        node.svgInheritColor = {
          rgb: styles.color,
          token: colorToken.tokenName,
        }
      }
    }
  }

  // Image src — cheap to capture, lets the destination renderer show a
  // labelled placeholder or attempt its own fetch. No PII gate since the URL
  // itself isn't sensitive (the rendered pixels would be, but those need a
  // separate fetch step we don't perform here).
  if (el.tagName.toLowerCase() === 'img') {
    const src = (el as HTMLImageElement).src
    if (src && !src.startsWith('data:')) {
      node.imageSrc = src
      // For SVG URLs, fetch the XML so the destination can render via
      // createNodeFromSvg (vectors stay editable, no raster fallback).
      // Strategy:
      //   1. Try a direct browser fetch — works when the CDN sets CORS.
      //   2. Fall back to the same-origin Nuxt proxy at
      //      /api/figma-svg-proxy?url=... which refetches server-side.
      // Skips silently if both fail; the plugin then shows a labelled
      // placeholder so designers know which assets need attention.
      if (/\.svg($|\?)/i.test(src)) {
        const xml = await fetchSvgWithFallback(src)
        if (xml && xml.length <= FIGMA_EXPORT_LIMITS.svgMax) {
          node.svgSource = scrubSvgForFigma(xml)
        }
      }
    }
  }

  // CSS `background-image: url(*.svg)` — Figma's createImageAsync doesn't
  // support SVG URLs, so we reuse the existing inline-SVG pipeline:
  // fetch + scrub the XML at walk time, stash on the node, and the renderer
  // creates a synthetic createNodeFromSvg child positioned absolutely
  // behind walked content. Only the first SVG url() layer is captured —
  // multi-layer SVG backgrounds are rare; if a real prototype needs them,
  // this can become an array.
  if (node.computed.backgroundImage) {
    const svgUrlMatch = node.computed.backgroundImage.match(
      /url\(\s*['"]?([^'")]+\.svg(?:\?[^'")]*)?)['"]?\s*\)/i,
    )
    if (svgUrlMatch) {
      const xml = await fetchSvgWithFallback(svgUrlMatch[1]!)
      if (xml && xml.length <= FIGMA_EXPORT_LIMITS.svgMax) {
        node.backgroundSvgSource = scrubSvgForFigma(xml)
      }
    }
  }

  // Recurse into children — pass THIS node's absolute rect so each child's
  // nodeRect comes out parent-relative. SVG nodes are intentionally NOT
  // recursed because their inline XML (svgSource) already encodes the full
  // vector content; per-element walking would produce empty frames per
  // <path>/<g>/etc. with no useful structure.
  //
  // Pseudo-elements (::before, ::after) are NOT in the DOM, so a child loop
  // misses them. We emit synthetic FigmaExportNode children for each visible
  // pseudo using its computed styles + computed `content`. Order matches
  // CSS painter rules: ::before comes first, ::after last — so the
  // renderer's auto-layout flows them at the same positions a browser would.
  const thisAbsRect = { left: rect.left, top: rect.top }
  const children: FigmaExportNode[] = []
  const isSvg = el.tagName.toLowerCase() === 'svg'

  // List item marker — `::marker` pseudo-element on any element whose computed
  // `display` is `list-item`. We deliberately don't shortcut on `tag === 'li'`:
  // prototypes routinely override `<li>` to `display: flex/grid/block` (using
  // the LI purely for semantics) and the browser then renders NO marker. Must
  // be captured BEFORE the rich-text short-circuit so list items with inline
  // content still get their markers.
  if (!isSvg) {
    const marker = walkListMarker(el, rect, styles)
    if (marker) children.push(marker)
  }

  // Phase 2b — inline-flow short-circuit. When the element's children are a
  // mix of text + inline-display elements, emit richText (path A or B) and
  // skip the element-children recursion. Mapped nodes stay on the normal
  // path (they own their own structure via the registry).
  // Pass this element's computed color so child segments can compare for
  // color token inheritance — if a child has a different computed color,
  // it should use its raw color rather than inheriting the parent's token.
  const elComputedColor = styles.color
  if (!isSvg && !mapping && isInlineFlowContainer(el)) {
    if (allInlineChildrenAreTextRangeEligible(el)) {
      const segments = buildSegments(el, undefined, textTokensForChildren, elComputedColor)
      node.richText = { kind: 'segments', segments }
    } else {
      const lines = await measureLines(
        el,
        thisAbsRect,
        depth,
        opts,
        counter,
        textTokensForChildren,
        elComputedColor,
      )
      node.richText = { kind: 'lines', lines }
    }
    node.children = children  // Include marker if present
    return node
  }

  if (!isSvg) {
    const before = walkPseudoElement(el, '::before', rect)
    if (before) children.push(before)

    for (const child of Array.from(el.children)) {
      if (isDenylisted(child)) continue
      // Recurse both HTML and SVG element children. The previous
      // `instanceof HTMLElement` check silently dropped any inline SVG
      // (decorative icons, glyphs, illustrations) so cloned subtrees came
      // out blank wherever the source had vector content.
      if (!(child instanceof HTMLElement) && !(child instanceof SVGElement)) continue

      const childNode = await walkNode(child, thisAbsRect, depth + 1, opts, counter, textTokensForChildren, ownComputedColor, mappedInstancesForChildren)
      if (childNode) children.push(childNode)

      if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) break
    }

    const after = walkPseudoElement(el, '::after', rect)
    if (after) children.push(after)
  }

  node.children = children

  // Non-blur, non-drop-shadow filter functions (grayscale, brightness,
  // contrast, saturate, hue-rotate, invert, sepia) lose fidelity on the
  // destination — Figma has no native equivalent. Warn once so prototype
  // owners notice; the raster fallback we used to emit produced uneditable
  // baked-in pixels at the wrong scale, which was worse than rendering the
  // un-filtered colors.
  const filterRaw = node.computed.filter
  if (filterRaw && hasUnsupportedFilter(filterRaw)) {
    console.warn(
      `[figma-export] unsupported filter '${filterRaw}' on <${node.tag}> — ` +
      `Figma can only render blur() / drop-shadow(); other filter functions ` +
      `will paint without the effect applied.`,
    )
  }

  // Mapped components are NO LONGER sealed (Phase 1.2). The walker emits both
  // `mapping` AND `children` so the plugin can choose per-node + mode: smart
  // mode renders the editable HDS instance; default mode (or fallback) clones
  // the walked subtree. Without this, fallback paths render empty composites
  // (e.g., HModal body content missing when the instance can't be reconciled).

  // Phase 4 / 4b: populate slot-content overrides with captured slot children
  // so the plugin's smart-mode dispatch can fill the Figma SLOT after creating
  // the instance. findRegisteredMapping already declared each slot-content
  // entry with `nodes: []`; the walker fills them now that children are walked.
  //
  // 4b fix: capture ONLY the Vue default-slot vnode roots, not the full DOM
  // children array. HDS components like HModal/HDrawer/HCollapsible render
  // their slot contents inside a body wrapper (sibling of header/footer
  // chrome), so a blind clone of direct children would duplicate the
  // component's own chrome into its slot. The slot subset is identified by
  // walking `instance.slots.default()` vnodes and matching their root
  // elements against the walk-scoped `_elNodeMap` — the slot element can sit
  // ANYWHERE in the subtree (typically inside a wrapper one or two levels
  // deeper than the component root), which is why we look it up in the
  // full-subtree map rather than the direct-children list.
  //
  // We structuredClone so the slot-fill path and the clone fallback don't
  // share child node identities — the plugin renders the slot subtree inside
  // the instance's SlotNode and may also clone the same subtree on bbox
  // mismatch; mutating shared refs (e.g. assigning Figma node ids) during one
  // render would corrupt the other.
  // HModal `#description` slot → Header `↳ Description` rich-text override.
  // The Header description TEXT cpd is normally fed by the `description` prop;
  // when rich content is passed via the slot instead, thread its captured
  // richText (segments) onto the Header so the link/bold styling lands in the
  // header rather than as standalone body nodes. We locate the rendered
  // paragraph by matching the slot's plain text against the already-walked
  // subtree (the slot's `.el` is unavailable on a fresh slot call). Computed
  // before the default-slot capture so the same node is excluded from the body.
  let descriptionNode: FigmaExportNode | undefined
  if (mapping && resolved && resolved.name === 'HModal') {
    const descText = extractNamedSlotPlainText(resolved.instance, 'description')
    if (descText) {
      descriptionNode = findOwnTextNode(node, descText)
      if (descriptionNode) {
        const segments = collectNodeTextSegments(descriptionNode)
        if (segments && segments.length > 0) {
          attachHeaderRichTextOverride(node, '↳ Description', segments)
        }
      }
    }
  }

  if (mapping && resolved && mapping.slotOverrides) {
    const slotContentMappings = findSlotContentMappings(resolved.name)
    if (slotContentMappings.length > 0) {
      const slotEls = getDefaultSlotEls(resolved.instance)
      const slotChildren: FigmaExportNode[] = []
      // Iterate `slotEls` to preserve vnode order (Set keeps insertion order,
      // and `default()` returns vnodes in template order).
      for (const slotEl of slotEls) {
        const slotNode = opts._elNodeMap?.get(slotEl)
        if (!slotNode) continue
        // The `#description` slot can surface in this consumer-ctx set too —
        // it's routed to the Header description above, so keep it out of the
        // body Slot to avoid rendering it twice.
        if (slotNode === descriptionNode) continue
        slotChildren.push(slotNode)
      }
      // Menu Container (HSelectOptions / HDropdownOptions / HDropdown) renders
      // its rows internally from `options[]` (a prop, not a user-authored
      // slot), so the ctx-filtered slot walk above returns empty. The
      // per-option components (HSelectOption / HDropdownOptionDefault /
      // HDropdownOptionGroup / HDropdownOptionDivider) are still present in
      // the walked subtree — collect them as the slot content. Stop
      // descending into a row once matched so its inner subtree stays
      // attached to the row, not promoted alongside its siblings.
      if (slotChildren.length === 0 && mapping.figmaKey === MENU_CONTAINER_FIGMA_KEY) {
        collectMenuRowDescendants(node, slotChildren)
      }
      for (const sc of slotContentMappings) {
        const existing = mapping.slotOverrides[sc.slotIdentifier]
        if (existing && existing.type === 'slot-content') {
          existing.nodes = structuredClone(slotChildren)
        }
      }
    }
  }

  return node
}

// ---------------------------------------------------------------------------
// Phase 2b — measureLines (path B walker)
// ---------------------------------------------------------------------------

type LineBucket = {
  /** items + their document-coord rect (converted to line-relative on emit) */
  items: Array<{ item: TextLineItemWithoutRect; rect: { left: number; top: number; right: number; bottom: number } }>
  rect: { left: number; top: number; right: number; bottom: number }
}

type TextLineItemWithoutRect =
  | Omit<Extract<TextLineItem, { kind: 'text' }>, 'rect'>
  | Omit<Extract<TextLineItem, { kind: 'inline' }>, 'rect'>

const LINE_GROUP_TOLERANCE_PX = 1

/**
 * Two rects are on the same visual line when their vertical ranges OVERLAP
 * — comparing `top` alone fails for inline-block content that protrudes
 * above the text baseline (e.g. a pill with padding has top=−2, bottom=22
 * while the surrounding text run has top=3, bottom=20). Both occupy the
 * same baseline but their bbox tops differ. Overlap captures their
 * coexistence on a single line of inline flow. Strictly-touching ranges
 * (a.bottom == b.top) are NOT considered overlapping — that's the boundary
 * between two adjacent lines.
 */
function verticallyOverlaps(
  a: { top: number; bottom: number },
  b: { top: number; bottom: number },
): boolean {
  return a.top < b.bottom && a.bottom > b.top
}

/**
 * Measure browser line boxes for an inline-flow container by reading
 * Range rects per text node and getBoundingClientRect per inline element.
 * Items are bucketed by rounded `top` (±1px to absorb sub-pixel jitter)
 * and returned as TextLines ordered top-to-bottom.
 *
 * Inline elements with their own subtree are walked through `walkNode` so
 * their FigmaExportNode lands in `item.node` and the renderer can dispatch
 * via the existing fallback / instance paths.
 */
export async function measureLines(
  el: Element,
  parentRect?: { left: number; top: number },
  depth: number = 0,
  opts: WalkOptions = {},
  counter: { count: number } = { count: 0 },
  inheritedTextTokens?: TokenRef[],
  ancestorComputedColor?: string,
): Promise<TextLine[]> {
  const baseRect = el.getBoundingClientRect()
  const originLeft = parentRect?.left ?? baseRect.left
  const originTop = parentRect?.top ?? baseRect.top
  const buckets: LineBucket[] = []
  // Track this element's color for child comparisons
  const elStyles = window.getComputedStyle(el)
  const elComputedColor = elStyles.color

  const addToBucket = (
    rect: { left: number; top: number; right: number; bottom: number } | DOMRect,
    item: TextLineItemWithoutRect,
  ) => {
    // DOMRect's left/top/right/bottom are prototype getters (NOT own
    // properties) — `{ ...domRect }` would drop them, leave `undefined`,
    // propagate NaN through subtraction, then JSON.stringify converts NaN
    // to null. Read the four fields explicitly so plain-object literals
    // and DOMRect instances both work.
    const left = rect.left
    const top = rect.top
    const right = rect.right
    const bottom = rect.bottom
    const itemRect = { left, top, right, bottom }
    // Find an existing bucket whose vertical range overlaps with this item's
    // — this groups inline-block pills (top=0, bottom=24) with surrounding
    // text runs (top=3, bottom=20) onto the same line. Fall back to ±1px
    // top equality when the item has 0 height (e.g. virtual fallback rect).
    const probe = { top, bottom }
    const bucket =
      bottom > top
        ? buckets.find(b => verticallyOverlaps(probe, b.rect))
        : buckets.find(b => Math.abs(b.rect.top - top) <= LINE_GROUP_TOLERANCE_PX)
    if (bucket) {
      bucket.items.push({ item, rect: itemRect })
      bucket.rect.left = Math.min(bucket.rect.left, left)
      bucket.rect.top = Math.min(bucket.rect.top, top)
      bucket.rect.right = Math.max(bucket.rect.right, right)
      bucket.rect.bottom = Math.max(bucket.rect.bottom, bottom)
    } else {
      buckets.push({ items: [{ item, rect: itemRect }], rect: { left, top, right, bottom } })
    }
  }

  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? ''
      if (text.length === 0) continue
      const sliced = sliceTextByLine(node)
      if (sliced.length === 0) {
        // No layout info (jsdom) — emit the whole text on a single virtual line.
        addToBucket(
          { left: 0, top: 0, right: text.length, bottom: 0 },
          { kind: 'text', segments: [textSegmentFromTextNode(node, text, el, inheritedTextTokens, elComputedColor)] },
        )
        continue
      }
      for (const piece of sliced) {
        addToBucket(piece.rect, {
          kind: 'text',
          segments: [textSegmentFromTextNode(node, piece.text, el, inheritedTextTokens, elComputedColor)],
        })
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as Element
      const childStyles = window.getComputedStyle(childEl)
      const eligible = isTextRangeEligible(childEl, childStyles)
      if (eligible) {
        // Pure-text-styled element on path B (because some sibling forced
        // path B). Treat its rect as a text item with the element's own
        // computed styling carried via buildSegments.
        const rect = childEl.getBoundingClientRect()
        addToBucket(rect, {
          kind: 'text',
          segments: buildSegmentsWithColor(childEl, undefined, inheritedTextTokens, elComputedColor),
        })
      } else {
        // Opaque inline node — run the existing walker for the subtree.
        // Pass elComputedColor so walkNode can compare and skip inheriting
        // color tokens when the child has a different computed color
        // (e.g. a green/red badge inside a text-default paragraph).
        const walked = await walkNode(
          childEl as Walkable,
          { left: originLeft, top: originTop },
          depth + 1,
          opts,
          counter,
          inheritedTextTokens,
          elComputedColor,
        )
        if (walked) {
          const rect = childEl.getBoundingClientRect()
          addToBucket(rect, { kind: 'inline', node: walked })
        }
      }
    }
  }

  buckets.sort((a, b) => a.rect.top - b.rect.top)
  return buckets.filter(bucketHasRenderableContent).map(b => {
    // Sort items left-to-right within the bucket so the rendered order
    // matches document inline-flow order.
    const sortedItems = [...b.items].sort((a, c) => a.rect.left - c.rect.left)
    return {
      rect: {
        x: Math.round(b.rect.left - originLeft),
        y: Math.round(b.rect.top - originTop),
        w: Math.round(b.rect.right - b.rect.left),
        h: Math.round(b.rect.bottom - b.rect.top),
      },
      items: sortedItems.map(({ item, rect }): TextLineItem => ({
        ...item,
        // Item rect is line-relative — the renderer positions items
        // absolutely inside the row using these coordinates, preserving
        // browser-captured gaps without relying on auto-layout spacing.
        rect: {
          x: Math.round(rect.left - b.rect.left),
          y: Math.round(rect.top - b.rect.top),
          w: Math.round(rect.right - rect.left),
          h: Math.round(rect.bottom - rect.top),
        },
      } as TextLineItem)),
    }
  })
}

/**
 * A line bucket is renderable when it has at least one inline item or one text
 * item carrying a non-whitespace glyph. Wrapped list items (and other
 * marker/whitespace artifacts) can produce a leading line box whose only item
 * is empty/whitespace text — emitting it as a `lines` entry makes the renderer
 * create a phantom empty TextNode at the top of the paragraph, pushing the
 * real content down and misaligning the block. Drop those buckets here.
 */
function bucketHasRenderableContent(b: LineBucket): boolean {
  return b.items.some(({ item }) => {
    if (item.kind !== 'text') return true
    return item.segments.some(s => s.text.trim().length > 0)
  })
}

function textSegmentFromTextNode(
  _textNode: Node,
  text: string,
  parentEl: Element,
  inheritedTextTokens?: TokenRef[],
  ancestorComputedColor?: string,
): TextSegment {
  const ownStyles = window.getComputedStyle(parentEl)
  const ownTokens = extractTokens(parentEl as Walkable, ownStyles) ?? []
  const ownTextTokens = ownTokens.filter(t =>
    TEXT_INHERITABLE_CSS_PROPERTIES.has(t.cssProperty),
  )
  const ownProps = new Set(ownTextTokens.map(t => t.cssProperty))
  // Only inherit color tokens when the computed color matches the ancestor's.
  const ownComputedColor = ownStyles.color
  const colorMatchesAncestor = !ancestorComputedColor ||
    normalizeColorForComparison(ownComputedColor) === normalizeColorForComparison(ancestorComputedColor)
  const inheritFromAbove = (inheritedTextTokens ?? []).filter(t => {
    if (!ownProps.has(t.cssProperty)) {
      if (t.cssProperty === 'color' && !colorMatchesAncestor) return false
      return true
    }
    return false
  })
  const segmentTokens = [...ownTextTokens, ...inheritFromAbove]
  return {
    // Collapse whitespace runs to one space, then fully trim leading +
    // trailing whitespace. The item's rect is already the GLYPH bbox
    // (see sliceTextByLine), so the rendered TextNode glyphs in Figma
    // should match that bbox exactly — segment text must not contain
    // edge whitespace that would shift glyphs out of the bbox.
    text: text.replace(/[\s ]+/g, ' ').trim(),
    computed: extractComputedStyles(parentEl as Walkable, ownStyles),
    ...(segmentTokens.length > 0 && { tokens: segmentTokens }),
  }
}

type SlicedTextPiece = {
  text: string
  rect: { left: number; top: number; right: number; bottom: number }
}

/**
 * Slice a text node into per-line pieces by walking characters and grouping
 * by the integer `top` of each character's rect. Per-character Range
 * setStart/setEnd + getBoundingClientRect is O(n) but accurate across
 * proportional fonts and bidi runs.
 *
 * Returns the GLYPH bbox per line — the bbox of the first non-whitespace
 * char to the last non-whitespace char. Edge whitespace is intentionally
 * excluded so the rendered TextNode glyphs in Figma occupy exactly the
 * captured rect: inter-item gaps then come from the difference between
 * one item's `right` and the next item's `left`, with no dependence on
 * Figma's TextNode trailing-whitespace handling (which is unreliable).
 *
 * Returns [] when no layout info is available (jsdom returns 0×0 for
 * every call) so callers fall back to whole-text emission.
 */
function sliceTextByLine(textNode: Node): SlicedTextPiece[] {
  const text = textNode.nodeValue ?? ''
  if (text.length === 0) return []
  const probe = document.createRange()
  probe.selectNodeContents(textNode)
  const probeRect = probe.getBoundingClientRect()
  if (probeRect.width === 0 && probeRect.height === 0) return []

  type Bucket = {
    topKey: number
    /** First char index in the bucket — including any leading whitespace
     *  the bucket contains. Used for text.slice() so internal whitespace
     *  (e.g. the space in "back, ") is preserved in the segment text. */
    start: number
    end: number
    /** Glyph bbox: tightest bbox covering only the non-whitespace chars
     *  in this bucket. The renderer positions text items at this bbox so
     *  rendered glyphs in Figma align exactly with the browser-captured
     *  glyph positions. */
    glyphLeft: number
    glyphTop: number
    glyphRight: number
    glyphBottom: number
    hasGlyph: boolean
  }
  const buckets: Bucket[] = []
  const isWhitespace = (i: number): boolean => /\s/.test(text.charAt(i))

  for (let i = 0; i < text.length; i++) {
    const r = document.createRange()
    r.setStart(textNode, i)
    r.setEnd(textNode, i + 1)
    const rect = r.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue   // skip collapsed chars
    const topKey = Math.round(rect.top)
    let b = buckets.find(x => Math.abs(x.topKey - topKey) <= LINE_GROUP_TOLERANCE_PX)
    if (!b) {
      b = {
        topKey, start: i, end: i + 1,
        glyphLeft: 0, glyphTop: 0, glyphRight: 0, glyphBottom: 0,
        hasGlyph: false,
      }
      buckets.push(b)
    } else {
      b.end = i + 1
    }
    if (!isWhitespace(i)) {
      if (!b.hasGlyph) {
        b.hasGlyph = true
        b.glyphLeft = rect.left
        b.glyphTop = rect.top
        b.glyphRight = rect.right
        b.glyphBottom = rect.bottom
      } else {
        b.glyphLeft = Math.min(b.glyphLeft, rect.left)
        b.glyphTop = Math.min(b.glyphTop, rect.top)
        b.glyphRight = Math.max(b.glyphRight, rect.right)
        b.glyphBottom = Math.max(b.glyphBottom, rect.bottom)
      }
    }
  }
  return buckets
    .filter(b => b.hasGlyph)   // drop whitespace-only buckets
    .sort((a, b) => a.glyphTop - b.glyphTop)
    .map(b => ({
      text: text.slice(b.start, b.end),
      rect: {
        left: b.glyphLeft,
        top: b.glyphTop,
        right: b.glyphRight,
        bottom: b.glyphBottom,
      },
    }))
}

// ---------------------------------------------------------------------------
// Filter classification — drop-shadow + blur are structural (DROP_SHADOW
// effect + LAYER_BLUR effect via the plugin's applyEffects). Anything else
// (grayscale, brightness, contrast, saturate, hue-rotate, invert, sepia)
// can't be reproduced in Figma; we drop them and warn rather than rasterize
// the parent element (the old behaviour produced uneditable PNGs at the
// wrong size).
// ---------------------------------------------------------------------------

const SUPPORTED_FILTER_FUNCTIONS = new Set(['blur', 'drop-shadow'])

// Exported for unit tests; not part of the public API surface.
export function hasUnsupportedFilter(filter: string): boolean {
  const trimmed = filter.trim()
  if (!trimmed || trimmed === 'none') return false
  for (const fn of extractFilterFunctions(trimmed)) {
    if (!SUPPORTED_FILTER_FUNCTIONS.has(fn)) return true
  }
  return false
}

function extractFilterFunctions(filter: string): string[] {
  // Each filter function is a name followed by `(`. Walk paren-aware so
  // nested rgb()/hsl() inside drop-shadow color doesn't fool us.
  const out: string[] = []
  let i = 0
  while (i < filter.length) {
    while (i < filter.length && /\s/.test(filter[i]!)) i++
    let nameStart = i
    while (i < filter.length && /[\w-]/.test(filter[i]!)) i++
    const name = filter.slice(nameStart, i).toLowerCase()
    if (!name) break
    out.push(name)
    if (filter[i] !== '(') break
    let depth = 1
    i++
    while (i < filter.length && depth > 0) {
      if (filter[i] === '(') depth++
      else if (filter[i] === ')') depth--
      i++
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Pseudo-element structural walker
// ---------------------------------------------------------------------------
//
// CSS `::before` and `::after` live entirely in the rendering tree — they
// don't appear in the DOM, so a child loop misses them. We emit one synthetic
// FigmaExportNode child per visible pseudo using the parent's computed
// pseudo styles + a parser for the resolved `content` value. The renderer
// treats the synthetic node like any other (FRAME / TEXT / image fill) so
// the output is editable Figma geometry, not a raster overlay.

// Exported for unit tests; not part of the public API surface.
export type PseudoContentKind =
  | { kind: 'absent' }
  | { kind: 'box' }                       // content: "" — render only border/bg
  | { kind: 'text'; text: string }        // content: "x" / attr() / counter() / open-quote
  | { kind: 'image'; src: string }        // content: url(...)
  | { kind: 'mixed' }                     // text + url concatenated — TODO

/**
 * Walk a pseudo-element (`::before` / `::after`) into a synthetic
 * FigmaExportNode child. Returns null when the pseudo is absent, hidden, or
 * has zero rendered area.
 *
 * Positioning:
 *   - `absolute` / `fixed` / `sticky` — pseudo bbox derived from computed
 *     `left`/`top` (or `right`/`bottom` for the opposite anchor).
 *   - `static` / `relative` — pseudo flows inline at the start (::before) or
 *     end (::after) of the parent's content area; child x=0/y=0 and the
 *     renderer's auto-layout reflows it into place. `relative` keeps the
 *     flow but applies the offset.
 *
 * Sizing (when computed width/height resolve to 'auto'):
 *   - text content → canvas measureText with the pseudo's own font
 *   - image content → load the image and read naturalWidth/Height
 *   - box content (content: "") → 0×0; element-level visibility gate drops it
 */
function walkPseudoElement(
  parentEl: Walkable,
  pseudo: '::before' | '::after',
  parentRect: DOMRect,
): FigmaExportNode | null {
  let ps: CSSStyleDeclaration
  try {
    ps = window.getComputedStyle(parentEl, pseudo)
  } catch {
    // jsdom may not implement pseudo-element computed styles.
    return null
  }
  if (!ps) return null

  // Visibility gate
  if (ps.display === 'none') return null
  if (ps.visibility === 'hidden' || ps.visibility === 'collapse') return null
  if (parseFloat(ps.opacity) === 0) return null

  const contentClass = classifyPseudoContent(ps.content)
  if (contentClass.kind === 'absent') return null
  if (contentClass.kind === 'mixed') {
    // Spec case: `content: "label" url("...")` concatenates text + image into
    // a single pseudo. Browsers paint both inline; Figma has no native way
    // to combine them in one node. Practical occurrence is essentially nil
    // in real prototypes, so we skip and warn — when this fires for the
    // first time, split into two synthetic siblings here.
    console.warn(
      `[figma-export] mixed pseudo content (text + url) on ${pseudo} ` +
      `not yet supported — pseudo skipped. Add separator support if this fires.`,
    )
    return null
  }

  const resolved = resolvePseudoRect(parentEl, ps, contentClass, parentRect)
  if (!resolved) return null
  const { translateApplied, ...rect } = resolved

  // Boxes with empty content need positive paint signal to be worth emitting.
  if (contentClass.kind === 'box' && !hasPositivePaintSignal(ps, rect)) return null

  const computed = extractComputedStylesFromDeclaration(ps)
  // translate(...) offsets are baked into x/y above; strip them from the
  // computed transform so the renderer's applyTransform doesn't double-apply
  // an offset that's now part of the absolute rect.
  if (translateApplied) {
    computed.transform = stripTranslateFromTransform(computed.transform)
  }

  const node: FigmaExportNode = {
    id: nextNodeId(),
    tag: pseudo === '::before' ? '_pseudo-before' : '_pseudo-after',
    rect,
    computed,
    children: [],
  }

  if (contentClass.kind === 'text') {
    node.text = contentClass.text
  } else if (contentClass.kind === 'image') {
    node.imageSrc = contentClass.src
  }

  return node
}

/**
 * Resolve CSS computed `content` into one of the structural categories the
 * renderer can act on. `getComputedStyle` returns the *used* value — `attr()`,
 * `counter()`, and `open-quote` are already resolved to their literal strings
 * — so we only need a small CSS string-literal + url() parser.
 */
// Exported for unit tests; not part of the public API surface.
export function classifyPseudoContent(content: string | undefined): PseudoContentKind {
  if (!content) return { kind: 'absent' }
  const trimmed = content.trim()
  if (!trimmed || trimmed === 'none' || trimmed === 'normal') return { kind: 'absent' }
  if (trimmed === '""' || trimmed === "''") return { kind: 'box' }

  // Token-walk: collect quoted strings and url() calls.
  const texts: string[] = []
  const urls: string[] = []
  let i = 0
  while (i < trimmed.length) {
    const ch = trimmed[i]!
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(trimmed, i, ch)
      if (end === -1) break
      texts.push(unescapeCssString(trimmed.slice(i + 1, end)))
      i = end + 1
    } else if (trimmed.startsWith('url(', i)) {
      const open = i + 'url('.length
      let depth = 1
      let j = open
      while (j < trimmed.length && depth > 0) {
        if (trimmed[j] === '(') depth++
        else if (trimmed[j] === ')') depth--
        if (depth > 0) j++
      }
      const inner = trimmed.slice(open, j).trim()
      // url("foo") | url('foo') | url(foo) — strip surrounding quotes.
      const cleaned = inner.replace(/^(['"])(.*)\1$/, '$2')
      urls.push(cleaned)
      i = j + 1
    } else {
      i++
    }
  }

  if (texts.length === 0 && urls.length === 0) return { kind: 'absent' }
  if (urls.length === 0) {
    const text = texts.join('')
    if (!text) return { kind: 'box' }
    return { kind: 'text', text }
  }
  if (texts.length === 0 && urls.length === 1) {
    return { kind: 'image', src: urls[0]! }
  }
  return { kind: 'mixed' }
}

function findStringEnd(s: string, start: number, quote: string): number {
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue }
    if (s[i] === quote) return i
  }
  return -1
}

/**
 * Unescape CSS string literal escapes — `\\NN` hex codepoints and backslash
 * escapes. Browsers already resolved these in the COMPUTED value, but some
 * older engines emit raw escapes; this normalises consistently.
 */
function unescapeCssString(s: string): string {
  return s.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_, hex, lit) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    return lit
  })
}

/**
 * Compute the pseudo's bbox relative to the parent rect. Returns null when
 * the pseudo has zero rendered area (width=0 AND height=0 with nothing to
 * paint).
 */
// Exported for unit tests; not part of the public API surface.
export function resolvePseudoRect(
  parentEl: Walkable,
  ps: CSSStyleDeclaration,
  content: PseudoContentKind,
  parentRect: DOMRect,
): { x: number; y: number; w: number; h: number; translateApplied: boolean } | null {
  const pos = ps.position
  const isAbsolute = pos === 'absolute' || pos === 'fixed' || pos === 'sticky'

  // ── Initial width / height ────────────────────────────────────────────
  let w = pxVal(ps.width)
  let h = pxVal(ps.height)
  const widthIsAuto = ps.width === 'auto' || w <= 0
  const heightIsAuto = ps.height === 'auto' || h <= 0
  if (widthIsAuto) w = measurePseudoWidth(ps, content)
  if (heightIsAuto) h = measurePseudoHeight(ps, content, w)

  // ── Inset resolution (px + %) ─────────────────────────────────────────
  const leftPx = resolveLengthOrPercent(ps.left, parentRect.width)
  const rightPx = resolveLengthOrPercent(ps.right, parentRect.width)
  const topPx = resolveLengthOrPercent(ps.top, parentRect.height)
  const bottomPx = resolveLengthOrPercent(ps.bottom, parentRect.height)

  // ── Stretch-by-insets (CSS spec: absolute + auto + both insets) ───────
  // When width:auto and BOTH left + right are set, the box fills the
  // containing block: w = cb.width - left - right. Margins approximated 0
  // — pseudos rarely declare margin. Same rule for height.
  const stretchedX = isAbsolute && widthIsAuto && leftPx !== null && rightPx !== null
  const stretchedY = isAbsolute && heightIsAuto && topPx !== null && bottomPx !== null
  if (stretchedX) {
    w = Math.max(0, Math.round(parentRect.width) - leftPx - rightPx)
  }
  if (stretchedY) {
    h = Math.max(0, Math.round(parentRect.height) - topPx - bottomPx)
  }

  // ── Borders (CSS box model + Figma strokesIncludedInLayout) ───────────
  // Skip the border addition on stretched axes — the stretched value
  // already represents the OUTSIDE of the box, so adding border would
  // double-count. Figma renders the border inside that bound.
  const borderH = pxVal(ps.borderLeftWidth) + pxVal(ps.borderRightWidth)
  const borderV = pxVal(ps.borderTopWidth) + pxVal(ps.borderBottomWidth)
  if (content.kind === 'box') {
    if (!stretchedX) w = Math.max(w, 0) + borderH
    if (!stretchedY) h = Math.max(h, 0) + borderV
  }

  // ── X / Y ─────────────────────────────────────────────────────────────
  let x: number, y: number
  if (isAbsolute) {
    if (leftPx !== null) {
      x = leftPx
    } else if (rightPx !== null) {
      x = Math.round(parentRect.width) - rightPx - w
    } else {
      x = 0
    }
    if (topPx !== null) {
      y = topPx
    } else if (bottomPx !== null) {
      y = Math.round(parentRect.height) - bottomPx - h
    } else {
      y = 0
    }
  } else {
    // Static/relative: the pseudo flows inline. We anchor at (0,0); the
    // renderer's auto-layout places it. Pseudo ordering for ::before vs
    // ::after is handled at the walkNode call site.
    x = 0
    y = 0
    if (pos === 'relative') {
      if (leftPx !== null) x += leftPx
      if (topPx !== null) y += topPx
    }
  }

  // ── Apply transform translate(...) to x/y ─────────────────────────────
  // The canonical centring idiom (`left: 50%; transform: translateX(-50%)`)
  // is what most decorative absolute pseudos use. Percent translates are
  // resolved against the element's OWN size (CSS spec), so this runs after
  // w/h are final.
  const { tx, ty } = parseTranslateForRect(ps.transform, w, h)
  if (tx !== 0) x += tx
  if (ty !== 0) y += ty
  const translateApplied = tx !== 0 || ty !== 0

  if (w <= 0 && h <= 0) return null
  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(Math.max(w, 0)),
    h: Math.round(Math.max(h, 0)),
    translateApplied,
  }
}

let _measureCanvas: HTMLCanvasElement | null = null
function measurePseudoWidth(ps: CSSStyleDeclaration, content: PseudoContentKind): number {
  if (content.kind === 'text') {
    try {
      if (!_measureCanvas) _measureCanvas = document.createElement('canvas')
      const ctx = _measureCanvas.getContext('2d')
      if (!ctx) return 0
      // Canvas font shorthand: `<weight> <size>px <family>`.
      const weight = ps.fontWeight || '400'
      const sizePx = pxVal(ps.fontSize) || 16
      const family = ps.fontFamily || 'sans-serif'
      ctx.font = `${weight} ${sizePx}px ${family}`
      return ctx.measureText(content.text).width
    } catch {
      return 0
    }
  }
  return 0
}

function measurePseudoHeight(
  ps: CSSStyleDeclaration,
  content: PseudoContentKind,
  _w: number,
): number {
  if (content.kind === 'text') {
    const lh = ps.lineHeight
    if (lh === 'normal' || !lh) return pxVal(ps.fontSize) * 1.2 || 0
    const lhPx = pxVal(lh)
    if (lhPx > 0) return lhPx
    const ratio = parseFloat(lh)
    if (!isNaN(ratio)) return ratio * (pxVal(ps.fontSize) || 16)
    return pxVal(ps.fontSize) * 1.2 || 0
  }
  return 0
}

function hasPositivePaintSignal(
  ps: CSSStyleDeclaration,
  rect: { w: number; h: number },
): boolean {
  if (rect.w <= 0 || rect.h <= 0) {
    // No size means no visible box. (Bordered zero-size boxes wouldn't paint
    // anything either.)
    return false
  }
  const bg = ps.backgroundColor
  if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return true
  if (ps.backgroundImage && ps.backgroundImage !== 'none') return true
  if (
    pxVal(ps.borderTopWidth) > 0 ||
    pxVal(ps.borderRightWidth) > 0 ||
    pxVal(ps.borderBottomWidth) > 0 ||
    pxVal(ps.borderLeftWidth) > 0
  ) return true
  if (ps.boxShadow && ps.boxShadow !== 'none') return true
  return false
}

// ---------------------------------------------------------------------------
// List marker walker — `::marker` pseudo-element support
// ---------------------------------------------------------------------------

/**
 * Extract the list marker for `<li>` elements or elements with
 * `display: list-item`. The `::marker` pseudo-element contains the
 * bullet/number/custom content generated by `list-style-type`.
 *
 * Browser support for `getComputedStyle(el, '::marker')` is inconsistent:
 *   - Chrome/Edge 86+: returns marker styles
 *   - Firefox 68+: returns marker styles
 *   - Safari 11.1+: returns marker styles
 *   - Older browsers: may return null or empty declaration
 *
 * When marker styles aren't available, we fall back to synthesizing
 * marker content from `list-style-type` on the parent `<ul>`/`<ol>`.
 */
function walkListMarker(
  el: Walkable,
  parentRect: DOMRect,
  parentStyles: CSSStyleDeclaration,
): FigmaExportNode | null {
  // Gate strictly on computed `display: list-item`. The UA default for `<li>`
  // is list-item, but it's frequently overridden (e.g. `display: flex` to use
  // the LI as a flex row) — in that case the browser doesn't render a
  // `::marker` and we shouldn't fabricate one. Same call as the box-tree:
  // marker exists IFF display is list-item.
  if (parentStyles.display !== 'list-item') return null

  // Check if list-style is visible
  const listStyleType = parentStyles.listStyleType
  const listStylePosition = parentStyles.listStylePosition
  if (!listStyleType || listStyleType === 'none') return null

  // Try to get ::marker computed styles
  let markerStyles: CSSStyleDeclaration | null = null
  let markerContent: string | null = null

  try {
    markerStyles = window.getComputedStyle(el, '::marker')
    // ::marker's content property contains the actual marker text
    const rawContent = markerStyles.content
    if (rawContent && rawContent !== 'none' && rawContent !== 'normal') {
      markerContent = parseMarkerContent(rawContent)
    }
  } catch {
    // Browser doesn't support ::marker computed styles
  }

  // Fallback: synthesize marker content from list-style-type
  if (!markerContent) {
    markerContent = synthesizeMarkerContent(el, listStyleType)
  }

  if (!markerContent) return null

  // Measure marker dimensions
  const markerRect = measureMarkerRect(el, markerContent, markerStyles, parentStyles, parentRect, listStylePosition)
  if (!markerRect || markerRect.w <= 0) return null

  // Extract marker-specific computed styles (color inherits from parent,
  // font properties may be marker-specific or inherited)
  const computed = markerStyles
    ? extractComputedStylesFromDeclaration(markerStyles)
    : extractComputedStylesFromDeclaration(parentStyles)

  return {
    id: nextNodeId(),
    tag: '_pseudo-marker',
    rect: markerRect,
    computed,
    text: markerContent,
    children: [],
  }
}

/**
 * Parse ::marker content value — browsers return resolved content, which
 * may include counter values and custom strings.
 */
function parseMarkerContent(content: string): string | null {
  const trimmed = content.trim()
  if (!trimmed || trimmed === 'none' || trimmed === 'normal') return null

  // Content may be a quoted string like '"• "' or '"1. "'
  const stringMatch = trimmed.match(/^(['"])(.*)\1$/)
  if (stringMatch) return stringMatch[2] || null

  // Counter values are already resolved to text by getComputedStyle
  // Handle non-quoted content (older browsers may return unquoted)
  if (trimmed.length > 0 && trimmed.length < 20) return trimmed

  return null
}

/**
 * Synthesize marker content when ::marker styles aren't available.
 * Handles common list-style-type values.
 */
function synthesizeMarkerContent(el: Walkable, listStyleType: string): string | null {
  switch (listStyleType) {
    case 'disc':
      return '•'
    case 'circle':
      return '○'
    case 'square':
      return '▪'
    case 'decimal':
    case 'decimal-leading-zero':
    case 'lower-roman':
    case 'upper-roman':
    case 'lower-alpha':
    case 'lower-latin':
    case 'upper-alpha':
    case 'upper-latin':
    case 'lower-greek':
      return synthesizeOrderedMarker(el, listStyleType)
    case 'disclosure-open':
      return '▼'
    case 'disclosure-closed':
      return '▶'
    default:
      // Custom list-style-type values or unsupported types
      if (listStyleType.startsWith('"') || listStyleType.startsWith("'")) {
        // Custom string marker
        const match = listStyleType.match(/^(['"])(.*)\1$/)
        return match ? match[2] || null : null
      }
      return null
  }
}

/**
 * Calculate the index of an <li> within its parent list and generate
 * the appropriate ordered list marker.
 */
function synthesizeOrderedMarker(el: Walkable, listStyleType: string): string {
  let index = 1
  const parent = el.parentElement
  if (parent && (parent.tagName === 'OL' || parent.tagName === 'UL')) {
    const start = parent.getAttribute('start')
    if (start) index = parseInt(start, 10) || 1

    // Count preceding <li> siblings
    let sibling = el.previousElementSibling
    while (sibling) {
      if (sibling.tagName === 'LI') index++
      sibling = sibling.previousElementSibling
    }
  }

  // Check for value attribute override
  const valueAttr = el.getAttribute('value')
  if (valueAttr) index = parseInt(valueAttr, 10) || index

  return formatOrderedMarker(index, listStyleType) + '.'
}

function formatOrderedMarker(n: number, type: string): string {
  switch (type) {
    case 'decimal':
      return String(n)
    case 'decimal-leading-zero':
      return n < 10 ? `0${n}` : String(n)
    case 'lower-roman':
      return toRoman(n).toLowerCase()
    case 'upper-roman':
      return toRoman(n)
    case 'lower-alpha':
    case 'lower-latin':
      return toLetter(n).toLowerCase()
    case 'upper-alpha':
    case 'upper-latin':
      return toLetter(n)
    case 'lower-greek':
      return toGreek(n)
    default:
      return String(n)
  }
}

function toRoman(n: number): string {
  if (n <= 0 || n >= 4000) return String(n)
  const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
  const syms = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I']
  let result = ''
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]!) {
      result += syms[i]
      n -= vals[i]!
    }
  }
  return result
}

function toLetter(n: number): string {
  if (n <= 0) return String(n)
  let result = ''
  while (n > 0) {
    n--
    result = String.fromCharCode(65 + (n % 26)) + result
    n = Math.floor(n / 26)
  }
  return result
}

function toGreek(n: number): string {
  const greekLower = 'αβγδεζηθικλμνξοπρστυφχψω'
  if (n <= 0 || n > greekLower.length) return String(n)
  return greekLower[n - 1] || String(n)
}

/**
 * Measure the marker's bounding rect. For `list-style-position: inside`,
 * the marker is inline with content. For `outside` (default), the marker
 * hangs to the left of the content box.
 */
function measureMarkerRect(
  el: Walkable,
  content: string,
  markerStyles: CSSStyleDeclaration | null,
  parentStyles: CSSStyleDeclaration,
  parentRect: DOMRect,
  listStylePosition: string,
): { x: number; y: number; w: number; h: number } | null {
  // Use marker styles if available, otherwise inherit from parent
  const fontFamily = (markerStyles?.fontFamily || parentStyles.fontFamily) ?? 'sans-serif'
  const fontSize = pxVal(markerStyles?.fontSize || parentStyles.fontSize) || 16
  const fontWeight = markerStyles?.fontWeight || parentStyles.fontWeight || '400'

  // Measure text width using canvas
  let width: number
  try {
    if (!_measureCanvas) _measureCanvas = document.createElement('canvas')
    const ctx = _measureCanvas.getContext('2d')
    if (!ctx) return null
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`
    width = ctx.measureText(content).width
  } catch {
    // Fallback: estimate based on character count
    width = content.length * fontSize * 0.6
  }

  // Height is typically the line height
  const lineHeight = markerStyles?.lineHeight || parentStyles.lineHeight
  let height: number
  if (lineHeight === 'normal' || !lineHeight) {
    height = fontSize * 1.2
  } else {
    height = pxVal(lineHeight) || fontSize * 1.2
  }

  // Position depends on list-style-position
  const isOutside = listStylePosition !== 'inside'

  if (isOutside) {
    // Marker hangs to the left of the padding box. The exact offset depends
    // on browser implementation, but typically it's positioned at the left
    // edge of the marker box which is to the left of padding-left.
    const paddingLeft = pxVal(parentStyles.paddingLeft)
    return {
      x: Math.round(-width - 8), // 8px gap is typical browser default
      y: Math.round(paddingLeft > 0 ? pxVal(parentStyles.paddingTop) : 0),
      w: Math.round(width),
      h: Math.round(height),
    }
  } else {
    // Inside: marker is at the start of the content, x=0 relative to content area
    return {
      x: 0,
      y: 0,
      w: Math.round(width),
      h: Math.round(height),
    }
  }
}

// ---------------------------------------------------------------------------
// Public: walk a single root element
// ---------------------------------------------------------------------------

export async function walkDom(root: HTMLElement, opts: WalkOptions = {}): Promise<WalkResult> {
  const counter = opts._counter ?? { count: 0 }

  // Skip denylist at root
  if (isDenylisted(root)) {
    return { ok: false, reason: 'Root element is inside agentation infrastructure', nodeCount: 0 }
  }

  // One-time CSSOM index for the whole walk. Cached on window between walks
  // (cssom-var-index handles invalidation when stylesheets change).
  // `_elNodeMap` is walk-scoped so slot-content capture can look up vnodes
  // whose `.el` is a deep descendant rather than a direct child.
  const walkOpts: WalkOptions = {
    ...opts,
    _varIndex: opts._varIndex ?? buildVarIndex(),
    _elNodeMap: opts._elNodeMap ?? new WeakMap<Element, FigmaExportNode>(),
  }

  const rootRect = root.getBoundingClientRect()

  // Root's parent is conceptually the packet origin (0, 0) — feed its own
  // rect so the root node ends up at (0, 0) in its own coordinate space.
  const rootParent = { left: rootRect.left, top: rootRect.top }
  const rootNode = await walkNode(root, rootParent, 1, walkOpts, counter)
  if (!rootNode) {
    // Hit depth or node cap immediately
    return {
      ok: false,
      reason: counter.count >= FIGMA_EXPORT_LIMITS.nodesMax
        ? `Walk truncated: hit node limit (${FIGMA_EXPORT_LIMITS.nodesMax})`
        : `Walk truncated: exceeded depth limit (${FIGMA_EXPORT_LIMITS.depthMax})`,
      nodeCount: counter.count,
    }
  }

  if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) {
    return {
      ok: false,
      reason: `Walk truncated at ${counter.count} nodes (limit ${FIGMA_EXPORT_LIMITS.nodesMax}). Export a smaller subtree.`,
      nodeCount: counter.count,
    }
  }

  return { ok: true, root: rootNode, nodeCount: counter.count }
}

// ---------------------------------------------------------------------------
// Public: wrap multiple roots in a synthetic root node
// ---------------------------------------------------------------------------

export async function walkMultipleRoots(
  roots: HTMLElement[],
  opts: WalkOptions = {},
): Promise<WalkResult> {
  if (roots.length === 0) {
    return { ok: false, reason: 'No roots provided', nodeCount: 0 }
  }
  if (roots.length === 1) {
    return walkDom(roots[0], opts)
  }

  // Compute bounding box encompassing all roots
  const allRects = roots.map(r => r.getBoundingClientRect())
  const minLeft = Math.min(...allRects.map(r => r.left))
  const minTop = Math.min(...allRects.map(r => r.top))
  const maxRight = Math.max(...allRects.map(r => r.right))
  const maxBottom = Math.max(...allRects.map(r => r.bottom))

  const syntheticRootRect: DOMRect = {
    left: minLeft,
    top: minTop,
    right: maxRight,
    bottom: maxBottom,
    width: maxRight - minLeft,
    height: maxBottom - minTop,
    x: minLeft,
    y: minTop,
    toJSON: () => ({}),
  }

  const counter = { count: 0 }
  counter.count++ // count the synthetic root itself

  // One-time CSSOM index shared across all roots in this walk.
  const sharedVarIndex = opts._varIndex ?? buildVarIndex()
  // Shared element→FigmaExportNode map across all roots so slot-content
  // capture can resolve vnode elements that live anywhere in the walked
  // subtree (deep descendants, not just direct children).
  const sharedElNodeMap = opts._elNodeMap ?? new WeakMap<Element, FigmaExportNode>()

  const children: FigmaExportNode[] = []
  const syntheticParent = { left: syntheticRootRect.left, top: syntheticRootRect.top }
  for (const root of roots) {
    if (isDenylisted(root)) continue
    const child = await walkNode(
      root,
      syntheticParent,
      2,
      { ...opts, _counter: counter, _varIndex: sharedVarIndex, _elNodeMap: sharedElNodeMap },
      counter,
    )
    if (child) children.push(child)
    if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) break
  }

  const syntheticRoot: FigmaExportNode = {
    id: nextNodeId(),
    tag: 'div',
    rect: {
      x: 0,
      y: 0,
      w: Math.round(syntheticRootRect.width),
      h: Math.round(syntheticRootRect.height),
    },
    computed: makeSyntheticComputedStyles(),
    children,
  }

  if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) {
    return {
      ok: false,
      reason: `Walk truncated at ${counter.count} nodes (limit ${FIGMA_EXPORT_LIMITS.nodesMax}). Export a smaller selection.`,
      nodeCount: counter.count,
    }
  }

  return { ok: true, root: syntheticRoot, nodeCount: counter.count }
}

// ---------------------------------------------------------------------------
// Minimal computed styles for the synthetic container
// ---------------------------------------------------------------------------

function makeSyntheticComputedStyles(): ComputedStyles {
  const zero4: BoxSides<number> = { top: 0, right: 0, bottom: 0, left: 0 }
  return {
    display: 'block',
    position: 'relative',
    padding: zero4,
    margin: zero4,
    border: { width: zero4, color: 'transparent', style: 'none' },
    borderRadius: { tl: 0, tr: 0, br: 0, bl: 0 },
    backgroundColor: 'transparent',
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 16,
    fontWeight: 400,
    lineHeight: 'normal',
    letterSpacing: 0,
    textAlign: 'start',
    textTransform: 'none',
    textDecoration: 'none',
    opacity: 1,
    boxShadow: 'none',
    overflow: 'visible',
  }
}
