// =============================================================================
// Draw mode — export: PNG of the drawing and a list of its marks
// =============================================================================
//
// The PNG is the stage's own SVG scene (the same markup DrawLayerView renders)
// re-wrapped at scene size and rasterised at the screenshot's device pixel
// ratio, so it matches what the user sees without the zoom and pan.
//
// The list names the page elements under each mark, with the same wording
// freehand strokes always used (utils/draw-describe.ts). Scene px are viewport
// px at capture time, so the lookup undocks the page and hides the toolbar for
// one synchronous pass: no paint happens in between.
//

import { nextTick } from 'vue'
import type { DrawLayer, Point } from './types'
import type { DrawSession } from './use-draw-session'
import { layerDisplayName } from './use-draw-scene'
import { sampleCurve } from './geometry'
import {
  classifyStroke,
  describeGesture,
  describeStroke,
  namesAtPoints,
  samplePoints,
  strokeBounds,
  type DescribePoint,
} from '../../utils/draw-describe'
import { identifyElement, closestCrossingShadow } from '../../utils/element-identification'
import { detectMarkdownSource } from '../../utils/markdown-source'

export type DrawingExport = {
  /** PNG data URL at screenshot size × dpr. */
  png: string
  blob: Blob
  /** Markdown: page, viewport and one line per visible mark. */
  markdown: string
  /** One line per visible mark, without the header. */
  marks: string[]
  width: number
  height: number
}

// ─── Geometry ────────────────────────────────────────────────────────────────

/** Local point of a layer → scene px, applying its rotation about the box centre. */
function toScene(layer: DrawLayer, p: Point): Point {
  const x = layer.x + p.x
  const y = layer.y + p.y
  if (!layer.rotation) return { x, y }
  const cx = layer.x + layer.width / 2
  const cy = layer.y + layer.height / 2
  const r = (layer.rotation * Math.PI) / 180
  const dx = x - cx
  const dy = y - cy
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) }
}

/** Corners and an inner grid of the layer box, in scene px. */
function boxPoints(layer: DrawLayer): Point[] {
  const out: Point[] = []
  for (const fy of [0.2, 0.5, 0.8]) {
    for (const fx of [0.2, 0.5, 0.8]) out.push(toScene(layer, { x: layer.width * fx, y: layer.height * fy }))
  }
  // Centre first: it names the element the box is about.
  return [out[4], ...out.filter((_, i) => i !== 4)]
}

function round(n: number): number {
  return Math.round(n)
}

// ─── Element lookup ──────────────────────────────────────────────────────────

function deepElementFromPoint(x: number, y: number): HTMLElement | null {
  let element = document.elementFromPoint(x, y) as HTMLElement | null
  while (element?.shadowRoot) {
    const deeper = element.shadowRoot.elementFromPoint(x, y) as HTMLElement | null
    if (!deeper || deeper === element) break
    element = deeper
  }
  return element
}

function nameAt(x: number, y: number): string | null {
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return null
  const el = deepElementFromPoint(x, y)
  if (!el || el === document.documentElement || el === document.body) return null
  if (closestCrossingShadow(el, '[data-agentation-root]') || closestCrossingShadow(el, '[data-feedback-toolbar]')) return null
  const name = identifyElement(el).name
  const source = detectMarkdownSource(el)
  return source ? `${name} (${source})` : name
}

/**
 * Run `fn` with the page as it was when the screenshot was taken: undocked,
 * Agentation hidden from hit-testing. Synchronous, so nothing paints.
 */
function withPageExposed<T>(session: DrawSession, fn: () => T): T {
  const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-agentation-root]'))
  const saved = roots.map(el => el.style.visibility)
  roots.forEach(el => { el.style.visibility = 'hidden' })
  try {
    return session.dock.withPageUndocked(fn)
  } finally {
    roots.forEach((el, i) => { el.style.visibility = saved[i] })
  }
}

// ─── Describe ────────────────────────────────────────────────────────────────

