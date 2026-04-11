// =============================================================================
// Copy History Composable
// =============================================================================
//
// Manages annotation copy history: record, restore (clipboard-only), delete.
// Max 10 items with FIFO eviction, persisted in localStorage.
//

import { ref, onMounted } from 'vue'
import type { Annotation } from '../types'
import type { DesignPlacement } from '../utils/design-mode-types'
import {
  loadCopyHistory,
  saveCopyHistoryItem,
  deleteCopyHistoryItem,
  clearCopyHistory as clearHistoryStorage,
  type CopyHistoryItem,
} from '../utils/storage'

const MAX_OUTPUT_SIZE = 20_000 // ~20KB cap per history item

export function useCopyHistory() {
  const history = ref<CopyHistoryItem[]>([])

  onMounted(() => {
    history.value = loadCopyHistory()
  })

  /** Build a distinguishing summary from annotations and placements */
  function buildSummary(
    annotations: Annotation[],
    placements: DesignPlacement[],
    hasRearrange: boolean,
  ): string {
    const parts: string[] = []

    if (annotations.length > 0) {
      const commentPreviews = annotations
        .slice(0, 3)
        .map(a => a.comment.slice(0, 40) + (a.comment.length > 40 ? '...' : ''))
        .filter(Boolean)
      parts.push(`${annotations.length} annotation${annotations.length > 1 ? 's' : ''}`)
      if (commentPreviews.length > 0) {
        parts.push(commentPreviews.join(', '))
      }
    }

    if (placements.length > 0) {
      parts.push(`${placements.length} placement${placements.length > 1 ? 's' : ''}`)
    }

    if (hasRearrange) {
      parts.push('rearrange')
    }

    return parts.join(' · ') || 'Empty copy'
  }

  /** Record a copy operation into history */
  function recordCopy(
    output: string,
    meta: {
      pathname: string
      annotations: Annotation[]
      placements: DesignPlacement[]
      hasRearrange: boolean
    },
  ): void {
    const truncatedOutput = output.length > MAX_OUTPUT_SIZE
      ? output.slice(0, MAX_OUTPUT_SIZE) + '\n\n[truncated]'
      : output

    const item: CopyHistoryItem = {
      id: `history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      pathname: meta.pathname,
      summary: buildSummary(meta.annotations, meta.placements, meta.hasRearrange),
      fullOutput: truncatedOutput,
      annotationCount: meta.annotations.length,
      placementCount: meta.placements.length,
      hasRearrange: meta.hasRearrange,
    }

    saveCopyHistoryItem(item)
    history.value = loadCopyHistory()
  }

  /** Copy a historical output to clipboard (non-destructive restore) */
  async function restoreFromHistory(id: string): Promise<boolean> {
    const item = history.value.find(h => h.id === id)
    if (!item) return false
    try {
      await navigator.clipboard.writeText(item.fullOutput)
      return true
    } catch {
      return false
    }
  }

  /** Delete a single history item */
  function deleteHistoryItem(id: string): void {
    deleteCopyHistoryItem(id)
    history.value = loadCopyHistory()
  }

  /** Clear all history */
  function clearHistory(): void {
    clearHistoryStorage()
    history.value = []
  }

  return {
    history,
    recordCopy,
    restoreFromHistory,
    deleteHistoryItem,
    clearHistory,
  }
}
