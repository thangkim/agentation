// =============================================================================
// Figma export — DOM walker
//
// Walks the DOM subtree under a root element and produces a FigmaExportNode
// tree. Reads getComputedStyle exactly once per element and yields every 100
// nodes via requestAnimationFrame to keep the main thread responsive.
//
// Pure clone core: this module has NO Vue / HDS / @holistics imports. The
// Vue-component enrichment (HDS mapping, synthetic props, slot-content capture)
// and HDS token recognition are supplied by the caller through the
// `enrichComponent` / `recognizeTokens` / `fetchExternalSvg` hooks on
// WalkOptions. With those hooks absent the walker emits a faithful DOM clone
// (computed styles, rect, text, richText, svg) and nothing else — which is what
// the standalone browser extension uses. Traversal is mapping-independent:
// mapped nodes are NOT sealed, children always recurse, and the few
// mapping-gated branches below simply don't fire when no mapping is attached.
//
// Infrastructure denylist: any element inside data-agentation-root, -shield,
// -context-menu, -feedback-toolbar, _core/ marker elements is skipped.
// =============================================================================

import type { FigmaExportNode, ComputedStyles, BoxSides, TokenRef, MappingHint, TextSegment, TextLine, TextLineItem } from './types'
import { FIGMA_EXPORT_LIMITS } from './limits'
import {
  buildVarIndex,
  type VarIndex,
} from './cssom-var-index'
import { scrubSvgForFigma } from './svg-scrubber'
import { flattenSvgForCapture } from './flatten-svg'

// ---------------------------------------------------------------------------
// Injectable enrichment hooks
//
// The walker is pure DOM; everything Vue/HDS-specific is supplied by the
// caller. The in-app pipeline injects the HDS implementations; the browser
// extension omits `enrichComponent` (clone-only) and supplies its own SVG
// fetcher. Hook contracts live here because the walker is their sole consumer.
// ---------------------------------------------------------------------------

/**
 * A resolved Vue component for an element: its name, extracted props, the
 * matched HDS mapping (if any), and the Vue instance (for ancestor dedup +
 * slot-content lookup). Produced by the injected `enrichComponent.resolve`.
 */
export type ResolvedComponent = {
  name: string
  props: Record<string, unknown>
  mapping: MappingHint | undefined
  /** Vue instance that produced this resolution — used for ancestor dedup. */
  instance?: unknown
}

/**
 * Vue/HDS enrichment hook. `resolve` detects the component chain + HDS mapping
 * for an element; `captureSlotContent` (called after the node's children are
 * walked) fills slot-override placeholders with the authored default-slot
 * subtree. Absent on the clone path — the walker then emits no mapping.
 */
export interface ComponentEnricher {
  resolve(
    el: HTMLElement | SVGElement,
    ancestorMappedInstances?: ReadonlySet<unknown>,
  ): ResolvedComponent | undefined
  captureSlotContent(
    node: FigmaExportNode,
    resolved: ResolvedComponent,
    mapping: MappingHint,
    elNodeMap?: WeakMap<Element, FigmaExportNode>,
  ): void
}

/**
 * Token-recognition hook: classes + authored `var(--*)` → TokenRef[]. The HDS
 * default pulls `@holistics/configs`; the walker stays dictionary-free. Absent
 * → nodes carry no `tokens`.
 */
export type RecognizeTokens = (
  el: HTMLElement | SVGElement,
  styles: CSSStyleDeclaration,
  varIndex?: VarIndex,
) => TokenRef[] | undefined

/**
 * Cross-origin SVG fetcher. In-app: direct → Nuxt proxy. Extension: background
 * worker. Absent → the walker uses its built-in direct-fetch default.
 */
