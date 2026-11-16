// =============================================================================
// Draw mode — freeze: capture the visible viewport
// =============================================================================
//
// Captures exactly what is on screen (the viewport at the current scroll
// position, at devicePixelRatio) with modern-screenshot, leaving out every
// [data-agentation-root] element (toolbar, markers, stage). Must be called
// BEFORE docking, so the page has not reflowed.
//
// The whole <html> is rendered into a viewport-sized foreignObject. Window
// scroll is applied as a negative margin on the cloned <html> rather than a
// transform, so position: fixed elements stay where they are on screen (a
// transform would make <html>/<body> their containing block). Inner scroll
// containers keep their offsets through modern-screenshot's
// restoreScrollPosition feature.
//
// Cost grows with the number of elements cloned (style copy plus the SVG
// layout), and it all runs on the main thread: a 16k-element page blocks the
// page for seconds. Big pages are therefore captured with their off-screen
// parts emptied (see cullOffscreen); localStorage 'agentation-draw-cull' = 'off'
// turns that off.
//
// Iframes the page cannot read (sandboxed, cross-origin) are painted afterwards
// from the extension's frame agent; see utils/capture-remote-frames.ts.
//
// modern-screenshot is an optional dependency. If it is missing or throws,
// Draw mode still opens on a plain light-grey canvas.
//

import { captureWithVideoFrames } from '../../utils/capture-video-frames'
import { paintRemoteFrames } from '../../utils/capture-remote-frames'

export type ViewportShot = {
  /** PNG data URL, natural size width × dpr by height × dpr. */
  src: string
  /** CSS px: innerWidth / innerHeight at capture time. */
  width: number
  height: number
  dpr: number
}

type DomToCanvas = (node: Node, options?: Record<string, unknown>) => Promise<HTMLCanvasElement>

let screenshotMod: { domToCanvas: DomToCanvas } | null | undefined

async function loadScreenshotMod(): Promise<{ domToCanvas: DomToCanvas } | null> {
  if (screenshotMod !== undefined) return screenshotMod
  try {
    screenshotMod = (await import('modern-screenshot')) as { domToCanvas: DomToCanvas }
  } catch {
    screenshotMod = null
  }
  return screenshotMod
}

const FALLBACK_FILL = '#e5e5e5'

function blankCanvas(width: number, height: number, dpr: number, fill: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  return canvas
}

function isTransparent(color: string): boolean {
  return !color || color === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(color)
}

/** What the browser paints behind the page: <html>'s background, else <body>'s, else white. */
function pageBackground(): string {
  const html = getComputedStyle(document.documentElement).backgroundColor
  if (!isTransparent(html)) return html
  const body = document.body ? getComputedStyle(document.body).backgroundColor : ''
  return isTransparent(body) ? '#ffffff' : body
}

function sameOrigin(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin
  } catch {
    return true
  }
}

/** Cross-origin images go through the host app's /api/img-proxy, like the other screenshot paths. */
async function fetchExternal(url: string): Promise<string | false> {
  if (!url || sameOrigin(url) || url.startsWith('data:') || url.startsWith('blob:')) return false
  try {
    const res = await fetch(`/api/img-proxy?url=${encodeURIComponent(url)}`)
    return res.ok ? await res.text() : false
  } catch {
    return false
  }
}

/** Pages with fewer elements than this are captured whole. */
const CULL_MIN_ELEMENTS = 2500
/** An element this far outside the viewport (px) still counts as on screen: shadows, outlines, offset pseudo-elements. */
const CULL_MARGIN = 200
/**
 * Boxes that keep their size once their children are dropped (the clone inlines
 * the used width and height). Table boxes are left out: their sub-pixel row
 * heights add up to a visible shift once the cells are gone.
 */
const CULLABLE_DISPLAY = new Set(['block', 'flex', 'grid', 'flow-root', 'list-item', 'inline-block', 'inline-flex', 'inline-grid'])

/**
 * Elements whose whole subtree lies outside the viewport. The capture keeps each
 * as an empty box (its size is inlined with the rest of its style) and skips
 * everything inside, so the layout around it does not move. Null for small pages.
 */
