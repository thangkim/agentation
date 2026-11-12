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
import { elementsFromPointDeep, isHtmlElement, isRemoteElement, toFramePoint } from '../utils/frame-pierce'
import { captureWithVideoFrames } from '../utils/capture-video-frames'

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
    if (!(isHtmlElement(child))) continue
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

// Hard cap on the screenshot's data-URL payload size. 1.5 MB lets us keep
// 1600px-wide retina captures sharp on most components; the encoder still
// auto-downgrades quality if a particular shot exceeds the cap.
const SCREENSHOT_BYTE_CAP = 1_500_000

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
    const stack = elementsFromPointDeep(cx, cy)
    for (const el of stack) {
      if (!(isHtmlElement(el))) continue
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
  /**
   * The element the reviewer actually selected. When provided, the screenshot
   * is bounded by *this* element — not whichever child happens to sit at the
   * rect's center. Falls back to `elementsFromPoint` only when omitted.
   */
  target?: HTMLElement | null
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

  // Prefer the element the reviewer actually selected. `elementsFromPoint`
  // hits the smallest child at the centre of the rect, which is wrong for
  // wrapper-sized components (cards, sections, etc.) — the reviewer expects
  // the whole component, not its centre icon.
  const explicit =
    isHtmlElement(input.target) &&
    !input.target.hasAttribute('data-agentation-root') &&
    !input.target.closest?.('[data-agentation-root]')
      ? input.target
      : null

  // An element in a sandboxed frame is a mirror the page cannot draw; there is nothing to capture.
  if (explicit && isRemoteElement(explicit)) return null

  const target = explicit ?? pickElementForRegion(rects) ?? document.body
  // Use the target's own bounding box when we have an explicit element so
  // the crop aligns with what the reviewer saw highlighted, regardless of
  // where exactly inside it they clicked.
  // The crop is computed in the target's own viewport, which differs from the
  // top window's when the target lives inside an iframe.
  const region = explicit
    ? (() => {
        const r = explicit.getBoundingClientRect()
        return { x: r.left, y: r.top, width: r.width, height: r.height }
      })()
    : (() => {
        const u = unionRect(rects)
        const topLeft = toFramePoint(target, u.x, u.y)
        const bottomRight = toFramePoint(target, u.x + u.width, u.y + u.height)
        return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y }
      })()

  // Hide the entire agentation root during capture — selective hiding
  // accidentally leaves toolbar / chrome in the screenshot. We surface a
  // top-level loading indicator (mounted outside the hidden root) so the
  // 1–3s wait while external images round-trip /api/img-proxy doesn't
  // feel like the UI vanished.
  const root = document.querySelector('[data-agentation-root]') as HTMLElement | null
  const prevVisibility = root?.style.visibility
  if (root) root.style.visibility = 'hidden'
  const loader = mountCaptureLoader()

  // Wait for fonts so the SVG <foreignObject> embedder doesn't fall back to
  // generic metrics — that's what causes the "text wrap shrinks" mismatch.
  // Bail after 1.5s so a stuck remote font sheet never freezes the capture.
  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ])
  }

  // Wait one rAF so any pending layout settles.
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => resolve()),
  )

  try {
    const targetRect = target.getBoundingClientRect()
    // Capture at devicePixelRatio (≥2) so the lightbox can render the
    // screenshot at native resolution without bilinear softening. Falls
    // back to 2 on non-retina displays so reviewers still get crisp text.
    const captureScale = Math.max(2, window.devicePixelRatio || 1)

    // External images (Holistics CDN, Unsplash, GitHub avatars, etc.)
    // typically refuse `Access-Control-Allow-Origin: *`, which makes the
    // canvas embedder skip them. Route every cross-origin image through
    // our same-origin /api/img-proxy so the screenshot includes them.
    const sameOrigin = (url: string) => {
      try {
        return new URL(url, window.location.href).origin === window.location.origin
      } catch {
        return true
      }
    }
    const fetchExternal = async (url: string): Promise<string | false> => {
      if (!url || sameOrigin(url) || url.startsWith('data:') || url.startsWith('blob:')) {
        return false
      }
      try {
        const res = await fetch(`/api/img-proxy?url=${encodeURIComponent(url)}`)
        if (!res.ok) return false
        return await res.text()
      } catch {
        return false
      }
    }

    // Pin width / height to the live element's box so the SVG embedder
    // doesn't reflow text to a narrower (default) container. Without this,
    // the screenshot looks "shrunken" with extra wraps on long lines.
    const lockedWidth = Math.ceil(target === document.body ? targetRect.width : target.scrollWidth || targetRect.width)
    const lockedHeight = Math.ceil(target === document.body ? targetRect.height : target.scrollHeight || targetRect.height)

    const canvas = await captureWithVideoFrames(target, {
      backgroundColor: '#ffffff',
      scale: captureScale,
      timeout: 5000,
      fetchFn: fetchExternal,
      width: lockedWidth,
      height: lockedHeight,
    }, mod.domToCanvas)

    const ratioX = canvas.width / (target.scrollWidth || targetRect.width)
    const ratioY = canvas.height / (target.scrollHeight || targetRect.height)
    const scrollLeft = target === document.body ? window.scrollX : target.scrollLeft
    const scrollTop = target === document.body ? window.scrollY : target.scrollTop

    const cropX = Math.max(0, (region.x - targetRect.left + scrollLeft) * ratioX)
    const cropY = Math.max(0, (region.y - targetRect.top + scrollTop) * ratioY)
    const cropW = Math.min(canvas.width - cropX, region.width * ratioX)
    const cropH = Math.min(canvas.height - cropY, region.height * ratioY)
    if (cropW < 4 || cropH < 4) return null

    // Cap the long edge so big components don't blow the byte cap. 1600px
    // long edge at retina rendering is still sharp on a 1500px viewport
    // lightbox; quality auto-downgrade trims further if needed.
    const MAX_DIM = 1600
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
    loader.dismiss()
  }
}

