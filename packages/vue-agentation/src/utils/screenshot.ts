// =============================================================================
// Drawing Screenshots
// =============================================================================
//
// Captures a DOM region with drawing strokes composited on top.
//
// Uses `modern-screenshot` (optional peer dep) for DOM-to-image capture.
// If not installed, falls back to stroke-only canvas capture.
//
// captureElementWithBands: Canvas 2D hybrid approach — uses domToCanvas for
// the element's rendered content, then draws band geometry on top using Canvas
// 2D API. Avoids fixed-positioning coordinate mismatch that would occur when
// capturing document.body with fixed-positioned band strips.
//

import UPNG from 'upng-js'
import {
  buildBandTree,
  computeBandSet,
  type BandSet,
  type BandSides,
  type BandTreeNode,
} from '../handoff/bands-geometry'
import type { Rect } from '../measurement/types'
import { isHtmlElement } from './frame-pierce';
import { captureWithVideoFrames } from './capture-video-frames';

// Cache the import result so we only try once
let _domCaptureModule: {
  domToCanvas: (node: Node, options?: Record<string, unknown>) => Promise<HTMLCanvasElement>;
} | null | undefined; // null = tried and failed, undefined = not tried yet

async function getDomCapture() {
  if (_domCaptureModule !== undefined) return _domCaptureModule;
  try {
    _domCaptureModule = await import("modern-screenshot");
    return _domCaptureModule;
  } catch {
    _domCaptureModule = null;
    return null;
  }
}

/**
 * Check whether DOM capture is available (modern-screenshot is installed).
 * Returns a cached result after the first check.
 */
export async function isDomCaptureAvailable(): Promise<boolean> {
  return (await getDomCapture()) !== null;
}


// ---------------------------------------------------------------------------
// Find capture target element
// ---------------------------------------------------------------------------

/**
 * Find the smallest DOM element that covers a given viewport region.
 * Uses elementsFromPoint to get all elements at the region center,
 * then picks the smallest one that fully contains the capture area.
 */
function findCaptureTarget(
  captureX: number,
  captureY: number,
  captureW: number,
  captureH: number,
): HTMLElement {
  const cx = captureX + captureW / 2;
  const cy = captureY + captureH / 2;

  // elementsFromPoint returns elements from most specific (smallest) to least
  const elements = document.elementsFromPoint(cx, cy);

  for (const el of elements) {
    if (!(isHtmlElement(el))) continue;
    // Skip agentation UI
    if (el.hasAttribute("data-agentation-root")) continue;
    if (el.closest?.("[data-agentation-root]")) continue;
    // Skip the targeting click-shield — it covers the viewport and renders blank
    if (el.hasAttribute("data-agentation-shield")) continue;
    if (el.tagName === "CANVAS") continue;
    // Skip html/body — we want something more specific
    if (el === document.documentElement || el === document.body) continue;

    const rect = el.getBoundingClientRect();
    // Accept elements that cover at least ~90% of the capture region
    if (
      rect.left <= captureX + captureW * 0.1 &&
      rect.top <= captureY + captureH * 0.1 &&
      rect.right >= captureX + captureW * 0.9 &&
      rect.bottom >= captureY + captureH * 0.9
    ) {
      return el;
    }
  }

  return document.body;
}

// ---------------------------------------------------------------------------
// DOM capture (modern-screenshot)
// ---------------------------------------------------------------------------

/**
 * Capture a viewport region as a JPEG data URL using DOM-to-image.
 * Composites drawing strokes on top.
 *
 * Returns null if modern-screenshot is not installed or capture fails.
 */
