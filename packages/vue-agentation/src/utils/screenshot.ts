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
    if (cs.whiteSpace !== 'nowrap' && cs.whiteSpace !== 'pre') {
      // Count actual visual lines via Range — line-height math is fragile.
      const range = document.createRange()
      range.selectNodeContents(el)
      const rects = range.getClientRects()
      range.detach?.()

      if (rects.length === 1) {
        const prev = el.style.whiteSpace
        el.style.whiteSpace = 'nowrap'
        reverts.push(() => {
          el.style.whiteSpace = prev
        })
      }
    }
    node = walker.nextNode() as HTMLElement | null
  }

  return () => {
    for (const r of reverts) r()
  }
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

  const sameOrigin = (url: string) => {
    try { return new URL(url, window.location.href).origin === window.location.origin } catch { return true }
  }
  const fetchFn = async (url: string): Promise<string | false> => {
    if (!url || sameOrigin(url) || url.startsWith('data:') || url.startsWith('blob:')) return false
    try {
      const res = await fetch(`/api/img-proxy?url=${encodeURIComponent(url)}`)
      return res.ok ? await res.text() : false
    } catch { return false }
  }

  // Wait for fonts so the SVG <foreignObject> embedder doesn't fall back to
  // system metrics — that mismatch is what makes short strings like "1d ago"
  // wrap inside the screenshot when they don't on the live page.
  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ])
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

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
    elemCanvas = await captureWithVideoFrames(el, { timeout: 8000, scale: DPR, width: elW, height: elH, fetchFn }, mod.domToCanvas)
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
