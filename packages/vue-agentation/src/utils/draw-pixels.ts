// =============================================================================
// Draw mode — pixel helpers for the marquee and clipboard
// =============================================================================
//
// Pixel work runs on an offscreen canvas built from the source image layer.
// The geometry and colour counting are pure (no DOM) so they can be tested in
// node; the canvas helpers at the bottom wrap them.
//
// Scene px map to an image layer's natural pixels by
//   natural = (scene − layer.x) × (naturalWidth / layer.width)
// which for the screenshot is × dpr.
//

import type { Box, Point } from '../composables/draw/types'

/** Integer rectangle in an image's natural pixels. */
export type PixelRect = { x: number; y: number; width: number; height: number }

export type Rgba = [number, number, number, number]

/** Fill used when an area has no ring around it (it covers the whole image). */
export const FALLBACK_FILL: Rgba = [255, 255, 255, 255]

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** The axis-aligned box spanned by two points. */
export function boxFromPoints(a: Point, b: Point): Box {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

/** Intersect `box` with `bounds`. Width and height are never negative. */
export function clampBox(box: Box, bounds: Box): Box {
  const x0 = clamp(box.x, bounds.x, bounds.x + bounds.width)
  const y0 = clamp(box.y, bounds.y, bounds.y + bounds.height)
  const x1 = clamp(box.x + box.width, bounds.x, bounds.x + bounds.width)
  const y1 = clamp(box.y + box.height, bounds.y, bounds.y + bounds.height)
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) }
}

/**
 * Snap a scene box (inside `layer`) to whole image pixels, `scale` image px
 * per scene px, so the marquee shows exactly what will be copied.
 */
export function snapBoxToPixels(box: Box, layer: Box, scale: number): Box {
  if (!(scale > 0)) return box
  const x0 = Math.round((box.x - layer.x) * scale) / scale
  const y0 = Math.round((box.y - layer.y) * scale) / scale
  const x1 = Math.round((box.x + box.width - layer.x) * scale) / scale
  const y1 = Math.round((box.y + box.height - layer.y) * scale) / scale
  return { x: layer.x + x0, y: layer.y + y0, width: x1 - x0, height: y1 - y0 }
}

/** A scene box → the natural-pixel rectangle it covers on `layer`, clamped to the image. */
export function sceneBoxToPixelRect(box: Box, layer: Box, naturalWidth: number, naturalHeight: number): PixelRect {
  const sx = naturalWidth / layer.width
  const sy = naturalHeight / layer.height
  const x0 = clamp(Math.round((box.x - layer.x) * sx), 0, naturalWidth)
  const y0 = clamp(Math.round((box.y - layer.y) * sy), 0, naturalHeight)
  const x1 = clamp(Math.round((box.x + box.width - layer.x) * sx), 0, naturalWidth)
  const y1 = clamp(Math.round((box.y + box.height - layer.y) * sy), 0, naturalHeight)
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) }
}

/** The inverse of sceneBoxToPixelRect: where a pixel rectangle sits in scene px. */
export function pixelRectToSceneBox(rect: PixelRect, layer: Box, naturalWidth: number, naturalHeight: number): Box {
  const sx = naturalWidth / layer.width
  const sy = naturalHeight / layer.height
  return { x: layer.x + rect.x / sx, y: layer.y + rect.y / sy, width: rect.width / sx, height: rect.height / sy }
}

/** `rect` grown by `ring` px on every side, clamped to a width × height image. */
export function expandRect(rect: PixelRect, ring: number, width: number, height: number): PixelRect {
  const x0 = clamp(rect.x - ring, 0, width)
  const y0 = clamp(rect.y - ring, 0, height)
  const x1 = clamp(rect.x + rect.width + ring, 0, width)
  const y1 = clamp(rect.y + rect.height + ring, 0, height)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/**
 * Most common colour in a `ring`-px band just outside `rect`, over RGBA data
 * of a width × height image. The band is clamped to the image. Ties go to the
 * colour seen first (top-left first). Returns null when the band is empty.
 */
export function ringColor(data: Uint8ClampedArray, width: number, height: number, rect: PixelRect, ring = 2): Rgba | null {
  const outer = expandRect(rect, ring, width, height)
  const counts = new Map<number, number>()
  let best = -1
  let bestCount = 0
  for (let y = outer.y; y < outer.y + outer.height; y++) {
    const insideRow = y >= rect.y && y < rect.y + rect.height
    for (let x = outer.x; x < outer.x + outer.width; x++) {
      if (insideRow && x >= rect.x && x < rect.x + rect.width) continue
      const i = (y * width + x) * 4
      const key = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0
      const n = (counts.get(key) ?? 0) + 1
      counts.set(key, n)
      if (n > bestCount) {
        best = key
        bestCount = n
      }
    }
  }
  if (best < 0) return null
  return [(best >>> 24) & 255, (best >>> 16) & 255, (best >>> 8) & 255, best & 255]
}

export function rgbaToCss([r, g, b, a]: Rgba): string {
  return `rgba(${r}, ${g}, ${b}, ${a / 255})`
}

// -----------------------------------------------------------------------------
// Canvas helpers (browser only)
// -----------------------------------------------------------------------------

/** Load and decode an image (data URLs, so the canvas stays untainted). */
export async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D is unavailable')
  return { canvas, ctx }
}

/** PNG data URL of `rect` of the image. */
export function cropToDataUrl(img: HTMLImageElement, rect: PixelRect): string {
  const { canvas, ctx } = canvasOf(rect.width, rect.height)
  ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height)
  return canvas.toDataURL('image/png')
}

/**
 * PNG data URL of the whole image with `rect` replaced by the most common
 * colour in a 2px ring just outside it.
 */
export function fillAreaDataUrl(img: HTMLImageElement, rect: PixelRect): string {
  const w = img.naturalWidth
  const h = img.naturalHeight
  const { canvas, ctx } = canvasOf(w, h)
  ctx.drawImage(img, 0, 0)
  // Read only the area plus its ring, not the whole (possibly huge) image.
  const outer = expandRect(rect, 2, w, h)
  const data = ctx.getImageData(outer.x, outer.y, outer.width, outer.height).data
  const inner = { x: rect.x - outer.x, y: rect.y - outer.y, width: rect.width, height: rect.height }
  const color = ringColor(data, outer.width, outer.height, inner, 2) ?? FALLBACK_FILL
  // Replace rather than paint over, so a translucent ring colour stays translucent.
  ctx.clearRect(rect.x, rect.y, rect.width, rect.height)
  ctx.fillStyle = rgbaToCss(color)
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
  return canvas.toDataURL('image/png')
}