export async function captureDomRegion(
  regionX: number,
  regionY: number,
  regionW: number,
  regionH: number,
  strokes: Array<{
    points: Array<{ x: number; y: number }>;
    color: string;
    fixed: boolean;
  }>,
  padding = 32,
  quality = 0.85,
): Promise<string | null> {
  const mod = await getDomCapture();
  if (!mod) return null;

  // Region to capture in viewport coords
  const captureX = Math.max(0, regionX - padding);
  const captureY = Math.max(0, regionY - padding);
  const captureW = regionW + padding * 2;
  const captureH = regionH + padding * 2;

  // Output size (capped)
  const maxDim = 600;
  const outScale = Math.min(1, maxDim / Math.max(captureW, captureH));
  const outW = Math.round(captureW * outScale);
  const outH = Math.round(captureH * outScale);
  if (outW < 1 || outH < 1) return null;

  // Hide agentation UI so it doesn't appear in the capture
  const agentationRoot = document.querySelector("[data-agentation-root]") as HTMLElement | null;
  const prevVisibility = agentationRoot?.style.visibility;
  if (agentationRoot) agentationRoot.style.visibility = "hidden";

  try {
    const target = findCaptureTarget(captureX, captureY, captureW, captureH);
    const targetRect = target.getBoundingClientRect();

    // Render the target element at 1:1 CSS pixel scale
    const domCanvas = await captureWithVideoFrames(target, {
      backgroundColor: "#ffffff",
      timeout: 5000,
      onCreateForeignObjectSvg: freezeAnimations,
    }, mod.domToCanvas);

    // domToCanvas renders the element's full scrollable content.
    // We need to map our viewport capture region to the domCanvas coords.
    //
    // For non-scrollable elements: domCanvas size ≈ targetRect size
    // For scrollable elements: domCanvas size ≈ scrollWidth × scrollHeight
    //
    // The offset within the canvas depends on whether the target has scrolled content.
    // Use the ratio of canvas size to actual element dimensions.
    const ratioX = domCanvas.width / (target.scrollWidth || targetRect.width);
    const ratioY = domCanvas.height / (target.scrollHeight || targetRect.height);

    // Convert viewport offset to element-content offset
    // targetRect.top is viewport-relative; for scrolled elements we need to add scrollTop
    const scrollLeft = target === document.body ? window.scrollX : target.scrollLeft;
    const scrollTop = target === document.body ? window.scrollY : target.scrollTop;

    const elContentX = (captureX - targetRect.left + scrollLeft) * ratioX;
    const elContentY = (captureY - targetRect.top + scrollTop) * ratioY;
    const cropW = captureW * ratioX;
    const cropH = captureH * ratioY;

    // Create output canvas and crop
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // White background in case crop extends beyond domCanvas
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);

    ctx.drawImage(
      domCanvas,
      elContentX, elContentY, cropW, cropH,
      0, 0, outW, outH,
    );

    // Composite drawing strokes on top
    drawStrokesOnCanvas(ctx, strokes, captureX, captureY, outScale);

    return canvas.toDataURL("image/jpeg", quality);
  } catch (err) {
    console.warn("[Agentation] DOM capture failed:", err);
    return null;
  } finally {
    // Always restore agentation UI
    if (agentationRoot) agentationRoot.style.visibility = prevVisibility ?? "";
  }
}

// ---------------------------------------------------------------------------
// Stroke-only fallback
// ---------------------------------------------------------------------------

/**
 * Capture drawing strokes as a PNG data URL (fallback when DOM capture
 * isn't available). Renders strokes on a light background.
 */
export function captureDrawingStrokes(
  regionX: number,
  regionY: number,
  regionW: number,
  regionH: number,
  strokes: Array<{
    points: Array<{ x: number; y: number }>;
    color: string;
    fixed: boolean;
  }>,
  padding = 32,
): string | null {
  try {
    const captureX = Math.max(0, regionX - padding);
    const captureY = Math.max(0, regionY - padding);
    const captureW = regionW + padding * 2;
    const captureH = regionH + padding * 2;

    const maxDim = 400;
    const scale = Math.min(1, maxDim / Math.max(captureW, captureH));
    const outW = Math.round(captureW * scale);
    const outH = Math.round(captureH * scale);

    if (outW < 1 || outH < 1) return null;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fillRect(0, 0, outW, outH);

    drawStrokesOnCanvas(ctx, strokes, captureX, captureY, scale);

    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn("[Agentation] Stroke capture failed:", err);
    return null;
  }
}

function textNodeRects(el: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if ((t.textContent ?? '').trim() === '') continue
    range.selectNodeContents(t)
    for (const r of Array.from(range.getClientRects())) if (r.width > 0 && r.height > 0) rects.push(r)
  }
  range.detach?.()
  return rects
}