export function cullOffscreen(root: Element, vw: number, vh: number): Set<Element> | null {
  try {
    if (localStorage.getItem('agentation-draw-cull') === 'off') return null
  } catch {
    // storage disabled: cull as usual
  }
  const all = root.querySelectorAll('*')
  if (all.length < CULL_MIN_ELEMENTS) return null

  // Reverse document order visits every descendant before its ancestor, so an
  // element on screen marks its whole ancestor chain.
  const onScreen = new Set<Element>()
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i]
    if (!onScreen.has(el)) {
      const r = el.getBoundingClientRect()
      const outside = r.bottom < -CULL_MARGIN || r.top > vh + CULL_MARGIN || r.right < -CULL_MARGIN || r.left > vw + CULL_MARGIN
      if (!outside || el.shadowRoot) onScreen.add(el)
    }
    if (onScreen.has(el) && el.parentElement) onScreen.add(el.parentElement)
  }

  const hollow = new Set<Element>()
  const stack: Element[] = [root]
  while (stack.length) {
    const parent = stack.pop()!
    for (const child of Array.from(parent.children)) {
      if (onScreen.has(child)) stack.push(child)
      else if (child.firstChild && CULLABLE_DISPLAY.has(getComputedStyle(child).display)) hollow.add(child)
      else stack.push(child)
    }
  }
  return hollow.size ? hollow : null
}

async function renderViewport(mod: { domToCanvas: DomToCanvas }, width: number, height: number, dpr: number): Promise<HTMLCanvasElement> {
  const root = document.documentElement
  const scrollX = window.scrollX
  const scrollY = window.scrollY
  // Layout width without a classic scrollbar, so the clone wraps text exactly like the page.
  const layoutWidth = root.clientWidth || width

  if (document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise<void>(resolve => setTimeout(resolve, 1500))])
  }

  const hollow = cullOffscreen(root, width, height)

  return captureWithVideoFrames(root, {
    width,
    height,
    scale: dpr,
    timeout: 8000,
    fetchFn: fetchExternal,
    features: { restoreScrollPosition: true },
    filter: (node: Node) =>
      !(node instanceof Element && node.hasAttribute('data-agentation-root')) &&
      !(hollow && node.parentNode && hollow.has(node.parentNode as Element)),
    onCloneNode: (clone: Node) => {
      if (!(clone instanceof HTMLElement)) return
      // restoreScrollPosition translated <body> by the window scroll; undo that and shift with margins instead.
      if (scrollX || scrollY) {
        const body = Array.from(clone.children).find(c => c.tagName === 'BODY') as HTMLElement | undefined
        body?.style.removeProperty('transform')
      }
      clone.style.setProperty('width', `${layoutWidth}px`, 'important')
      clone.style.setProperty('margin', `${-scrollY}px 0 0 ${-scrollX}px`, 'important')
      clone.style.setProperty('overflow', 'visible', 'important')
    },
    onCreateForeignObjectSvg: (svg: SVGSVGElement) => {
      // The SVG render restarts CSS animations at frame 0 (a finished fade-in would come out
      // invisible); the live animated values are already inlined, so stop animations outright.
      const style = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'style')
      style.textContent = '* { animation: none !important; transition: none !important; }'
      svg.insertBefore(style, svg.firstChild)
    },
  }, mod.domToCanvas)
}

export async function captureViewport(): Promise<ViewportShot> {
  const width = window.innerWidth
  const height = window.innerHeight
  const dpr = window.devicePixelRatio || 1

  const mod = await loadScreenshotMod()
  if (mod) {
    try {
      const shot = await renderViewport(mod, width, height, dpr)
      // Composite on the page background at exactly width × dpr by height × dpr.
      const out = blankCanvas(width, height, dpr, pageBackground())
      out.getContext('2d')?.drawImage(shot, 0, 0, out.width, out.height)
      // Sandboxed and cross-origin iframes render empty above; the extension's frame agent can fill them in.
      await paintRemoteFrames(out, width, height, dpr).catch(() => 0)
      return { src: out.toDataURL('image/png'), width, height, dpr }
    } catch (err) {
      console.warn('[Agentation] Draw mode capture failed, using a blank canvas:', err)
    }
  }
  return { src: blankCanvas(width, height, dpr, FALLBACK_FILL).toDataURL('image/png'), width, height, dpr }
}
