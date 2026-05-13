// =============================================================================
// Handoff — Screenshot capture + download
//
// Captures the selected handoff element (or viewport) as a clean WebP,
// hides agentation overlays during capture, downloads the file, and returns
// metadata only (no data URLs in localStorage — matches privacy posture).
// =============================================================================

import { nextTick } from 'vue'

// ---------------------------------------------------------------------------
// Slug — safe filename segment from pathname  [H9]
// ---------------------------------------------------------------------------

function slug(pathname: string): string {
  const s = pathname
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 64)
  return s || 'untitled'
}

// ---------------------------------------------------------------------------
// Overlay hide/restore — all agentation UI lives inside [data-agentation-root]
// ---------------------------------------------------------------------------

function hideAgentationOverlay(): string | undefined {
  const root = document.querySelector('[data-agentation-root]') as HTMLElement | null
  if (!root) return undefined
  const prev = root.style.visibility
  root.style.visibility = 'hidden'
  return prev
}

function restoreAgentationOverlay(prev: string | undefined): void {
  const root = document.querySelector('[data-agentation-root]') as HTMLElement | null
  if (root) root.style.visibility = prev ?? ''
}

// ---------------------------------------------------------------------------
// Download helper — Save-As picker → anchor fallback
// (mirrors exportElementSpacing in Agentation.vue)
// ---------------------------------------------------------------------------

async function downloadBlob(blob: Blob, suggestedName: string): Promise<void> {
  const showPicker = (window as unknown as Record<string, unknown>)['showSaveFilePicker'] as
    | ((opts: { suggestedName?: string; types?: { description?: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>)
    | undefined

  if (typeof showPicker === 'function') {
    const handle = await showPicker({
      suggestedName,
      types: [{ description: 'WebP image', accept: { 'image/webp': ['.webp'] } }],
    })
    const writable = await handle.createWritable()
    await writable.write(blob)
    await writable.close()
    return
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = suggestedName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type HandoffScreenshotMeta = {
  fileName: string
  label: string
  capturedAt: number
}

/**
 * Capture a handoff screenshot: hides overlay, captures target element (or
 * viewport), downloads as WebP, returns metadata only.
 *
 * Returns null if capture fails or modern-screenshot is unavailable.
 */
export async function captureHandoffScreenshot(input: {
  element?: HTMLElement
  pathname: string
}): Promise<HandoffScreenshotMeta | null> {
  let domCaptureModule: { domToCanvas: (node: Node, options?: Record<string, unknown>) => Promise<HTMLCanvasElement> } | null
  try {
    domCaptureModule = await import('modern-screenshot')
  } catch {
    return null
  }
  if (!domCaptureModule) return null

  const prevVisibility = hideAgentationOverlay()
  await nextTick()

  try {
    const target = input.element ?? document.body
    const DPR = Math.round(window.devicePixelRatio || 1)
    const { width: elW, height: elH } = target.getBoundingClientRect()

    const canvas = await domCaptureModule.domToCanvas(target, {
      timeout: 8000,
      scale: DPR,
      width: elW,
      height: elH,
      backgroundColor: '#ffffff',
    })

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.92)
    })
    if (!blob) return null

    const fileName = `handoff-${slug(input.pathname)}-${Date.now()}.webp`
    const label = input.element
      ? describeElement(input.element)
      : 'Viewport'

    await downloadBlob(blob, fileName)

    return { fileName, label, capturedAt: Date.now() }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    console.warn('[Agentation] Handoff screenshot failed:', err)
    return null
  } finally {
    restoreAgentationOverlay(prevVisibility)
  }
}

function describeElement(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase()
  const text = el.textContent?.trim().slice(0, 40)
  return text ? `${tag}: "${text}"` : tag
}
