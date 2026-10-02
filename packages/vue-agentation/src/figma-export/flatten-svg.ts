// =============================================================================
// SVG flattener — produces a self-contained SVG XML string from a live DOM
// element. Generic; makes no library-specific assumptions.
//
// Why this exists: an SVG rendered in a browser has CONTEXT — sprite refs
// (`<use href="#id">`) targeting symbols elsewhere in the document or in a
// shadow root, gradient/filter defs referenced via `url(#id)`, and CSS-derived
// values like `currentColor`. When we capture `outerHTML` and ship it to
// Figma's sandboxed `createNodeFromSvg`, that context is lost: refs don't
// resolve, gradients render as black, currentColor falls back to default.
//
// We flatten by walking the clone and copying every referenced node from the
// live DOM into the clone. After flattening the SVG is fully self-contained
// and `createNodeFromSvg` renders it as real vector geometry.
//
// Reference lookups go through `svgEl.getRootNode()` so SVGs inside shadow
// DOM resolve against their local shadow root, not the document. Falls
// through to document-scoped lookup for light-DOM SVGs.
// =============================================================================

type Finder = (id: string) => Element | null

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

/**
 * Returns a self-contained SVG XML string from a live DOM element. The live
 * element is not mutated.
 */
export function flattenSvgForCapture(svgEl: SVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGElement
  const root = svgEl.getRootNode() as Document | ShadowRoot

  const findById: Finder = (id) => {
    if (!id) return null
    // ShadowRoot.getElementById exists in modern browsers; Document.getElementById is universal.
    if ('getElementById' in root) {
      const hit = (root as Document | ShadowRoot).getElementById(id)
      if (hit) return hit
    }
    // Fall through to document — handles cases where the SVG sits in shadow
    // DOM but its sprite sheet lives in the light DOM (uncommon but legal).
    return typeof document !== 'undefined' ? document.getElementById(id) : null
  }

  // Bake live computed paints (fill / stroke / stroke-width / opacities) BEFORE
  // the use/url inlining mutates the tree — paths styled by scoped CSS, class
  // selectors, or external stylesheets have no inline fill in the markup, and
  // Figma's createNodeFromSvg has no way to discover those rules. We resolve
  // them once via getComputedStyle on the live element and write them onto the
  // clone as inline attributes so the captured XML is self-contained.
  bakeComputedPaints(clone, svgEl)
  inlineUseRefs(clone, findById)
  inlineUrlRefs(clone, findById)
  resolveCurrentColor(clone, svgEl)
  collapseRedundantNestedSvg(clone)
  ensureRootPixelDimensions(clone, svgEl)

  return new XMLSerializer().serializeToString(clone)
}

// ─── 0b. Pin the root svg's pixel size so Figma scales the viewBox ───────────

/**
 * Figma's `createNodeFromSvg` sizes the imported node from the root svg's
 * `width`/`height` ATTRIBUTES — it ignores CSS `style="width:…"`. With only a
 * `viewBox` and no width/height attrs, Figma uses the viewBox UNITS as the node
 * size (e.g. 64×64) and the plugin's later `resize()` keeps `stroke-width`
 * absolute — so a 4-unit stroke meant to render at 1px (64→16) stays 4px.
 *
 * Setting explicit pixel width/height from the element's rendered size makes
 * Figma scale the whole viewBox (geometry AND strokes) to the real icon size at
 * import, so strokes land at the correct weight. Only applied when the root has
 * a viewBox and no width/height attrs of its own.
 */
function ensureRootPixelDimensions(root: SVGElement, liveEl: SVGElement): void {
  if (!root.hasAttribute('viewBox')) return
  if (root.hasAttribute('width') && root.hasAttribute('height')) return

  let rect: DOMRect
  try {
    rect = liveEl.getBoundingClientRect()
  } catch {
    return
  }
  const w = Math.round(rect.width)
  const h = Math.round(rect.height)
  if (w > 0 && !root.hasAttribute('width')) root.setAttribute('width', String(w))
  if (h > 0 && !root.hasAttribute('height')) root.setAttribute('height', String(h))
}

