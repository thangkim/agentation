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
    if (!(el instanceof HTMLElement)) continue;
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
    const domCanvas = await mod.domToCanvas(target, {
      backgroundColor: "#ffffff",
      timeout: 5000,
    });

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

// =============================================================================
// captureElementWithBands — spec-sheet PNG with baked-in band overlay
// =============================================================================

export type CaptureWithBandsOpts = {
  format?: 'dataUrl' | 'blob'
  maxDepth?: number
  includeMargin?: boolean
}

export type CaptureWithBandsResult =
  | { format: 'dataUrl'; dataUrl: string; width: number; height: number }
  | { format: 'blob'; blob: Blob; width: number; height: number }

/**
 * Capture an element with its box-model bands baked into the PNG.
 *
 * Hybrid approach:
 *   1. domToCanvas(el) for the element's visual content
 *   2. Canvas 2D API for band geometry (padding/margin/gap/dim-tag)
 *
 * This avoids the fixed-positioning scroll-coordinate mismatch that would
 * occur when trying to capture document.body with fixed-position band strips.
 */
export async function captureElementWithBands(
  el: HTMLElement,
  opts: CaptureWithBandsOpts = {},
): Promise<CaptureWithBandsResult> {
  const mod = await getDomCapture()
  if (!mod) throw new Error('modern-screenshot not installed')

  const tree = buildBandTree(el, { maxDepth: opts.maxDepth ?? 4 })
  const root = tree.bandSet
  const captureRect = opts.includeMargin ? root.marginRect : root.rect
  const PADDING = 16

  // Capture at device pixel ratio so the export is crisp on retina displays.
  // DPR is rounded to avoid sub-pixel rounding artifacts (e.g. 1.5 → 2).
  const DPR = Math.round(window.devicePixelRatio || 1)

  // Cross-origin images are proxied through /api/img-proxy so external images
  // render correctly in the export (same pattern as captureAnnotationScreenshot).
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

  let elemCanvas: HTMLCanvasElement | null = null
  try {
    // Pin width/height to the element's actual CSS dimensions so the cloned
    // layout doesn't reflow when scale > 1 changes the effective container size.
    const { width: elW, height: elH } = el.getBoundingClientRect()
    elemCanvas = await mod.domToCanvas(el, { timeout: 8000, scale: DPR, width: elW, height: elH, fetchFn })
  } catch (err) {
    console.warn('[Agentation] captureElementWithBands: domToCanvas failed', err)
  }

  // Physical-pixel canvas dimensions. ctx.scale(DPR, DPR) lets all subsequent
  // drawing use CSS-pixel coordinates — band geometry from getBoundingClientRect
  // stays correct without any coordinate adjustments.
  const outW = Math.max(1, Math.round((captureRect.width + PADDING * 2) * DPR))
  const outH = Math.max(1, Math.round((captureRect.height + PADDING * 2) * DPR))
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const ctx = out.getContext('2d')!
  ctx.scale(DPR, DPR)

  // White background (coordinates in CSS px — ctx.scale handles DPR)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, captureRect.width + PADDING * 2, captureRect.height + PADDING * 2)

  // Draw element content at its rect position within the output canvas
  if (elemCanvas) {
    const dstX = PADDING + (root.rect.left - captureRect.left)
    const dstY = PADDING + (root.rect.top - captureRect.top)
    ctx.drawImage(
      elemCanvas,
      0, 0, elemCanvas.width, elemCanvas.height,
      dstX, dstY, root.rect.width, root.rect.height,
    )
  }

  // Coordinate helpers: viewport → CSS-pixel canvas space (ctx.scale handles DPR)
  const tx = (x: number) => x - captureRect.left + PADDING
  const ty = (y: number) => y - captureRect.top + PADDING

  // Draw bands deepest-first so root paints on top
  const flat: BandTreeNode[] = []
  const flatDeep = (node: BandTreeNode) => {
    for (const c of node.children) flatDeep(c)
    flat.push(node)
  }
  flatDeep(tree)

  for (const { bandSet, depth } of flat) {
    drawBandSetOnCanvas(ctx, bandSet, depth, opts.includeMargin ?? false, tx, ty)
  }

  const w = out.width
  const h = out.height

  // upng-js produces much smaller lossless PNGs than the browser's canvas.toBlob
  // encoder (which uses under-optimised deflate). UPNG.encode with cnum=0 keeps
  // full RGBA colour depth — no palette reduction, no quality loss.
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
