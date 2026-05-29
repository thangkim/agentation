// =============================================================================
// Figma export — Packet builder
//
// Wraps the DOM walker, attaches viewport + semantic context + pagename, and
// returns a ready-to-validate FigmaExportPacket. Does not write to clipboard —
// that is the caller's responsibility (use-figma-export.ts).
// =============================================================================

import type { FigmaExportPacket } from './types'
import { walkDom, walkMultipleRoots, type WalkOptions } from './walk-dom'
import { hdsComponentEnricher } from './component-enrichment'
import { recognizeTokensWithHds } from './token-recognition'
import { fetchSvgDirectThenProxy } from './svg-fetch-direct'

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export type BuildPacketInput = {
  /** The right-clicked element (single-target export). */
  target: HTMLElement
  /**
   * When the handoff overlay has a multi-element selection active, pass those
   * elements here. The builder wraps them in a synthetic root node instead of
   * walking `target`.
   */
  selectedElements?: HTMLElement[]
  /** Semantic context from useAgentationContext at export time. */
  semanticContext?: Record<string, string>
  /** Mirror of HandoffPreferences.includeTextContent (PII gate). */
  includeTextContent?: boolean
  /**
   * When true, include inline SVG markup. Skipped in this phase — field is
   * accepted for forward compatibility but html-to-image is not yet installed.
   */
  includeScreenshots?: boolean
}

export type BuildPacketResult =
  | { ok: true; packet: FigmaExportPacket; nodeCount: number }
  | { ok: false; reason: string }

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

function generatePacketId(): string {
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 8)
  return `fep-${ts}-${rand}`
}

// ---------------------------------------------------------------------------
// Public: build the packet
// ---------------------------------------------------------------------------

export async function buildFigmaExportPacket(
  input: BuildPacketInput,
): Promise<BuildPacketResult> {
  const {
    target,
    selectedElements,
    semanticContext,
    includeScreenshots: _includeScreenshots = false,
  } = input

  // Figma export is a different trust boundary than the engineer-handoff PII
  // gate — without text + inline SVG markup the destination Figma file is
  // empty boxes. Designers paste into a private Figma file they control;
  // there's no chat-share blast radius like the handoff packet has.
  // Forced ON regardless of the handoff preference.
  // In-app pipeline: inject the full HDS enrichment so the packet keeps Vue
  // component mappings, HDS token bindings, and the direct→Nuxt-proxy SVG
  // fetcher. The walker itself is hook-agnostic; these injections are what make
  // the in-app output identical to the pre-refactor behavior. (The standalone
  // browser extension omits `enrichComponent` for a pure clone.)
  const walkOpts: WalkOptions = {
    includeTextContent: true,
    includeSvgSource: true,
    enrichComponent: hdsComponentEnricher,
    recognizeTokens: recognizeTokensWithHds,
    fetchExternalSvg: fetchSvgDirectThenProxy,
  }

  // Walk the DOM
  const walkResult =
    selectedElements && selectedElements.length > 1
      ? await walkMultipleRoots(selectedElements, walkOpts)
      : await walkDom(target, walkOpts)

  if (!walkResult.ok) {
    return { ok: false, reason: walkResult.reason }
  }

  // Viewport
  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
  }

  // Page pathname
  const pathname = window.location.pathname

  const packet: FigmaExportPacket = {
    kind: 'agentation-figma-export-packet',
    id: generatePacketId(),
    generatedAt: Date.now(),
    page: { pathname, viewport },
    root: walkResult.root,
  }

  // Attach semantic context only when non-empty
  if (semanticContext && Object.keys(semanticContext).length > 0) {
    packet.semanticContext = semanticContext
  }

  // pagePreview: not captured in this phase (html-to-image not yet installed).
  // When includeScreenshots is true and the dep is available, this is where
  // the call would go. The field is left absent rather than null.

  return { ok: true, packet, nodeCount: walkResult.nodeCount }
}