// ─── 0. Collapse a redundant nested root <svg> ───────────────────────────────

/**
 * Figma's `createNodeFromSvg` does NOT propagate a nested `<svg>`'s viewBox
 * scale to `stroke-width` — a `<symbol>` inlined as a nested `<svg viewBox=…>`
 * (the common @holistics/icon shape) renders strokes at the wrong weight (e.g.
 * a 4-unit stroke in a 0 0 64 64 viewBox shown at 16px should be ~1px, but
 * Figma paints it at 4px). When the root `<svg>` merely wraps a single nested
 * `<svg>` that owns the coordinate system, hoist that viewBox onto the root and
 * dissolve the nesting so Figma sees ONE coordinate system and scales the
 * stroke correctly.
 *
 * Only collapses the unambiguous case: root has no viewBox of its own, exactly
 * one child element which is an `<svg>` that fills the root (no x/y offset, no
 * explicit width/height other than 100%) and carries a viewBox. Anything else
 * (root already has a viewBox, multiple children, a positioned/sized inner svg)
 * is left untouched.
 */
function collapseRedundantNestedSvg(root: SVGElement): void {
  if (root.hasAttribute('viewBox')) return

  const children = Array.from(root.children)
  if (children.length !== 1) return
  const inner = children[0]
  if (!inner || inner.tagName.toLowerCase() !== 'svg') return

  const x = inner.getAttribute('x')
  const y = inner.getAttribute('y')
  const w = inner.getAttribute('width')
  const h = inner.getAttribute('height')
  const fillsRoot =
    (x == null || x === '0') &&
    (y == null || y === '0') &&
    (w == null || w === '100%') &&
    (h == null || h === '100%')
  if (!fillsRoot) return

  const viewBox = inner.getAttribute('viewBox')
  if (!viewBox) return

  root.setAttribute('viewBox', viewBox)
  const preserve = inner.getAttribute('preserveAspectRatio')
  if (preserve && !root.hasAttribute('preserveAspectRatio')) {
    root.setAttribute('preserveAspectRatio', preserve)
  }

  // If the inner svg carried presentation attrs (fill/stroke/color inherited
  // from a <use>), keep them by wrapping its children in a <g> so inheritance
  // to those children is preserved. Otherwise move the children up directly.
  const ownerDoc = root.ownerDocument
  const innerPresentation = ownerDoc
    ? PRESENTATION_ATTRS.filter(a => inner.hasAttribute(a))
    : []
  let container: Element = root
  if (innerPresentation.length > 0 && ownerDoc) {
    const g = ownerDoc.createElementNS(SVG_NS, 'g')
    for (const a of innerPresentation) g.setAttribute(a, inner.getAttribute(a)!)
    root.appendChild(g)
    container = g
  }
  for (const child of Array.from(inner.children)) {
    container.appendChild(child.cloneNode(true))
  }
  inner.remove()
}

// ─── 1. <use href="#id"> sprite refs ─────────────────────────────────────────

/**
 * Resolve every `<use href="#id">` / `<use xlink:href="#id">` by inlining the
 * referenced element's content. Handles `<symbol>` (which renders as if it
 * were a fragment), `<g>`, and any other group container. Bypasses external-
 * URL refs (`href="https://…"`) since we can't safely fetch at capture time.
 */
function inlineUseRefs(root: SVGElement, findById: Finder): void {
  // Walk a fresh list each iteration since inlining mutates the tree.
  let safety = 32 // depth-of-indirection cap; symbols can nest <use>
  while (safety-- > 0) {
    const uses = Array.from(root.querySelectorAll('use'))
    if (uses.length === 0) return
    let changed = false
    for (const use of uses) {
      const href = use.getAttribute('href') ?? use.getAttributeNS(XLINK_NS, 'href') ?? use.getAttribute('xlink:href')
      if (!href || !href.startsWith('#')) continue
      const target = findById(href.slice(1))
      if (!target) continue
      const inlined = inlineUseTarget(use, target)
      if (inlined) {
        use.parentNode?.replaceChild(inlined, use)
        changed = true
      }
    }
    if (!changed) return
  }
}

