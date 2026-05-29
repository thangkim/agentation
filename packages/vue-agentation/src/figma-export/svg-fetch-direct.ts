// =============================================================================
// Figma export — in-app SVG fetcher (direct → Nuxt proxy)
//
// The default `fetchExternalSvg` hook the in-app pipeline injects into the
// walker. Tries a direct browser fetch first (works when the CDN sets CORS),
// then falls back to the same-origin Nuxt route `/api/figma-svg-proxy`, which
// refetches server-side and returns the XML with permissive CORS.
//
// The walker itself ships only the direct-fetch default (`directFetchSvg`);
// the proxy hop lives here because it is Nuxt-app-specific. The browser
// extension injects its own background-worker fetcher instead.
// =============================================================================

import { directFetchSvg } from './walk-dom'

export async function fetchSvgDirectThenProxy(src: string): Promise<string | null> {
  // Direct fetch first — fastest path, no proxy hop.
  const direct = await directFetchSvg(src)
  if (direct) return direct

  // Proxy fallback — Nuxt server route refetches server-side, same-origin.
  try {
    const proxyUrl = `/api/figma-svg-proxy?url=${encodeURIComponent(src)}`
    const viaProxy = await fetch(proxyUrl)
    if (viaProxy.ok) {
      const text = await viaProxy.text()
      if (/<svg[\s>]/i.test(text.slice(0, 2048))) {
        console.info(`[figma-export] inlined SVG ${src} via proxy (${text.length} bytes)`)
        return text
      }
      console.warn(`[figma-export] proxy returned non-SVG body for ${src}`)
    } else {
      console.warn(`[figma-export] proxy returned ${viaProxy.status} for ${src}`)
    }
  } catch (err) {
    console.warn(`[figma-export] proxy fetch errored for ${src}:`, err)
  }

  return null
}
