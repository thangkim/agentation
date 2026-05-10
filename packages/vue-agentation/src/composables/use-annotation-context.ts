// =============================================================================
// useAnnotationContext
// =============================================================================
//
// Two-lane context capture for annotations created in production feedback.
//
//   Lane 1 — automatic (always works, no HDS cooperation):
//     • element-bounded screenshot (WebP @ 0.8, 500 KB cap)
//     • URL, scrollY, viewport
//     • overlay fingerprint (fixed/absolute, z-index ≥ 100, body children)
//
//   Lane 2 — opt-in semantic registry:
//     • prototype owners call setStep / set / clear from their pages
//     • snapshot() returns the registered values at capture time

import { reactive, readonly } from 'vue'

import type { AppContext } from '../types'

// ---------------------------------------------------------------------------
// Lane 2 — semantic context registry
// ---------------------------------------------------------------------------

const _semantic = reactive<Record<string, string>>({})

function snapshot(): Record<string, string> {
  return { ..._semantic }
}

export function useAgentationContext() {
  return {
    /** Standard helper for funnel-position annotations. */
    setStep(step: string) {
      _semantic.step = step
    },
    /** Generic key/value setter. */
    set(key: string, value: string) {
      _semantic[key] = value
    },
    /** Remove a key. */
    clear(key?: string) {
      if (!key) {
        for (const k of Object.keys(_semantic)) delete _semantic[k]
        return
      }
      delete _semantic[key]
    },
    snapshot,
    state: readonly(_semantic) as Readonly<Record<string, string>>,
  }
}

// ---------------------------------------------------------------------------
// Lane 1 — DOM scan
// ---------------------------------------------------------------------------

const OVERLAY_Z_THRESHOLD = 100

function captureOverlays(): AppContext['overlays'] {
  if (typeof document === 'undefined') return []
  const out: AppContext['overlays'] = []
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue
    if (child.hasAttribute('data-agentation-root')) continue
    if (child.style.display === 'none' || child.hidden) continue

    const cs = window.getComputedStyle(child)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    if (cs.position !== 'fixed' && cs.position !== 'absolute') continue

    const z = Number.parseInt(cs.zIndex, 10)
    if (!Number.isFinite(z) || z < OVERLAY_Z_THRESHOLD) continue

    const rect = child.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue

    out.push({
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      zIndex: z,
    })
  }
  return out
}

function captureScroll(target?: HTMLElement | null): number {
  if (typeof window === 'undefined') return 0
  let scroll = window.scrollY
  let el: HTMLElement | null = target ?? null
  while (el && el !== document.body) {
    const cs = window.getComputedStyle(el)
    const overflowY = cs.overflowY
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollTop > 0) {
      scroll += el.scrollTop
      break
    }
    el = el.parentElement
  }
  return scroll
}

function captureUrl(): string {
  if (typeof window === 'undefined') return ''
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

function captureViewport(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 0, h: 0 }
  return { w: window.innerWidth, h: window.innerHeight }
}

export function captureAppContext(target?: HTMLElement | null): AppContext {
  return {
    url: captureUrl(),
    scrollY: captureScroll(target),
    viewport: captureViewport(),
    overlays: captureOverlays(),
  }
}

// ---------------------------------------------------------------------------
// Lane 1 — element screenshot via modern-screenshot
// ---------------------------------------------------------------------------

const SCREENSHOT_BYTE_CAP = 500_000

type DomToCanvas = (
  node: Node,
  options?: Record<string, unknown>,
) => Promise<HTMLCanvasElement>

let _screenshotMod: { domToCanvas: DomToCanvas } | null | undefined

async function loadScreenshotMod() {
  if (_screenshotMod !== undefined) return _screenshotMod
  try {
    _screenshotMod = (await import('modern-screenshot')) as { domToCanvas: DomToCanvas }
  } catch {
    _screenshotMod = null
  }
  return _screenshotMod
}

function dataUrlByteSize(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return dataUrl.length
  return Math.floor((dataUrl.length - comma - 1) * 0.75)
}

function pickElementForRegion(
  rects: Array<{ x: number; y: number; width: number; height: number }>,
): HTMLElement | null {
  if (typeof document === 'undefined' || !rects.length) return null
  if (rects.length === 1) {
    const r = rects[0]
    const cx = r.x + r.width / 2
    const cy = r.y + r.height / 2
    const stack = document.elementsFromPoint(cx, cy)
    for (const el of stack) {
      if (!(el instanceof HTMLElement)) continue
      if (el.hasAttribute('data-agentation-root')) continue
      if (el.closest?.('[data-agentation-root]')) continue
      return el
    }
  }
  // Multi-rect — use union and pick lowest common ancestor (body fallback).
  return document.body
}