// A range over an element that holds child elements also reports those elements' boxes,
// so counting its rects can't tell one line from two. Compare the text boxes themselves:
// on a single line their vertical midpoints stay within half a box of each other, even
// when a label and a smaller value share the line at different font sizes.
function isSingleLine(rects: DOMRect[]): boolean {
  if (rects.length === 0) return false
  let minMid = Infinity
  let maxMid = -Infinity
  let minHeight = Infinity
  for (const r of rects) {
    const mid = r.top + r.height / 2
    minMid = Math.min(minMid, mid)
    maxMid = Math.max(maxMid, mid)
    minHeight = Math.min(minHeight, r.height)
  }
  return maxMid - minMid < minHeight / 2
}

// ---------------------------------------------------------------------------
// Pin live wrap decisions
// ---------------------------------------------------------------------------
//
// Why this exists: modern-screenshot clones the DOM into an SVG <foreignObject>
// and lets the browser re-measure text. That re-measurement disagrees with the
// live page by fractions of a pixel per glyph — enough to push short strings
// sitting near their container edge (e.g. "1d ago" in a tight column) over
// the line and force a wrap that wasn't there.
//
// Fix: walk the live tree, find every text-bearing element whose contents
// currently render on exactly one line, and inline-style it with
// `white-space: nowrap`. The user perceives nothing (it was already one line);
// the clone is now physically forbidden from wrapping it.
//
// Returns a revert fn that restores original inline styles after capture.

function pinLiveWrapDecisions(root: HTMLElement): () => void {
  const reverts: Array<() => void> = []

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as HTMLElement
      // Only elements that directly contain non-empty text.
      let hasText = false
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '') {
          hasText = true
          break
        }
      }
      return hasText ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    },
  })

  let node = walker.nextNode() as HTMLElement | null
  while (node) {
    const el = node
    // Skip elements where author explicitly said "do wrap" — we only pin
    // currently-single-line text, but we still want to respect pre/nowrap
    // intent rather than re-asserting it.
    const cs = getComputedStyle(el)
    if (cs.whiteSpace !== 'nowrap' && cs.whiteSpace !== 'pre' && isSingleLine(textNodeRects(el))) {
      const prev = el.style.whiteSpace
      el.style.whiteSpace = 'nowrap'
      reverts.push(() => {
        el.style.whiteSpace = prev
      })
    }
    node = walker.nextNode() as HTMLElement | null
  }

  return () => {
    for (const r of reverts) r()
  }
}

// ---------------------------------------------------------------------------
// Shared capture helpers
// ---------------------------------------------------------------------------

function sameOrigin(url: string): boolean {
  try { return new URL(url, window.location.href).origin === window.location.origin } catch { return true }
}

/** modern-screenshot `fetchFn`: routes cross-origin images through /api/img-proxy. */
async function proxyCrossOriginImage(url: string): Promise<string | false> {
  if (!url || sameOrigin(url) || url.startsWith('data:') || url.startsWith('blob:')) return false
  try {
    const res = await fetch(`/api/img-proxy?url=${encodeURIComponent(url)}`)
    return res.ok ? await res.text() : false
  } catch { return false }
}

// Wait for fonts so the SVG <foreignObject> embedder doesn't fall back to
// system metrics — that mismatch is what makes short strings like "1d ago"
// wrap inside the screenshot when they don't on the live page.
async function settleFonts(): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ])
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

// =============================================================================
// captureRegionPng — selection screenshot
// =============================================================================

export type ViewportRegion = { left: number; top: number; width: number; height: number }

type OuterShadow = { x: number; y: number; blur: number; spread: number; color: string }

const MAX_SHADOW_BLEED = 96

function parseOuterShadows(value: string): OuterShadow[] {
  if (!value || value === 'none') return []
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) {
      parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  parts.push(value.slice(start))

  const shadows: OuterShadow[] = []
  for (const raw of parts) {
    const part = raw.trim()
    if (!part || /\binset\b/.test(part)) continue
    const color = part.match(/[a-z-]+\([^)]*\)|#[0-9a-f]{3,8}/i)?.[0] ?? 'rgba(0, 0, 0, 0.25)'
    const nums = (part.replace(color, '').match(/-?\d*\.?\d+(?=px)/g) ?? []).map(Number)
    if (nums.length < 2) continue
    shadows.push({ x: nums[0], y: nums[1], blur: Math.max(0, nums[2] ?? 0), spread: nums[3] ?? 0, color })
  }
  return shadows
}