/**
 * Translate a referenced element + its <use> into an inlined SVG fragment.
 *
 *   <symbol id="x" viewBox="…"><path …/></symbol> + <use href="#x" x=… y=… w=… h=…/>
 *     →   <svg x="…" y="…" width="…" height="…" viewBox="…"><path …/></svg>
 *
 *   <g id="x"><path …/></g> + <use href="#x" x=… y=…/>
 *     →   <g transform="translate(x,y)"><path …/></g>
 *
 * We always preserve the <use>'s positioning and dimension attributes so the
 * inlined fragment occupies the same box the original sprite ref did.
 */
function inlineUseTarget(use: Element, target: Element): Element | null {
  const ownerDoc = use.ownerDocument
  if (!ownerDoc) return null

  const x = use.getAttribute('x') ?? '0'
  const y = use.getAttribute('y') ?? '0'
  const width = use.getAttribute('width')
  const height = use.getAttribute('height')

  if (target.tagName.toLowerCase() === 'symbol') {
    // <symbol> establishes a new viewport when rendered through <use>. The
    // safest, most generic translation: wrap the symbol's children in an
    // <svg> element with the symbol's viewBox + the <use>'s box. Figma's
    // SVG parser handles nested <svg> fine.
    const wrapper = ownerDoc.createElementNS(SVG_NS, 'svg')
    if (x !== '0') wrapper.setAttribute('x', x)
    if (y !== '0') wrapper.setAttribute('y', y)
    if (width) wrapper.setAttribute('width', width)
    if (height) wrapper.setAttribute('height', height)
    const viewBox = target.getAttribute('viewBox')
    if (viewBox) wrapper.setAttribute('viewBox', viewBox)
    const preserve = target.getAttribute('preserveAspectRatio')
    if (preserve) wrapper.setAttribute('preserveAspectRatio', preserve)
    for (const child of Array.from(target.children)) {
      const cloned = child.cloneNode(true) as Element
      wrapper.appendChild(cloned)
      // Bake the live symbol child's computed paints onto the clone. Symbols
      // are styled by sprite-scoped CSS (a <style> in the sprite, or fill/stroke
      // on the sprite svg) that does NOT travel with a bare cloneNode — so a
      // stroke-only symbol path would lose its `fill: none` and Figma would fill
      // it black. Re-running the paint baker against the live source fixes that.
      bakeComputedPaints(cloned as SVGElement, child as SVGElement)
    }
    // Carry <use>'s presentation attrs (fill, stroke, opacity, …) onto the
    // wrapper so inheritance reaches the inlined children.
    copyPresentationAttrs(use, wrapper)
    return wrapper
  }

  // Non-symbol target (<g>, <path>, <svg>, etc.). Wrap in a <g> with a
  // translate so x/y from <use> still apply.
  const g = ownerDoc.createElementNS(SVG_NS, 'g')
  if (x !== '0' || y !== '0') g.setAttribute('transform', `translate(${x},${y})`)
  copyPresentationAttrs(use, g)
  const clonedTarget = target.cloneNode(true) as Element
  g.appendChild(clonedTarget)
  // Same reason as the symbol branch: bake paints from the live referenced node.
  bakeComputedPaints(clonedTarget as SVGElement, target as SVGElement)
  return g
}

const PRESENTATION_ATTRS = [
  'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity',
  'opacity', 'color',
  'transform',
] as const

function copyPresentationAttrs(from: Element, to: Element): void {
  for (const attr of PRESENTATION_ATTRS) {
    const v = from.getAttribute(attr)
    if (v != null && !to.hasAttribute(attr)) to.setAttribute(attr, v)
  }
}

// ─── 2. fill="url(#id)" / stroke="url(#id)" / filter="url(#id)" refs ────────

