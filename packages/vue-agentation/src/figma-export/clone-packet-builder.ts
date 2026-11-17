// =============================================================================
// Figma export — Clone-only packet builder
//
// The build entry the standalone browser extension uses. Identical to the
// in-app `buildFigmaExportPacket` EXCEPT it never injects `enrichComponent`, so
// the walker runs a pure DOM clone (no Vue component detection, no HDS instance
// mapping). Token recognition and cross-origin SVG fetch are accepted as
// injected hooks from the caller — on HDS-built target sites the extension can
// pass the HDS recognizer so Figma variables still bind; on arbitrary sites it
// passes nothing and the packet carries computed styles only.
//
// Kept free of `packet-builder.ts` (which injects the HDS enricher) so this
// module's import graph stays Vue/component-detection-free.
// =============================================================================

import type { FigmaExportPacket } from './types'
import {
  walkDom,
  walkMultipleRoots,
  type WalkOptions,
  type RecognizeTokens,
  type FetchExternalSvg,
} from './walk-dom'

export type BuildCloneExportPacketInput = {
  /** The element to export (single-target). */
  target: HTMLElement
  /**
   * Multiple selected elements — wrapped in a synthetic root node instead of
   * walking `target`. (The extension ships single-root for now, but the core
   * supports this.)
   */
  selectedElements?: HTMLElement[]
  /** Semantic context labels to attach (funnel position, etc.). */
  semanticContext?: Record<string, string>
  /**
   * Capture direct text node content. Default true (the Figma destination is a
   * private designer file); the extension popup can flip this off for sensitive
   * third-party sites.
   */
  includeTextContent?: boolean
  /** Capture inline + URL SVG markup. Default true; same toggle as text. */
  includeSvgSource?: boolean
  /**
   * Token recognizer. Omit for arbitrary sites (no token bindings); inject the
   * HDS recognizer to recover Figma variables on HDS-built pages.
   */
  recognizeTokens?: RecognizeTokens
  /**
   * Cross-origin SVG fetcher. The extension injects a background-worker fetch
   * (content scripts can't fetch cross-origin); omit to use the walker's
   * built-in direct fetch.
   */
  fetchExternalSvg?: FetchExternalSvg
}

export type BuildCloneExportPacketResult =
  | { ok: true; packet: FigmaExportPacket; nodeCount: number }
  | { ok: false; reason: string }

function generatePacketId(): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 8)
  return `fep-${ts}-${rand}`
}

export async function buildCloneExportPacket(
  input: BuildCloneExportPacketInput,
): Promise<BuildCloneExportPacketResult> {
  const {
    target,
    selectedElements,
    semanticContext,
    includeTextContent = true,
    includeSvgSource = true,
    recognizeTokens,
    fetchExternalSvg,
  } = input

  // Clone-only: NO `enrichComponent`. The walker emits computed styles, rect,
  // text, richText, and svg — never `mapping` / `vueComponent`.
  const walkOpts: WalkOptions = {
    includeTextContent,
    includeSvgSource,
    recognizeTokens,
    fetchExternalSvg,
  }

  const walkResult =
    selectedElements && selectedElements.length > 1
      ? await walkMultipleRoots(selectedElements, walkOpts)
      : await walkDom(target, walkOpts)

  if (!walkResult.ok) {
    return { ok: false, reason: walkResult.reason }
  }

  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
  }
  const pathname = window.location.pathname

  const packet: FigmaExportPacket = {
    kind: 'agentation-figma-export-packet',
    id: generatePacketId(),
    generatedAt: Date.now(),
    page: { pathname, viewport },
    root: walkResult.root,
  }

  if (semanticContext && Object.keys(semanticContext).length > 0) {
    packet.semanticContext = semanticContext
  }

  return { ok: true, packet, nodeCount: walkResult.nodeCount }
}