function shadowBleed(shadows: OuterShadow[]): number {
  let bleed = 0
  for (const s of shadows) {
    bleed = Math.max(bleed, Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + Math.max(0, s.spread))
  }
  return Math.min(MAX_SHADOW_BLEED, Math.ceil(bleed))
}

/**
 * modern-screenshot copies each element's `animation` into the clone, where it restarts
 * from its first keyframe — a finished `fill-mode: both` fade-in renders invisible.
 * The live animated values are already inlined, so stopping animations keeps them.
 */
function freezeAnimations(svg: SVGElement): void {
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }'
  svg.appendChild(style)
}

/**
 * modern-screenshot keeps the root's own offsets, so a fixed, absolute or translated
 * root renders off its canvas. These pin the root clone at the origin.
 */
const ROOT_IN_PLACE = { position: 'relative', inset: 'auto', transform: 'none', translate: 'none' }

function isAgentationNode(el: Element): boolean {
  return !!el.closest('[data-agentation-root], [data-agentation-shield]')
}

/**
 * Nearest element whose box holds the whole region. Starts from the selection and
 * whatever is painted on top at the region's centre, so overlays are not dropped.
 */
function containingTarget(region: ViewportRegion, elements: HTMLElement[]): HTMLElement {
  const hit = document
    .elementsFromPoint(region.left + region.width / 2, region.top + region.height / 2)
    .find((el): el is HTMLElement => el instanceof HTMLElement && el.tagName !== 'CANVAS' && !isAgentationNode(el))
  const seeds = hit ? [...elements, hit] : elements
  let el: HTMLElement | null = seeds[0] ?? null
  for (const seed of seeds.slice(1)) while (el && !el.contains(seed)) el = el.parentElement
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const r = el.getBoundingClientRect()
    if (
      r.left <= region.left + 1 &&
      r.top <= region.top + 1 &&
      r.right >= region.left + region.width - 1 &&
      r.bottom >= region.top + region.height - 1
    ) return el
  }
  return document.body
}

/**
 * Capture a viewport region as a lossless, opaque PNG at a fixed pixel scale
 * (independent of devicePixelRatio). Agentation chrome is left out of the render.
 *
 * With `elements`, the crop grows by their box-shadow so rounded corners and
 * shadows come out as they look on the page.
 */
export async function captureRegionPng(
  region: ViewportRegion,
  scale = 2,
  elements: HTMLElement[] = [],
): Promise<Blob> {
  const mod = await getDomCapture()
  if (!mod) throw new Error('modern-screenshot not installed')

  await settleFonts()

  const live = elements.filter((el) => el.isConnected)
  let bleed = 0
  for (const el of live) bleed = Math.max(bleed, shadowBleed(parseOuterShadows(getComputedStyle(el).boxShadow)))
  const crop: ViewportRegion = {
    left: region.left - bleed,
    top: region.top - bleed,
    width: region.width + bleed * 2,
    height: region.height + bleed * 2,
  }

  const target = containingTarget(crop, live)
  const targetRect = target.getBoundingClientRect()

  const revertPins = pinLiveWrapDecisions(target)
  let domCanvas: HTMLCanvasElement
  try {
    domCanvas = await mod.domToCanvas(target, {
      timeout: 8000,
      scale,
      width: targetRect.width,
      height: targetRect.height,
      fetchFn: proxyCrossOriginImage,
      filter: (node: Node) => !(node instanceof Element && isAgentationNode(node)),
      style: ROOT_IN_PLACE,
      onCreateForeignObjectSvg: freezeAnimations,
    })
  } finally {
    revertPins()
  }

  const ratio = domCanvas.width / targetRect.width
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(crop.width * scale))
  out.height = Math.max(1, Math.round(crop.height * scale))
  const ctx = out.getContext('2d')!

  // The render holds the target and its children only; paint what it sits on first.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  const behind: string[] = []
  for (let el = target.parentElement; el; el = el.parentElement) {
    const bg = getComputedStyle(el).backgroundColor
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') behind.unshift(bg)
  }
  for (const bg of behind) {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, out.width, out.height)
  }
  ctx.drawImage(
    domCanvas,
    (crop.left - targetRect.left) * ratio,
    (crop.top - targetRect.top) * ratio,
    crop.width * ratio,
    crop.height * ratio,
    0,
    0,
    out.width,
    out.height,
  )

  return new Promise<Blob>((resolve, reject) => {
    out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encode failed'))), 'image/png')
  })
}

