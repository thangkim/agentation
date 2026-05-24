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

import type { FigmaExportNode, ComputedStyles, BoxSides, TokenRef, MappingHint } from './types'
import { FIGMA_EXPORT_LIMITS } from './limits'
import { findRegisteredMapping, HDS_COMPONENT_MAP } from './hds-component-map'
import { detectComponentChain, type ComponentChainEntry } from '../handoff/component-detection'
import { recognizeSemanticTokens, recognizeDivideTokens } from '../handoff/design-system-context'
import { TAILWIND_TO_FIGMA_TOKEN_NAME } from './tailwind-to-figma-token-name'
import { scrubSvgForFigma } from './svg-scrubber'
import { captureRasterSnapshot } from './raster-capture'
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

function extractComputedStyles(el: Walkable, styles: CSSStyleDeclaration): ComputedStyles {
  const display = styles.display
  const lineHeightRaw = styles.lineHeight
  const lineHeight: ComputedStyles['lineHeight'] =
    lineHeightRaw === 'normal' ? 'normal' : pxVal(lineHeightRaw)

  const zIndexRaw = styles.zIndex
  const zIndex = zIndexRaw && zIndexRaw !== 'auto' ? parseInt(zIndexRaw, 10) : undefined

  const transformRaw = styles.transform
  const transform = transformRaw && transformRaw !== 'none' ? transformRaw : undefined

  const bgImage = styles.backgroundImage
  const backgroundImage = bgImage && bgImage !== 'none' ? bgImage : undefined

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

  const filterRaw = styles.filter
  const filter = filterRaw && filterRaw !== 'none' ? filterRaw : undefined

  const backdropRaw = styles.backdropFilter
  const backdropFilter = backdropRaw && backdropRaw !== 'none' ? backdropRaw : undefined

  const boxShadowRaw = styles.boxShadow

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
}

