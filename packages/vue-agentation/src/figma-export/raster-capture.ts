// =============================================================================
// Raster snapshot — last-resort fallback for <svg> and <img> nodes.
//
// The plugin's asset-render order is:
//   1. svgSource → figma.createNodeFromSvg(scrubbedXml)
//   2. imageSrc/image.data → figma.createImageAsync(url|bytes)
//   3. rasterSnapshot → figma.createImageAsync(dataUrl(png))    ← this file
//   4. labelled placeholder frame
//
// We capture (3) at walk time via html-to-image so the destination always has
// SOMETHING to render even when (1) and (2) fail (CORS, unsupported SVG
// features, broken URLs). Honors the existing PII gate by only being attached
// downstream — the walker should call captureRasterSnapshot only after a
// successful primary capture path or as a deliberate fallback.
// =============================================================================

import { toPng } from 'html-to-image'

export async function captureRasterSnapshot(
  el: HTMLElement,
): Promise<{ mimeType: 'image/png'; data: string } | null> {
  try {
    const dataUrl = await toPng(el, {
      cacheBust: true,
      pixelRatio: 2,
      filter: (node) => (node as Element).tagName !== 'SCRIPT',
    })
    const commaIdx = dataUrl.indexOf(',')
    if (commaIdx === -1) return null
    return { mimeType: 'image/png', data: dataUrl.slice(commaIdx + 1) }
  } catch (err) {
    console.warn('[figma-export] raster snapshot failed:', err)
    return null
  }
}