// ---------------------------------------------------------------------------
// Visible capture loader
// ---------------------------------------------------------------------------
//
// Mounted outside `[data-agentation-root]` so it stays visible while the
// agentation root is hidden during capture. Communicates the 1–3s wait
// (especially while external images round-trip /api/img-proxy) so the
// vanishing toolbar reads as "working" instead of "broken".

function mountCaptureLoader(): { dismiss: () => void } {
  if (typeof document === 'undefined') return { dismiss: () => {} }

  const el = document.createElement('div')
  el.setAttribute('data-agentation-capture-loader', '')
  el.style.cssText = [
    'position:fixed',
    'top:24px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:100050',
    'padding:10px 16px',
    'background:rgba(20,20,20,0.92)',
    'color:#fff',
    'border-radius:999px',
    'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
    'font-size:13px',
    'font-weight:500',
    'box-shadow:0 8px 24px rgba(0,0,0,0.35)',
    'display:flex',
    'align-items:center',
    'gap:10px',
    'pointer-events:none',
  ].join(';')

  const spinner = document.createElement('span')
  spinner.style.cssText = [
    'display:inline-block',
    'width:14px',
    'height:14px',
    'border:2px solid rgba(255,255,255,0.3)',
    'border-top-color:#fff',
    'border-radius:50%',
    'animation:agentation-cap-spin 0.8s linear infinite',
  ].join(';')

  const label = document.createElement('span')
  label.textContent = 'Capturing snapshot…'

  el.appendChild(spinner)
  el.appendChild(label)

  if (!document.getElementById('agentation-cap-loader-style')) {
    const style = document.createElement('style')
    style.id = 'agentation-cap-loader-style'
    style.textContent = '@keyframes agentation-cap-spin{to{transform:rotate(360deg)}}'
    document.head.appendChild(style)
  }
  document.body.appendChild(el)

  return {
    dismiss() {
      el.remove()
    },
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
    input.withScreenshot !== false && (input.rects.length || input.target)
      ? await captureAnnotationScreenshot({
          rects: input.rects,
          target: input.target ?? null,
        })
      : null
  return { appContext, semanticContext, screenshot }
}
