// =============================================================================
// Control Panel Store — Vue composable (adapted from Dialkit DialStore.ts)
// [RT-22] Uses reactive() for Map to ensure Vue reactivity
// =============================================================================

import { reactive, shallowRef, computed } from 'vue'
import type { Change, UndoEntry } from '../types'

// [RT-17] Batch interval for undo stack
const BATCH_INTERVAL_MS = 100

export function useControlPanelStore() {
  // [RT-22] Wrap Map in reactive for Vue reactivity
  const changes = reactive(new Map<string, Change[]>())
  const undoStack = shallowRef<UndoEntry[]>([])
  const redoStack = shallowRef<UndoEntry[]>([])

  // Batch tracking for [RT-17]
  let batchTimer: ReturnType<typeof setTimeout> | null = null
  let batchedChanges: Change[] = []

  // Track a change with batching for undo
  function trackChange(change: Change) {
    // Add to element's change history
    const elementChanges = changes.get(change.elementPath) || []
    changes.set(change.elementPath, [...elementChanges, change])

    // [RT-17] Batch changes within interval window
    batchedChanges.push(change)
    if (batchTimer) clearTimeout(batchTimer)
    batchTimer = setTimeout(() => {
      if (batchedChanges.length > 0) {
        undoStack.value = [
          ...undoStack.value,
          { changes: [...batchedChanges], timestamp: Date.now() },
        ]
        // Clear redo stack on new change
        redoStack.value = []
        batchedChanges = []
      }
      batchTimer = null
    }, BATCH_INTERVAL_MS)
  }

  // Undo last batch of changes
  function undo(): UndoEntry | null {
    if (undoStack.value.length === 0) return null

    const entry = undoStack.value[undoStack.value.length - 1]
    undoStack.value = undoStack.value.slice(0, -1)
    redoStack.value = [...redoStack.value, entry]

    return entry
  }

  // Redo last undone batch
  function redo(): UndoEntry | null {
    if (redoStack.value.length === 0) return null

    const entry = redoStack.value[redoStack.value.length - 1]
    redoStack.value = redoStack.value.slice(0, -1)
    undoStack.value = [...undoStack.value, entry]

    return entry
  }

  // Get all changes for an element
  function getChangesForElement(elementPath: string): Change[] {
    return changes.get(elementPath) || []
  }

  // Get latest value for a property
  function getLatestValue(elementPath: string, property: string): string | null {
    const elementChanges = changes.get(elementPath)
    if (!elementChanges) return null

    for (let i = elementChanges.length - 1; i >= 0; i--) {
      if (elementChanges[i].property === property) {
        return elementChanges[i].newValue
      }
    }
    return null
  }

  // Clear all changes for an element
  function clearChanges(elementPath: string) {
    changes.delete(elementPath)
  }

  // Drop the recorded changes for some properties of one element, from the
  // history and from both undo stacks (used when a section is reset)
  function discardChanges(elementPath: string, properties: ReadonlySet<string>) {
    const keep = (c: Change) => c.elementPath !== elementPath || !properties.has(c.property)
    const remaining = (changes.get(elementPath) ?? []).filter(keep)
    if (remaining.length > 0) changes.set(elementPath, remaining)
    else changes.delete(elementPath)

    const prune = (stack: UndoEntry[]) => stack
      .map(entry => ({ ...entry, changes: entry.changes.filter(keep) }))
      .filter(entry => entry.changes.length > 0)
    undoStack.value = prune(undoStack.value)
    redoStack.value = prune(redoStack.value)
    batchedChanges = batchedChanges.filter(keep)
  }

  // Clear all changes
  function clearAll() {
    changes.clear()
    undoStack.value = []
    redoStack.value = []
    batchedChanges = []
    if (batchTimer) {
      clearTimeout(batchTimer)
      batchTimer = null
    }
  }

  // Computed states
  const canUndo = computed(() => undoStack.value.length > 0)
  const canRedo = computed(() => redoStack.value.length > 0)
  const hasChanges = computed(() => changes.size > 0)

  return {
    changes,
    undoStack,
    redoStack,
    trackChange,
    undo,
    redo,
    getChangesForElement,
    getLatestValue,
    clearChanges,
    discardChanges,
    clearAll,
    canUndo,
    canRedo,
    hasChanges,
  }
}

// Singleton instance for sharing across components
let storeInstance: ReturnType<typeof useControlPanelStore> | null = null

export function getControlPanelStore() {
  if (!storeInstance) {
    storeInstance = useControlPanelStore()
  }
  return storeInstance
}