const URL_REF_ATTRS = ['fill', 'stroke', 'filter', 'mask', 'clip-path'] as const

/**
 * For any attribute that points to a defs node via `url(#id)`, look up #id
 * in the live DOM and copy the definition into the clone's local <defs>
 * (creating <defs> if absent). Idempotent — won't duplicate a def we've
 * already inlined this pass.
 */
function inlineUrlRefs(root: SVGElement, findById: Finder): void {
  const ownerDoc = root.ownerDocument
  if (!ownerDoc) return

  const inlinedIds = new Set<string>()
  // Pre-scan: an existing local <defs> may already contain ids; record them
  // so we don't duplicate.
  for (const def of Array.from(root.querySelectorAll('defs > *'))) {
    const id = def.getAttribute('id')
    if (id) inlinedIds.add(id)
  }

  let safety = 16
  while (safety-- > 0) {
    const todo: string[] = []
    walkAll(root, (el) => {
      for (const attr of URL_REF_ATTRS) {
        const v = el.getAttribute(attr)
        if (!v) continue
        const m = v.match(/^url\(#([^)]+)\)$/)
        if (!m) continue
        const id = m[1]
        if (!inlinedIds.has(id)) todo.push(id)
      }
    })

    if (todo.length === 0) return

    const defs = ensureDefs(root, ownerDoc)
    let inlinedThisPass = false
    for (const id of todo) {
      if (inlinedIds.has(id)) continue
      const target = findById(id)
      if (!target) continue
      defs.appendChild(target.cloneNode(true))
      inlinedIds.add(id)
      inlinedThisPass = true
    }
    if (!inlinedThisPass) return
    // Loop again — the newly-inlined defs may themselves reference more defs
    // (gradient stops sometimes reference other gradients).
  }
}

function ensureDefs(root: SVGElement, ownerDoc: Document): Element {
  const existing = root.querySelector(':scope > defs')
  if (existing) return existing
  const defs = ownerDoc.createElementNS(SVG_NS, 'defs')
  root.insertBefore(defs, root.firstChild)
  return defs
}

// ─── 3. currentColor resolution ──────────────────────────────────────────────

/**
 * Replace `currentColor` literals on `fill` / `stroke` / `color` with the
 * live element's computed `color`. SVG inherits `currentColor` from the
 * nearest ancestor's CSS — by the time the clone reaches Figma, that
 * ancestor is gone, so the literal needs to be expanded here.
 */
function resolveCurrentColor(clone: SVGElement, liveEl: SVGElement): void {
  if (typeof window === 'undefined') return
  const color = window.getComputedStyle(liveEl).color || 'currentColor'
  // If computed is itself 'currentColor' (rare — usually inherited from body),
  // we can't do better than leave it; Figma will treat it as black.
  if (color === 'currentColor') return

  walkAll(clone, (el) => {
    for (const attr of ['fill', 'stroke', 'color'] as const) {
      const v = el.getAttribute(attr)
      if (v === 'currentColor') el.setAttribute(attr, color)
    }
    // Also handle the inline style="…" form some authors use.
    const style = el.getAttribute('style')
    if (style && style.includes('currentColor')) {
      el.setAttribute('style', style.replace(/currentColor/g, color))
    }
  })

  // The root <svg> itself often gets its color from the parent — apply it
  // explicitly so descendants without a `color` attr still inherit correctly.
  if (!clone.hasAttribute('color')) clone.setAttribute('color', color)
}

// ─── 4. Computed-paint bake ──────────────────────────────────────────────────

// Tags that can carry a Figma-renderable paint after createNodeFromSvg.
// Container tags (g, svg) inherit to their children — we still bake their
// computed values so descendants without paint of their own get the right
// inherited fill/stroke when CSS removes the inheritance chain at clone time.
const PAINT_BEARING_TAGS: ReadonlySet<string> = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polygon', 'polyline',
  'rect', 'text', 'tspan', 'use',
])