// =============================================================================
// captureElementWithBands — spec-sheet PNG with baked-in band overlay
// =============================================================================

export type CaptureWithBandsOpts = {
  format?: 'dataUrl' | 'blob'
  maxDepth?: number
  includeMargin?: boolean
  /** When false, captures the element without any band overlay — clean screenshot. */
  includeBands?: boolean
}

export type CaptureWithBandsResult =
  | { format: 'dataUrl'; dataUrl: string; width: number; height: number }
  | { format: 'blob'; blob: Blob; width: number; height: number }

/**
 * Capture an element as a lossless PNG.
 *
 * When `includeBands` is true (default): bakes box-model bands (padding /
 * margin / gap / dimension tags) on top of the element content via Canvas 2D.
 *
 * When `includeBands` is false: clean screenshot — same DPR-scaled, lossless
 * UPNG pipeline but without any overlay geometry.
 */
export async function captureElementWithBands(
  el: HTMLElement,
  opts: CaptureWithBandsOpts = {},
): Promise<CaptureWithBandsResult> {
  const mod = await getDomCapture()
  if (!mod) throw new Error('modern-screenshot not installed')

  const PADDING = 16
  const DPR = Math.round(window.devicePixelRatio || 1)

  const fetchFn = proxyCrossOriginImage

  await settleFonts()

  // Read geometry AFTER fonts settle — font swap can reflow the element.
  const bands = opts.includeBands !== false
  const tree = bands ? buildBandTree(el, { maxDepth: opts.maxDepth ?? 4 }) : null
  const elRect = el.getBoundingClientRect()
  const captureRect = bands && tree
    ? (opts.includeMargin ? tree.bandSet.marginRect : tree.bandSet.rect)
    : { left: elRect.left, top: elRect.top, width: elRect.width, height: elRect.height }

  // Pin the live page's wrap decisions onto the DOM so the cloned render in
  // modern-screenshot's <foreignObject> can't re-flow text differently. We
  // only add `white-space: nowrap` to elements whose text already fits on a
  // single line — that's invisible to the user (single-line stays single-
  // line) but forces the clone to keep it single-line too, killing the
  // "1d ago" sub-pixel wrap class of bug.
  const revertPins = pinLiveWrapDecisions(el)

  let elemCanvas: HTMLCanvasElement | null = null
  try {
    const { width: elW, height: elH } = elRect
    elemCanvas = await captureWithVideoFrames(el, {
      timeout: 8000,
      scale: DPR,
      width: elW,
      height: elH,
      fetchFn,
      style: ROOT_IN_PLACE,
      onCreateForeignObjectSvg: freezeAnimations,
    }, mod.domToCanvas)
  } catch (err) {
    console.warn('[Agentation] captureElementWithBands: domToCanvas failed', err)
  } finally {
    revertPins()
  }

  const outW = Math.max(1, Math.round((captureRect.width + PADDING * 2) * DPR))
  const outH = Math.max(1, Math.round((captureRect.height + PADDING * 2) * DPR))
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const ctx = out.getContext('2d')!
  ctx.scale(DPR, DPR)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, captureRect.width + PADDING * 2, captureRect.height + PADDING * 2)

  if (elemCanvas) {
    const rootRect = tree ? tree.bandSet.rect : elRect
    const dstX = PADDING + (rootRect.left - captureRect.left)
    const dstY = PADDING + (rootRect.top - captureRect.top)
    ctx.drawImage(
      elemCanvas,
      0, 0, elemCanvas.width, elemCanvas.height,
      dstX, dstY, rootRect.width, rootRect.height,
    )
  }

  // Band overlay (only when includeBands is true)
  if (bands && tree) {
    const tx = (x: number) => x - captureRect.left + PADDING
    const ty = (y: number) => y - captureRect.top + PADDING

    const flat: BandTreeNode[] = []
    const flatDeep = (node: BandTreeNode) => {
      for (const c of node.children) flatDeep(c)
      flat.push(node)
    }
    flatDeep(tree)

    for (const { bandSet, depth } of flat) {
      drawBandSetOnCanvas(ctx, bandSet, depth, opts.includeMargin ?? false, tx, ty)
    }
  }

  const w = out.width
  const h = out.height

  const imageData = ctx.getImageData(0, 0, w, h)
  const pngBuffer = UPNG.encode([imageData.data.buffer], w, h, 0)
  const blob = new Blob([pngBuffer], { type: 'image/png' })

  if (opts.format === 'blob') {
    return { format: 'blob', blob, width: w, height: h }
  }
  return {
    format: 'dataUrl',
    dataUrl: URL.createObjectURL(blob),
    width: w,
    height: h,
  }
}