function describeLayer(layer: DrawLayer): string {
  const label = layerDisplayName(layer)
  switch (layer.type) {
    case 'pen': {
      const pts = layer.points.map(p => toScene(layer, p))
      return `${label}: ${describeStroke(pts, nameAt) ?? 'Drawing'}`
    }
    case 'rect':
    case 'ellipse': {
      const pts = boxPoints(layer)
      const corners = [toScene(layer, { x: 0, y: 0 }), toScene(layer, { x: layer.width, y: layer.height })]
      const names = namesAtPoints(pts, nameAt)
      const gesture = layer.type === 'rect' ? 'box' : 'circle'
      return `${label}: ${describeGesture(gesture, names, strokeBounds([...pts, ...corners]), corners[0], corners[1])}`
    }
    case 'line':
    case 'arrow': {
      const pts = layer.points.map(p => toScene(layer, p))
      const a = pts[0]
      const b = pts[pts.length - 1]
      // Eleven points along the line, following its curve when it has been bent.
      const along = sampleCurve(pts, 20)
      const line: DescribePoint[] = Array.from({ length: 11 }, (_, i) => along[Math.round((i * (along.length - 1)) / 10)])
      const names = namesAtPoints(samplePoints(line), nameAt)
      const gesture = layer.type === 'arrow' ? 'arrow' : classifyStroke(line) === 'underline' ? 'underline' : 'drawing'
      if (layer.type === 'arrow') {
        // Arrow names: the element at the tail, then the one the head points at.
        const tail = nameAt(a.x, a.y)
        const head = nameAt(b.x, b.y)
        const ends = [tail, head].filter((n): n is string => !!n)
        const ordered = ends.length === 2 && tail !== head ? ends : names
        return `${label}: ${describeGesture('arrow', ordered, strokeBounds(line), a, b)}`
      }
      return `${label}: ${describeGesture(gesture, names, strokeBounds(line), a, b)}`
    }
    case 'text': {
      const c = toScene(layer, { x: layer.width / 2, y: layer.height / 2 })
      const near = nameAt(c.x, c.y)
      const text = layer.text.trim().replace(/\s+/g, ' ')
      return `${label}: Text "${text}" at ${round(layer.x)},${round(layer.y)}${near ? ` near **${near}**` : ''}`
    }
    case 'image': {
      const kind = layer.role === 'cut' ? 'Cut-out pixels' : 'Pasted pixels'
      const a = toScene(layer, { x: 0, y: 0 })
      return `${label}: ${kind} at ${round(a.x)},${round(a.y)} → ${round(a.x + layer.width)},${round(a.y + layer.height)}`
    }
  }
}

/** One line per visible mark, bottom to top (the order they were stacked). */
export function describeMarks(session: DrawSession): string[] {
  const marks = session.scene.marks.value.filter(l => l.visible)
  if (marks.length === 0 || typeof document === 'undefined') return []
  return withPageExposed(session, () => marks.map(describeLayer))
}

// ─── Rasterise ───────────────────────────────────────────────────────────────

function sceneGroup(): SVGGElement | null {
  return document.querySelector<SVGGElement>('[data-agentation-draw-stage] svg > g')
}

function loadSvg(markup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not render the drawing')) }
    img.src = url
  })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Rasterise the scene at the screenshot's size × dpr. */
export async function rasterizeDrawing(session: DrawSession): Promise<{ blob: Blob; png: string; width: number; height: number }> {
  if (session.scene.shotPending.value) {
    await session.scene.whenShotReady()
    await nextTick()
  }
  const shot = session.scene.screenshot.value
  const group = sceneGroup()
  if (!shot || !group) throw new Error('Draw mode is not showing')
  const { width, height } = shot
  const dpr = shot.dpr || 1
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width * dpr}" height="${height * dpr}" viewBox="0 0 ${width} ${height}">` +
    `<g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif">${group.innerHTML}</g></svg>`
  const img = await loadSvg(markup)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
  )
  return { blob, png: await blobToDataUrl(blob), width, height }
}

/** PNG + marks for Send and Copy. Ends text editing first so the text is in the scene. */
export async function exportDrawing(session: DrawSession): Promise<DrawingExport> {
  session.tools.commit()
  session.editingTextId.value = null
  session.marquee.value = null
  await session.scene.whenShotReady()
  await new Promise(r => requestAnimationFrame(() => r(null)))
  const marks = describeMarks(session)
  const { blob, png, width, height } = await rasterizeDrawing(session)
  const page = window.location.pathname + window.location.search + window.location.hash
  const markdown = [
    `## Drawing: ${page}`,
    `**Viewport:** ${width}×${height}`,
    '',
    ...(marks.length ? marks.map((m, i) => `${i + 1}. ${m}`) : ['_No marks._']),
    '',
  ].join('\n')
  return { png, blob, markdown, marks, width, height }
}