const DEFAULT_FILL = 'rgb(0, 0, 0)'

/**
 * Walk the LIVE element + the cloned element in lockstep, reading computed
 * `fill` / `stroke` / `stroke-width` / `fill-opacity` / `stroke-opacity` off
 * the live element and baking them as inline attributes on the clone. Lets us
 * preserve paint resolved by CSS rules (Vue scoped styles, external
 * stylesheets, class selectors) — the clone leaves the host page's CSS
 * context and Figma's `createNodeFromSvg` has no way to discover those rules.
 *
 * Skips elements that already carry an explicit inline value for the property
 * being baked: an author who wrote `fill="none"` meant no fill, and we
 * shouldn't paper over that with the computed inherited paint.
 *
 * Run BEFORE the use/url ref inlining passes so the clone and live trees
 * still have identical structure during the lockstep walk.
 */
export function bakeComputedPaints(clone: SVGElement, live: SVGElement): void {
  if (typeof window === 'undefined') return
  walkPair(clone, live, bakeOneElement)
}

function bakeOneElement(cloneEl: Element, liveEl: Element): void {
  const tag = cloneEl.tagName.toLowerCase()
  if (!PAINT_BEARING_TAGS.has(tag)) return
  let cs: CSSStyleDeclaration
  try {
    cs = window.getComputedStyle(liveEl)
  } catch {
    return
  }

  if (!cloneEl.hasAttribute('fill')) {
    const v = cs.fill
    if (v === 'none') {
      // Stroke-only icon (CSS `fill: none`). Figma defaults an ABSENT fill to
      // black, so the `none` must be baked explicitly or the vector picks up an
      // unwanted black fill that wasn't in the rendered SVG.
      cloneEl.setAttribute('fill', 'none')
    } else if (v && v !== 'currentColor' && v !== DEFAULT_FILL) {
      // Skip the spec default (black) — Figma uses black anyway.
      cloneEl.setAttribute('fill', v)
    }
  }

  if (!cloneEl.hasAttribute('stroke')) {
    const v = cs.stroke
    // Stroke default is `none`; only bake when CSS actually painted one.
    if (v && v !== 'none' && v !== 'currentColor') {
      cloneEl.setAttribute('stroke', v)
    }
  }

  if (!cloneEl.hasAttribute('stroke-width')) {
    const v = cs.strokeWidth
    const n = parseFloat(v)
    // Default is `1` — skip to keep the markup tidy; bake any custom width.
    if (v && Number.isFinite(n) && n > 0 && n !== 1) {
      cloneEl.setAttribute('stroke-width', v)
    }
  }

  if (!cloneEl.hasAttribute('fill-opacity')) {
    const v = cs.fillOpacity
    const n = parseFloat(v)
    if (Number.isFinite(n) && n >= 0 && n < 1) {
      cloneEl.setAttribute('fill-opacity', String(n))
    }
  }

  if (!cloneEl.hasAttribute('stroke-opacity')) {
    const v = cs.strokeOpacity
    const n = parseFloat(v)
    if (Number.isFinite(n) && n >= 0 && n < 1) {
      cloneEl.setAttribute('stroke-opacity', String(n))
    }
  }
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function walkAll(root: Element, visit: (el: Element) => void): void {
  visit(root)
  for (const child of Array.from(root.children)) walkAll(child, visit)
}

/**
 * Walk two trees in lockstep, calling `visit` on each (clone, live) pair.
 * Assumes the trees have identical structure — caller must invoke before any
 * mutation that changes the clone's shape (use/url ref inlining).
 */
function walkPair(
  cloneRoot: Element,
  liveRoot: Element,
  visit: (cloneEl: Element, liveEl: Element) => void,
): void {
  visit(cloneRoot, liveRoot)
  const cChildren = cloneRoot.children
  const lChildren = liveRoot.children
  const len = Math.min(cChildren.length, lChildren.length)
  for (let i = 0; i < len; i++) {
    walkPair(cChildren[i]!, lChildren[i]!, visit)
  }
}
