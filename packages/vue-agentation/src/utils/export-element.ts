// =============================================================================
// Export element — render a DOM element to an image for the inspect panel's
// "Export selection" section. modern-screenshot is an optional dependency, the
// same one the annotation screenshots use.
// =============================================================================

import { captureWithVideoFrames } from './capture-video-frames'

export type ExportFormat = 'png' | 'jpeg' | 'webp'

const MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

const EXTENSION: Record<ExportFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' }

async function renderCanvas(element: HTMLElement, scale: number, format: ExportFormat): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await import('modern-screenshot')
  return captureWithVideoFrames(element, {
    scale,
    // JPEG has no alpha — transparent pixels would turn black
    backgroundColor: format === 'jpeg' ? '#ffffff' : undefined,
  }, domToCanvas as (node: Node, options: Record<string, unknown>) => Promise<HTMLCanvasElement>)
}

/** Small PNG data URL of the element, for the panel preview. Null when capture is unavailable or fails. */
export async function renderElementPreview(element: HTMLElement): Promise<string | null> {
  try {
    const canvas = await renderCanvas(element, 1, 'png')
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

/** Render the element at `scale` and download it. Resolves false when capture failed. */
export async function downloadElementImage(
  element: HTMLElement,
  options: { format: ExportFormat; scale: number; name: string },
): Promise<boolean> {
  try {
    const canvas = await renderCanvas(element, options.scale, options.format)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, MIME[options.format], 0.92))
    if (!blob) return false
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${options.name}@${options.scale}x.${EXTENSION[options.format]}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}