// ---------------------------------------------------------------------------
// Canvas 2D band rendering (depth-tiered, matches HandoffBandSetLayer)
// ---------------------------------------------------------------------------

const DEPTH_ALPHAS = [0.35, 0.22, 0.14, 0.09, 0] as const

function drawBandSetOnCanvas(
  ctx: CanvasRenderingContext2D,
  bs: BandSet,
  depth: number,
  showMarginAtRoot: boolean,
  tx: (x: number) => number,
  ty: (y: number) => number,
): void {
  const di = Math.min(depth, DEPTH_ALPHAS.length - 1)
  const alpha = DEPTH_ALPHAS[di]
  const isDashed = depth >= 3

  // Padding bands (inside element)
  if (alpha > 0 || isDashed) {
    drawSideBands(ctx, bs.rect, bs.paddingRect, bs.padding, 'padding', alpha, isDashed, tx, ty)
  }

  // Margin bands (outside element — root only, opt-in)
  if (showMarginAtRoot && depth === 0 && alpha > 0) {
    drawSideBands(ctx, bs.marginRect, bs.rect, bs.margin, 'margin', alpha, isDashed, tx, ty)
  }

  // Per-side labels — one per strip that has enough room (≥16×12 px)
  if (!isDashed && alpha > 0) {
    drawSideLabelIfRoom(ctx, bs.padding.top, bs.rect.left, bs.rect.top, bs.rect.width, bs.padding.top, depth, tx, ty)
    drawSideLabelIfRoom(ctx, bs.padding.bottom, bs.rect.left, bs.paddingRect.top + bs.paddingRect.height, bs.rect.width, bs.padding.bottom, depth, tx, ty)
    drawSideLabelIfRoom(ctx, bs.padding.left, bs.rect.left, bs.rect.top, bs.padding.left, bs.rect.height, depth, tx, ty)
    drawSideLabelIfRoom(ctx, bs.padding.right, bs.paddingRect.left + bs.paddingRect.width, bs.rect.top, bs.padding.right, bs.rect.height, depth, tx, ty)
    if (showMarginAtRoot && depth === 0) {
      drawSideLabelIfRoom(ctx, bs.margin.top, bs.marginRect.left, bs.marginRect.top, bs.marginRect.width, bs.margin.top, depth, tx, ty)
      drawSideLabelIfRoom(ctx, bs.margin.bottom, bs.marginRect.left, bs.rect.top + bs.rect.height, bs.marginRect.width, bs.margin.bottom, depth, tx, ty)
      drawSideLabelIfRoom(ctx, bs.margin.left, bs.marginRect.left, bs.rect.top, bs.margin.left, bs.rect.height, depth, tx, ty)
      drawSideLabelIfRoom(ctx, bs.margin.right, bs.rect.left + bs.rect.width, bs.rect.top, bs.margin.right, bs.rect.height, depth, tx, ty)
    }
  }

  // Gap indicators (flex/grid)
  if (!isDashed && alpha > 0 && bs.gapRects.length > 0) {
    ctx.fillStyle = `rgba(245, 200, 60, ${alpha})`
    for (const r of bs.gapRects) {
      ctx.fillRect(tx(r.left), ty(r.top), r.width, r.height)
    }
    const r0 = bs.gapRects[0]
    drawLabel(ctx, String(Math.round(bs.gapValue)), tx(r0.left + r0.width / 2), ty(r0.top + r0.height / 2), depth)
  }

  // Dimension tag (depth 0 below element, depth 1 inside top-left)
  if (depth <= 1) {
    const tagText = `${Math.round(bs.rect.width)} × ${Math.round(bs.rect.height)}`
    const tagX = tx(bs.rect.left + bs.rect.width / 2)
    const tagY = depth === 0
      ? ty(bs.rect.top + bs.rect.height) + 10
      : ty(bs.rect.top) + 10
    drawLabel(ctx, tagText, tagX, tagY, depth)
  }
}