export type FetchExternalSvg = (src: string) => Promise<string | null>

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type WalkOptions = {
  /**
   * Vue/HDS component enricher. In-app injects the HDS implementation; the
   * extension omits it so the walker emits a pure DOM clone. */
  enrichComponent?: ComponentEnricher
  /**
   * HDS/Tailwind token recognizer. Injected by the in-app pipeline (and
   * optionally the extension); absent → no token bindings emitted. */
  recognizeTokens?: RecognizeTokens
  /**
   * Cross-origin SVG fetcher. Falls back to a built-in direct fetch when
   * absent (the in-app pipeline injects a direct→proxy version; the extension
   * injects a background-worker version). */
  fetchExternalSvg?: FetchExternalSvg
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
// SVG fetch (built-in direct-fetch default)
//
// The walker's fallback fetcher when no `fetchExternalSvg` hook is injected.
// Direct cross-origin fetch only — no proxy (that hop is Nuxt-specific and
// lives in `svg-fetch-direct.ts`, injected by the in-app pipeline). Exported
// so the in-app fetcher can reuse it as its first attempt.
// ---------------------------------------------------------------------------

export async function directFetchSvg(src: string): Promise<string | null> {
  // Direct fetch — fastest path, works when the CDN returns
  // Access-Control-Allow-Origin. Returns null on CORS/network failure.
  try {
    const direct = await fetch(src)
    if (direct.ok) {
      const text = await direct.text()
      if (/<svg[\s>]/i.test(text.slice(0, 2048))) {
        console.info(`[figma-export] inlined SVG ${src} via direct fetch (${text.length} bytes)`)
        return text
      }
    }
  } catch { /* CORS / network — caller may have a proxy fallback */ }

  return null
}

// ---------------------------------------------------------------------------
// Token detection
// ---------------------------------------------------------------------------


// Shared Figma component key for the Menu Container (HSelectOptions /
// HDropdownOptions / HDropdown all map to the same master). Used for two
// targeted fixes:
//   1. Token suppression — the HDS internal template carries `border-gray-300`
//      / `shadow-md` on this wrapper; the Figma master already provides them
//      via semantic bindings, so emitting them as overrides only swaps a
//      semantic for a primitive of the same color.
//   2. Slot-content fallback — these components render their rows from a Vue
//      prop (`options[]`), not from user-authored default-slot vnodes, so the
//      ctx-filtered slot walk returns empty. The enricher then collects
//      rendered per-row components from the walked subtree (it imports this
//      key from here — single source of truth, shared with the popper set).
export const MENU_CONTAINER_FIGMA_KEY = '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce'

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
  recognize?: RecognizeTokens,
): TextSegment[] {
  const raw = buildSegmentsRaw(el, ancestorHref, inheritedTextTokens, ancestorComputedColor, recognize)
  return normalizeSegmentWhitespace(raw)
}

function buildSegmentsWithColor(
  el: Element,
  ancestorHref: string | undefined,
  inheritedTextTokens: TokenRef[] | undefined,
  ancestorComputedColor: string,
  recognize?: RecognizeTokens,
): TextSegment[] {
  return buildSegments(el, ancestorHref, inheritedTextTokens, ancestorComputedColor, recognize)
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
  recognize?: RecognizeTokens,
): TextSegment[] {
  const out: TextSegment[] = []
  const ownStyles = window.getComputedStyle(el)
  const ownTokens = recognize?.(el as Walkable, ownStyles) ?? []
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
      const nested = buildSegmentsRaw(childEl, nextHref ?? undefined, segmentTokens, ownComputedColor, recognize)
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

  let tokens = opts.recognizeTokens?.(el, styles, opts._varIndex)
  const resolved = opts.enrichComponent?.resolve(el, ancestorMappedInstances)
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
        const xml = await (opts.fetchExternalSvg ?? directFetchSvg)(src)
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
      const xml = await (opts.fetchExternalSvg ?? directFetchSvg)(svgUrlMatch[1]!)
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
      const segments = buildSegments(el, undefined, textTokensForChildren, elComputedColor, opts.recognizeTokens)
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

  // Slot-content capture (mapped nodes only). The injected enricher fills the
  // node's slot-override placeholders with the user-authored default-slot
  // subtree (looked up via `_elNodeMap`) and threads the HModal `#description`
  // slot into the Header rich-text override. Mapped nodes are NOT sealed — the
  // children were already walked above — so this only enriches; it never gates
  // traversal. Absent on the clone path (no `mapping` → skipped entirely).
  if (mapping && resolved) {
    opts.enrichComponent?.captureSlotContent(node, resolved, mapping, opts._elNodeMap)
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
          { kind: 'text', segments: [textSegmentFromTextNode(node, text, el, inheritedTextTokens, elComputedColor, opts.recognizeTokens)] },
        )
        continue
      }
      for (const piece of sliced) {
        addToBucket(piece.rect, {
          kind: 'text',
          segments: [textSegmentFromTextNode(node, piece.text, el, inheritedTextTokens, elComputedColor, opts.recognizeTokens)],
        })
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const childEl = node as Element
      const childStyles = window.getComputedStyle(childEl)
      // Fold into a text run only when the element AND its whole inline subtree
      // are text-eligible. An element with no box styling of its own but a
      // box-styled / icon-bearing descendant (e.g. an inline-flex wrapper around
      // a bordered chip with an svg) must NOT collapse to plain text — that
      // drops the descendant's border / background / icon. Mirrors path A's
      // recursive check; without the recursion only the element itself was
      // tested, so such wrappers were silently flattened to their text.
      const eligible =
        isTextRangeEligible(childEl, childStyles) &&
        allInlineChildrenAreTextRangeEligible(childEl)
      if (eligible) {
        // Pure-text-styled element on path B (because some sibling forced
        // path B). Treat its rect as a text item with the element's own
        // computed styling carried via buildSegments.
        const rect = childEl.getBoundingClientRect()
        addToBucket(rect, {
          kind: 'text',
          segments: buildSegmentsWithColor(childEl, undefined, inheritedTextTokens, elComputedColor, opts.recognizeTokens),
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
  recognize?: RecognizeTokens,
): TextSegment {
  const ownStyles = window.getComputedStyle(parentEl)
  const ownTokens = recognize?.(parentEl as Walkable, ownStyles) ?? []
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