function unionRect(
  rects: Array<{ x: number; y: number; width: number; height: number }>,
): { x: number; y: number; width: number; height: number } {
  const left = Math.min(...rects.map((r) => r.x))
  const top = Math.min(...rects.map((r) => r.y))
  const right = Math.max(...rects.map((r) => r.x + r.width))
  const bottom = Math.max(...rects.map((r) => r.y + r.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export type CaptureScreenshotInput = {
  /** One or more viewport-relative rects (drag-select supports multiple). */
  rects: Array<{ x: number; y: number; width: number; height: number }>
  /** Quality for the first attempt (0..1); auto-downgrades on size cap miss. */
  quality?: number
  /** Output bytes hard cap. Default 500 KB. */
  byteCap?: number
}

export type CaptureScreenshotResult = {
  dataUrl: string
  mime: 'image/webp' | 'image/jpeg'
  bytes: number
} | null

/**
 * Capture an element-bounded screenshot for annotation context. Hides the
 * agentation UI during capture, prefers WebP, retries with lower quality if
 * the byte cap is exceeded, and returns null on any failure.
 */
export async function captureAnnotationScreenshot(
  input: CaptureScreenshotInput,
): Promise<CaptureScreenshotResult> {
  const mod = await loadScreenshotMod()
  if (!mod || typeof document === 'undefined') return null

  const cap = input.byteCap ?? SCREENSHOT_BYTE_CAP
  const rects = input.rects.filter((r) => r.width > 0 && r.height > 0)
  if (!rects.length) return null

  const region = unionRect(rects)
  const target = pickElementForRegion(rects) ?? document.body

  // Hide agentation UI so the capture doesn't include the toolbar / popup.
  const root = document.querySelector('[data-agentation-root]') as HTMLElement | null
  const prevVisibility = root?.style.visibility
  if (root) root.style.visibility = 'hidden'

  // Wait one rAF so pending CSS settles.
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => resolve()),
  )

  try {
    const targetRect = target.getBoundingClientRect()
    const canvas = await mod.domToCanvas(target, {
      backgroundColor: '#ffffff',
      timeout: 5000,
    })

    const ratioX = canvas.width / (target.scrollWidth || targetRect.width)
    const ratioY = canvas.height / (target.scrollHeight || targetRect.height)
    const scrollLeft = target === document.body ? window.scrollX : target.scrollLeft
    const scrollTop = target === document.body ? window.scrollY : target.scrollTop

    const cropX = Math.max(0, (region.x - targetRect.left + scrollLeft) * ratioX)
    const cropY = Math.max(0, (region.y - targetRect.top + scrollTop) * ratioY)
    const cropW = Math.min(canvas.width - cropX, region.width * ratioX)
    const cropH = Math.min(canvas.height - cropY, region.height * ratioY)
    if (cropW < 4 || cropH < 4) return null

    // Cap the long edge to keep payload small.
    const MAX_DIM = 800
    const scale = Math.min(1, MAX_DIM / Math.max(cropW, cropH))
    const outW = Math.max(1, Math.round(cropW * scale))
    const outH = Math.max(1, Math.round(cropH * scale))

    const out = document.createElement('canvas')
    out.width = outW
    out.height = outH
    const ctx = out.getContext('2d')
    if (!ctx) return null

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH)

    let quality = input.quality ?? 0.8
    let dataUrl = out.toDataURL('image/webp', quality)
    let mime: 'image/webp' | 'image/jpeg' = 'image/webp'
    if (!dataUrl.startsWith('data:image/webp')) {
      // Browser without WebP — fall back to JPEG.
      dataUrl = out.toDataURL('image/jpeg', quality)
      mime = 'image/jpeg'
    }

    let bytes = dataUrlByteSize(dataUrl)
    let attempts = 0
    while (bytes > cap && attempts < 4 && quality > 0.3) {
      quality -= 0.15
      dataUrl =
        mime === 'image/webp'
          ? out.toDataURL('image/webp', quality)
          : out.toDataURL('image/jpeg', quality)
      bytes = dataUrlByteSize(dataUrl)
      attempts += 1
    }

    if (bytes > cap) return null
    return { dataUrl, mime, bytes }
  } catch (err) {
    console.warn('[Agentation] Annotation screenshot failed:', err)
    return null
  } finally {
    if (root) root.style.visibility = prevVisibility ?? ''
  }
}

// ---------------------------------------------------------------------------
// Combined capture
// ---------------------------------------------------------------------------

export type AnnotationContextSnapshot = {
  appContext: AppContext
  semanticContext: Record<string, string>
  screenshot: { dataUrl: string; mime: string; bytes: number } | null
}

export type CaptureAnnotationContextInput = {
  rects: Array<{ x: number; y: number; width: number; height: number }>
  target?: HTMLElement | null
  /** Set false to skip screenshot entirely (for tests / fallback paths). */
  withScreenshot?: boolean
}

export async function captureAnnotationContext(
  input: CaptureAnnotationContextInput,
): Promise<AnnotationContextSnapshot> {
  const appContext = captureAppContext(input.target ?? null)
  const semanticContext = snapshot()
  const screenshot =
    input.withScreenshot !== false && input.rects.length
      ? await captureAnnotationScreenshot({ rects: input.rects })
      : null
  return { appContext, semanticContext, screenshot }
}