function drawSideLabelIfRoom(
  ctx: CanvasRenderingContext2D,
  value: number,
  stripLeft: number,
  stripTop: number,
  stripW: number,
  stripH: number,
  depth: number,
  tx: (x: number) => number,
  ty: (y: number) => number,
): void {
  if (value <= 0 || stripW < 16 || stripH < 12) return
  drawLabel(ctx, String(Math.round(value)), tx(stripLeft + stripW / 2), ty(stripTop + stripH / 2), depth)
}

function drawSideBands(
  ctx: CanvasRenderingContext2D,
  outerRect: Rect,
  innerRect: Rect,
  sides: BandSides,
  type: 'padding' | 'margin',
  alpha: number,
  isDashed: boolean,
  tx: (x: number) => number,
  ty: (y: number) => number,
): void {
  const rgb = type === 'padding' ? '110,200,130' : '244,162,97'

  if (isDashed) {
    ctx.save()
    ctx.strokeStyle = `rgba(${rgb}, 0.7)`
    ctx.lineWidth = 1
    ctx.setLineDash([3, 3])
    ctx.strokeRect(tx(outerRect.left), ty(outerRect.top), outerRect.width, outerRect.height)
    ctx.setLineDash([])
    ctx.restore()
    return
  }

  ctx.fillStyle = `rgba(${rgb}, ${alpha})`

  if (sides.top > 0) {
    ctx.fillRect(tx(outerRect.left), ty(outerRect.top), outerRect.width, sides.top)
  }
  if (sides.bottom > 0) {
    ctx.fillRect(
      tx(outerRect.left),
      ty(innerRect.top + innerRect.height),
      outerRect.width,
      sides.bottom,
    )
  }
  // Left/right strips span the full outer-rect height (not the inner content height),
  // matching the same fix applied in HandoffBandSetLayer.vue buildSideRects.
  if (sides.left > 0) {
    ctx.fillRect(tx(outerRect.left), ty(outerRect.top), sides.left, outerRect.height)
  }
  if (sides.right > 0) {
    ctx.fillRect(
      tx(innerRect.left + innerRect.width),
      ty(outerRect.top),
      sides.right,
      outerRect.height,
    )
  }
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  depth: number,
): void {
  const fontSize = depth === 0 ? 11 : depth === 1 ? 10 : 9
  ctx.save()
  ctx.font = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const metrics = ctx.measureText(text)
  const pw = 4
  const tw = metrics.width + pw * 2
  const th = fontSize + 4

  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)'
  if ((ctx as CanvasRenderingContext2D & { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void }).roundRect) {
    ctx.beginPath()
    ;(ctx as unknown as { roundRect: (x: number, y: number, w: number, h: number, r: number) => void })
      .roundRect(x - tw / 2, y - th / 2, tw, th, 3)
    ctx.fill()
  } else {
    ctx.fillRect(x - tw / 2, y - th / 2, tw, th)
  }

  ctx.fillStyle = '#fff'
  ctx.fillText(text, x, y)
  ctx.restore()
}

// ---------------------------------------------------------------------------
// Shared: draw strokes onto a canvas
// ---------------------------------------------------------------------------

function drawStrokesOnCanvas(
  ctx: CanvasRenderingContext2D,
  strokes: Array<{
    points: Array<{ x: number; y: number }>;
    color: string;
    fixed: boolean;
  }>,
  originX: number,
  originY: number,
  scale: number,
) {
  const scrollY = window.scrollY;
  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;

    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(2, 2.5 * scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    for (let i = 0; i < stroke.points.length; i++) {
      const p = stroke.points[i];
      const vx = p.x;
      const vy = stroke.fixed ? p.y : p.y - scrollY;
      const cx = (vx - originX) * scale;
      const cy = (vy - originY) * scale;

      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    ctx.restore();
  }
}