function enrichPropsWithSlotText(entry: ComponentChainEntry): Record<string, unknown> {
  const props: Record<string, unknown> = { ...entry.props }

  // Default-slot text fallback for components whose label is passed via slot
  // instead of a prop (e.g. `<HButton>Save</HButton>`).
  if (entry.slotText) {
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

  return props
}

function resolveComponent(el: Walkable): ResolvedComponent | undefined {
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
  for (const entry of chain) {
    const enriched = enrichPropsWithSlotText(entry)
    const mapping = findRegisteredMapping(entry.name, enriched)
    if (mapping) {
      return { name: entry.name, props: enriched, mapping }
    }
  }

  // Nothing in the chain matched a registered component — keep the leaf's
  // identity so the packet still carries the Vue name (helpful for debugging).
  const leaf = chain[0]
  return {
    name: leaf.name,
    props: enrichPropsWithSlotText(leaf),
    mapping: undefined,
  }
}

function extractTokens(el: Walkable, styles: CSSStyleDeclaration): TokenRef[] | undefined {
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
  if (!tokens.length) return undefined
  // Figma export captures the currently-rendered state. Modifier-prefixed
  // utilities (`hover:bg-hover`, `md:text-default`, `dark:border-strong`, …)
  // describe styles that may not be active right now — binding them would
  // mis-style static nodes. The recognizer still emits them because the
  // engineer-facing handoff uses that info; we just drop them here.
  const staticOnly = tokens.filter(t => !t.class.includes(':'))
  if (!staticOnly.length) return undefined
  // Phase 1.4: drop sizing-related tokens at the source. The plugin used to
  // bind these as Figma variables, but the variable value then drove layout
  // instead of the captured pixel value — flex containers reflowed and
  // composites resized away from the captured bbox. Aesthetic tokens (color,
  // typography, shadow) are unaffected because their values don't shape
  // layout.
  const aestheticOnly = staticOnly.filter(t => !SIZING_CSS_PROPERTIES.has(t.cssProperty))
  if (!aestheticOnly.length) return undefined
  // Translate Tailwind class names → canonical Figma Variable paths so the
  // packet reads naturally next to Figma's own variable picker
  // (`text-weak` → `text/weak`). Tokens without a known Figma counterpart
  // (typography utilities, shadow utilities, custom roots) keep their
  // original class name — the plugin's style-binder maps those by Tailwind
  // class directly.
  return aestheticOnly.map(t => ({
    cssProperty: t.cssProperty,
    tokenName: TAILWIND_TO_FIGMA_TOKEN_NAME[t.tokenName] ?? t.tokenName,
  }))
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

function isVisuallyHidden(s: CSSStyleDeclaration, rect: DOMRect): boolean {
  if (s.display === 'none') return true
  if (s.visibility === 'hidden' || s.visibility === 'collapse') return true
  if (parseFloat(s.opacity) === 0) return true
  // 0×0 bounding rect: guard with computed style so jsdom environments
  // (where getBoundingClientRect always returns 0×0) don't produce false
  // positives on unstyled elements whose computed width is 'auto'.
  if (rect.width === 0 || rect.height === 0) {
    if (s.width === '0px' || s.height === '0px') return true
  }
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

async function walkNode(
  el: Walkable,
  parentRect: { left: number; top: number },
  depth: number,
  opts: WalkOptions,
  counter: { count: number },
): Promise<FigmaExportNode | null> {
  // Depth guard
  if (depth > FIGMA_EXPORT_LIMITS.depthMax) return null

  // Node count guard
  if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) return null

  // Read computed style once
  const styles = window.getComputedStyle(el)
  const rect = el.getBoundingClientRect()

  // Skip visually hidden elements and their entire subtrees BEFORE
  // incrementing the counter — hidden nodes (display:none overlays, portals)
  // must not consume slots from the nodesMax budget.
  if (isVisuallyHidden(styles, rect)) return null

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

  const tokens = extractTokens(el, styles)
  const resolved = resolveComponent(el)
  const vueComponent = resolved
    ? { name: resolved.name, props: resolved.props }
    : undefined
  const mapping = resolved?.mapping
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

  const node: FigmaExportNode = {
    id: nextNodeId(),
    tag: el.tagName.toLowerCase(),
    rect: nodeRect,
    computed,
    ...(tokens && { tokens }),
    ...(classList.length > 0 && { classes: classList }),
    ...(vueComponent && { vueComponent }),
    ...(mapping && { mapping }),
    children: [],
  }

  // Text content (PII gate)
  if (opts.includeTextContent) {
    const text = extractDirectText(el)
    if (text) node.text = text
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
  const thisAbsRect = { left: rect.left, top: rect.top }
  const children: FigmaExportNode[] = []
  if (el.tagName.toLowerCase() !== 'svg') {
    for (const child of Array.from(el.children)) {
      // Skip denylist subtrees
      if (isDenylisted(child)) continue
      // Recurse both HTML and SVG element children. The previous
      // `instanceof HTMLElement` check silently dropped any inline SVG
      // (decorative icons, glyphs, illustrations) so cloned subtrees came
      // out blank wherever the source had vector content.
      if (!(child instanceof HTMLElement) && !(child instanceof SVGElement)) continue

      const childNode = await walkNode(child, thisAbsRect, depth + 1, opts, counter)
      if (childNode) children.push(childNode)

      // Stop if node cap reached
      if (counter.count >= FIGMA_EXPORT_LIMITS.nodesMax) break
    }
  }
  node.children = children

  // Phase 1.6 + visual-leaf safety net: PNG snapshot so the renderer has
  // pixels for anything Figma's structural primitives can't reproduce —
  // pseudo-elements (::before/::after with content), background-images
  // (gradients/patterns), masks, filters, AND any leaf element that ends
  // up structurally empty (no children, no text, no svg/img source). The
  // renderer prefers structural rendering and falls back to the raster
  // only when needed.
  //
  // Note: the original Phase 1.6 raster was gated behind `includeTextContent`
  // ("raster pixels can carry text"), but that's too coarse — a decorative
  // tree-line `<div class="hui-tree-node-line">` has no text content at all,
  // yet the gate would silently drop its raster whenever the caller asked
  // for layout-only export. The `includeTextContent` flag continues to gate
  // text capture (node.text) — raster capture stands on its own.
  if (shouldCaptureRaster(el, styles, node)) {
    const raster = await captureRasterSnapshot(el as HTMLElement)
    if (raster) node.rasterSnapshot = raster
  }

  // Mapped components are NO LONGER sealed (Phase 1.2). The walker emits both
  // `mapping` AND `children` so the plugin can choose per-node + mode: smart
  // mode renders the editable HDS instance; default mode (or fallback) clones
  // the walked subtree. Without this, fallback paths render empty composites
  // (e.g., HModal body content missing when the instance can't be reconciled).

  return node
}

/**
 * Decide whether this element needs a raster snapshot — the LAST-RESORT path
 * for visuals the figma-holistics renderer can't reproduce structurally.
 *
 * Audit of what the renderer DOES handle today (so we don't raster over
 * working structural fills):
 *   - `background-color`               → SOLID paint via applyFills
 *   - `linear/radial/conic-gradient()` → GRADIENT_* paint via applyFills + parseGradient
 *   - `border`                         → strokes (per-side widths, dashed)
 *   - `border-radius` + `overflow:hidden` → corner radii + clipsContent
 *   - `box-shadow`                     → DROP_SHADOW/INNER_SHADOW effects
 *   - `filter: blur(...)`              → LAYER_BLUR effect
 *   - `backdrop-filter: blur(...)`     → BACKGROUND_BLUR effect
 *   - `transform: rotate(...)`         → node.rotation
 *   - All text properties              → applyTextStyling
 *
 * Triggers raster ONLY where the renderer has a real gap:
 *
 *   1. `<svg>` / `<img>` — the primary asset path (createNodeFromSvg /
 *      createImageAsync) can fail on complex SVG features or broken URLs.
 *   2. Pseudo-element content (::before / ::after with non-'none' content) —
 *      browser-generated, not in the DOM at all.
 *   3. "Visual leaf" — no walked children, no text, no svg/img source. The
 *      element's appearance comes from class-based CSS we can't fully
 *      enumerate (tree-line divs, decorative spacers, dividers, custom
 *      separators).
 *   4. `filter` with non-blur functions (drop-shadow, grayscale, brightness,
 *      contrast, saturate, hue-rotate, invert, sepia) — applyEffects only
 *      extracts `blur(...)`; everything else would be silently dropped.
 *
 * Explicit non-triggers (renderer handles them — raster would double-paint):
 *   - linear/radial/conic gradients      → GRADIENT_* via parseGradient
 *   - `background-image: url(...)`       → IMAGE paint via createImageAsync
 *   - background-position/size/repeat    → per-paint scaleMode + imageTransform
 *   - solid backgrounds, borders, shadows, blur filters, rotations
 *
 * Known gaps NOT covered here (would need walker capture + raster):
 *   - `mask` / `clip-path` — not in ComputedStyles today
 *   - `mix-blend-mode`, `background-blend-mode`
 */
function shouldCaptureRaster(
  el: Walkable,
  styles: CSSStyleDeclaration,
  node: FigmaExportNode,
): boolean {
  const tag = el.tagName.toLowerCase()

  // (1) Asset primary path may fail — snapshot as safety net.
  if (tag === 'svg' || tag === 'img') return true

  // (2) Pseudo-element generated content.
  if (hasVisiblePseudoElement(el)) return true

  // (3) Visual leaf.
  const isVisualLeaf =
    node.children.length === 0
    && !node.text
    && !node.svgSource
    && !node.imageSrc
    && !node.image
  if (isVisualLeaf) return true

  // (4) Non-blur filter functions — applyEffects only extracts blur(); other
  //     filter functions (drop-shadow, grayscale, brightness, contrast,
  //     saturate, hue-rotate, invert, sepia) need raster to render correctly.
  const filter = styles.filter
  if (filter && filter !== 'none' && !isOnlyBlur(filter)) return true

  // url() backgrounds intentionally NOT a raster trigger: applyFills handles
  // them natively via figma.createImageAsync → IMAGE paint (alongside the
  // existing gradient parsing for linear/radial/conic). Mapping covers
  // background-size (cover→FILL, contain→FIT) and background-position via
  // the per-paint imageTransform.

  return false
}

/**
 * `true` when the `filter` value contains only `blur(...)` calls (one or
 * more). Anything else (drop-shadow, grayscale, brightness, etc.) needs
 * raster because applyEffects only knows how to extract blur.
 */
function isOnlyBlur(filter: string): boolean {
  return /^(\s*blur\(\s*[\d.]+\s*(?:px|rem|em)?\s*\)\s*)+$/i.test(filter)
}

function hasVisiblePseudoElement(el: Walkable): boolean {
  for (const pseudo of ['::before', '::after'] as const) {
    try {
      const ps = window.getComputedStyle(el, pseudo)
      if (!ps) continue
      const content = ps.content
      // `'none'` / `'normal'` / missing → no generated content at all.
      if (!content || content === 'none' || content === 'normal') continue

      // CSS computed `content` quotes string literals: `content: "→"` reads
      // back as `'"→"'`. Treat any non-empty-string content as visible (the
      // glyphs / counter number / attr() value / url() image will paint even
      // without explicit width/height — `width: auto` reads as `'auto'` so a
      // pure dimension check misses them).
      const isEmptyString = content === '""' || content === "''"
      if (!isEmptyString) return true

      // `content: ""` is the "draw a line/dot/decoration" pattern — the
      // pseudo is only visible when it has a sized box or coloured fill.
      const w = parseFloat(ps.width) || 0
      const h = parseFloat(ps.height) || 0
      const bg = ps.backgroundColor
      const hasBg = bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)'
      const border = parseFloat(ps.borderTopWidth) + parseFloat(ps.borderRightWidth)
        + parseFloat(ps.borderBottomWidth) + parseFloat(ps.borderLeftWidth)
      if (w > 0 || h > 0 || hasBg || border > 0) return true
    } catch {
      // jsdom may not implement pseudo-element computed styles — skip.
    }
  }
  return false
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

  const rootRect = root.getBoundingClientRect()

  // Root's parent is conceptually the packet origin (0, 0) — feed its own
  // rect so the root node ends up at (0, 0) in its own coordinate space.
  const rootParent = { left: rootRect.left, top: rootRect.top }
  const rootNode = await walkNode(root, rootParent, 1, opts, counter)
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

  const children: FigmaExportNode[] = []
  const syntheticParent = { left: syntheticRootRect.left, top: syntheticRootRect.top }
  for (const root of roots) {
    if (isDenylisted(root)) continue
    const child = await walkNode(root, syntheticParent, 2, { ...opts, _counter: counter }, counter)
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
