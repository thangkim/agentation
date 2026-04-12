// =============================================================================
// Annotation History Composable
// =============================================================================
//
// Live annotation history: entry created on first annotation, updated on each
// annotation add/delete, sealed on clear. Next annotation starts a new entry.
//

import { ref, onMounted } from 'vue'
import type { Annotation } from '../types'
import {
  loadAnnotationHistory,
  saveAnnotationHistoryItem,
  updateAnnotationHistoryItem,
  deleteAnnotationHistoryItem,
  clearAnnotationHistory as clearHistoryStorage,
  type AnnotationHistoryItem,
  type AnnotationSnapshot,
} from '../utils/storage'

const MAX_OUTPUT_SIZE = 20_000

export function useAnnotationHistory() {
  const history = ref<AnnotationHistoryItem[]>([])
  // ID of the entry being built up — null means next annotation starts fresh
  const currentEntryId = ref<string | null>(null)

  onMounted(() => {
    history.value = loadAnnotationHistory()
  })

  function snapshotAnnotations(annotations: Annotation[]): AnnotationSnapshot[] {
    return annotations.map(({ targetElement, ...rest }) => rest)
  }

  function buildSummary(annotations: Annotation[]): string {
    if (annotations.length === 0) return 'Empty'
    const previews = annotations
      .slice(0, 3)
      .map(a => a.comment.slice(0, 40) + (a.comment.length > 40 ? '...' : ''))
      .filter(Boolean)
    const count = `${annotations.length} annotation${annotations.length > 1 ? 's' : ''}`
    return previews.length > 0 ? `${count} · ${previews.join(', ')}` : count
  }

  /**
   * Sync current annotations into the active history entry.
   * Call on every annotation add/delete/update.
   */
  function syncEntry(annotations: Annotation[], pathname: string): void {
    if (annotations.length === 0) {
      // All annotations individually deleted — seal entry
      currentEntryId.value = null
      return
    }

    const snapshot = snapshotAnnotations(annotations)
    const summary = buildSummary(annotations)

    if (!currentEntryId.value) {
      // Start a new entry
      const id = `history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      currentEntryId.value = id
      saveAnnotationHistoryItem({
        id,
        timestamp: Date.now(),
        pathname,
        summary,
        annotationCount: annotations.length,
        annotations: snapshot,
      })
    } else {
      // Update existing entry
      updateAnnotationHistoryItem(currentEntryId.value, {
        summary,
        annotationCount: annotations.length,
        annotations: snapshot,
      })
    }

    history.value = loadAnnotationHistory()
  }

  /** Seal the current entry (call on annotations clear) */
  function sealEntry(): void {
    currentEntryId.value = null
  }

  /** Attach fullOutput to the current entry (call on copy) */
  function attachCopyOutput(output: string): void {
    if (!currentEntryId.value) return
    const truncated = output.length > MAX_OUTPUT_SIZE
      ? output.slice(0, MAX_OUTPUT_SIZE) + '\n\n[truncated]'
      : output
    updateAnnotationHistoryItem(currentEntryId.value, { fullOutput: truncated })
    history.value = loadAnnotationHistory()
  }

  /** Copy historical output to clipboard */
  async function copyFromHistory(id: string): Promise<boolean> {
    const item = history.value.find(h => h.id === id)
    if (!item?.fullOutput) return false
    try {
      await navigator.clipboard.writeText(item.fullOutput)
      return true
    } catch {
      return false
    }
  }

  /** Get stored annotations for a history item (for restore) */
  function getHistoryAnnotations(id: string): AnnotationSnapshot[] | null {
    const item = history.value.find(h => h.id === id)
    return item?.annotations ?? null
  }

  function deleteHistoryItem(id: string): void {
    if (id === currentEntryId.value) currentEntryId.value = null
    deleteAnnotationHistoryItem(id)
    history.value = loadAnnotationHistory()
  }

  function clearHistory(): void {
    currentEntryId.value = null
    clearHistoryStorage()
    history.value = []
  }

  return {
    history,
    currentEntryId,
    syncEntry,
    sealEntry,
    attachCopyOutput,
    copyFromHistory,
    getHistoryAnnotations,
    deleteHistoryItem,
    clearHistory,
  }
}
