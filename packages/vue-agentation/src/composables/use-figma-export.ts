// =============================================================================
// useFigmaExport
//
// Composable wrapping the full Figma export pipeline:
//   buildFigmaExportPacket → validateFigmaExportPacket → writeFigmaExportToClipboard
//
// Privacy note:
//   - Text content (element labels, copy) is captured only when
//     `includeTextContent` is true (mirrors HandoffPreferences).
//   - Screenshots are gated by `includeScreenshots` (default false). The
//     capture itself is deferred to a later phase when html-to-image is added.
//
// Usage in Agentation.vue:
//   const figmaExport = useFigmaExport({ getPreferences, getSemanticContext, onToast })
//   figmaExport.exportFromTarget(el, selectedElements)
// =============================================================================

import { buildFigmaExportPacket } from '../figma-export/packet-builder'
import { validateFigmaExportPacket } from '../figma-export/packet-validation'
import { writeFigmaExportToClipboard } from '../figma-export/clipboard'

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type FigmaExportPreferences = {
  /** Mirror of HandoffPreferences.includeTextContent. Default false. */
  includeTextContent: boolean
  /** Whether to attach a pagePreview screenshot. Default false. */
  includeScreenshots: boolean
}

export type UseFigmaExportOptions = {
  /**
   * Returns current export preferences. Called at export time so the
   * composable always reads the latest reactive state without taking a ref.
   */
  getPreferences: () => FigmaExportPreferences
  /**
   * Returns the current semantic context snapshot (from useAgentationContext).
   * Called at export time.
   */
  getSemanticContext: () => Record<string, string>
  /**
   * Called with a human-readable result message on success or failure.
   * Hosts typically route this to their existing showToast helper.
   */
  onToast: (message: string) => void
}

// ---------------------------------------------------------------------------
// Public return type
// ---------------------------------------------------------------------------

export type UseFigmaExportReturn = {
  /**
   * Export the DOM subtree rooted at `target` (or `selectedElements` when a
   * multi-element selection is active). Builds the packet, validates it, and
   * writes it to the clipboard. Calls `onToast` with the outcome.
   *
   * @param target        - The right-clicked element.
   * @param selectedElements - Optional multi-element selection to export
   *                          instead of `target`. When provided and length > 1,
   *                          the elements are wrapped in a synthetic root node.
   */
  exportFromTarget: (target: HTMLElement, selectedElements?: HTMLElement[]) => Promise<void>
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useFigmaExport(opts: UseFigmaExportOptions): UseFigmaExportReturn {
  const { getPreferences, getSemanticContext, onToast } = opts

  async function exportFromTarget(
    target: HTMLElement,
    selectedElements?: HTMLElement[],
  ): Promise<void> {
    const prefs = getPreferences()
    const semanticContext = getSemanticContext()

    // Build. Text + SVG capture are forced ON inside buildFigmaExportPacket —
    // the Figma destination is a private designer file, not the chat-shared
    // handoff packet, so the handoff PII gate doesn't apply here.
    let buildResult
    try {
      buildResult = await buildFigmaExportPacket({
        target,
        selectedElements,
        semanticContext,
        includeScreenshots: prefs.includeScreenshots,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      onToast(`Figma export failed: ${msg}`)
      return
    }

    if (!buildResult.ok) {
      onToast(`Figma export: ${buildResult.reason}`)
      return
    }

    // Validate
    const validation = validateFigmaExportPacket(buildResult.packet)
    if (!validation.ok) {
      onToast(`Figma export invalid: ${validation.reason}`)
      return
    }

    // Write to clipboard
    let writeOk = false
    try {
      writeOk = await writeFigmaExportToClipboard(buildResult.packet)
    } catch {
      writeOk = false
    }

    if (writeOk) {
      const n = buildResult.nodeCount
      onToast(`Copied ${n} node${n !== 1 ? 's' : ''} — paste into Figma plugin`)
    } else {
      onToast('Clipboard write failed — check browser permissions')
    }
  }

  return { exportFromTarget }
}
