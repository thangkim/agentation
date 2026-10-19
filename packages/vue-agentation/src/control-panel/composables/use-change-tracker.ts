// =============================================================================
// Change Tracker — Undo/redo with diff tracking
// [RT-17] Batches drag sessions (100ms window)
// =============================================================================

import { computed } from 'vue'
import { getControlPanelStore } from './use-control-panel-store'
import { useCssManipulation } from './use-css-manipulation'
import type { Change, UndoEntry } from '../types'

export function useChangeTracker() {
  const store = getControlPanelStore()
  const manipulation = useCssManipulation()

  // Undo last change batch
  function undo(): boolean {
    const entry = store.undo()
    if (!entry) return false

    // Apply old values
    const reversedChanges = entry.changes.map((c) => ({
      property: c.property,
      oldValue: c.oldValue,
      token: c.token,
    }))
    return manipulation.applyUndo(reversedChanges)
  }

  // Redo last undone batch
  function redo(): boolean {
    const entry = store.redo()
    if (!entry) return false

    // Apply new values
    const changes = entry.changes.map((c) => ({
      property: c.property,
      newValue: c.newValue,
      token: c.token,
    }))
    return manipulation.applyRedo(changes)
  }

  // Get diff summary for current element
  function getDiffSummary(elementPath: string): { property: string; oldValue: string; newValue: string }[] {
    const changes = store.getChangesForElement(elementPath)
    if (changes.length === 0) return []

    // Dedupe: keep first oldValue and last newValue per property
    const propMap = new Map<string, { oldValue: string; newValue: string }>()

    for (const change of changes) {
      const existing = propMap.get(change.property)
      if (!existing) {
        propMap.set(change.property, {
          oldValue: change.oldValue,
          newValue: change.newValue,
        })
      } else {
        // Update only newValue, keep original oldValue
        propMap.set(change.property, {
          oldValue: existing.oldValue,
          newValue: change.newValue,
        })
      }
    }

    // Filter to only properties that actually changed
    const diffs: { property: string; oldValue: string; newValue: string }[] = []
    for (const [property, values] of propMap) {
      if (values.oldValue !== values.newValue) {
        diffs.push({ property, ...values })
      }
    }

    return diffs
  }

  // Get change count for current element
  function getChangeCount(elementPath: string): number {
    return getDiffSummary(elementPath).length
  }

  // Check if element has unsaved changes
  function hasUnsavedChanges(elementPath: string): boolean {
    return getDiffSummary(elementPath).length > 0
  }

  // Reset all changes for element
  function resetChanges(elementPath: string): boolean {
    // First apply undo for all changes
    const changes = store.getChangesForElement(elementPath)
    if (changes.length === 0) return true

    // Undo every change newest-first — restores original values and swapped token classes
    const reversals = changes.map((c) => ({
      property: c.property,
      oldValue: c.oldValue,
      token: c.token,
    }))

    const success = manipulation.applyUndo(reversals)
    if (success) {
      store.clearChanges(elementPath)
    }
    return success
  }

  // Reset some properties of one element, leaving its other changes alone
  function resetProperties(elementPath: string, properties: string[]): boolean {
    const wanted = new Set(properties)
    const changes = store.getChangesForElement(elementPath).filter((c) => wanted.has(c.property))
    if (changes.length === 0) return true

    const success = manipulation.applyUndo(changes.map((c) => ({
      property: c.property,
      oldValue: c.oldValue,
      token: c.token,
    })))
    if (success) store.discardChanges(elementPath, wanted)
    return success
  }

  // Computed states from store
  const canUndo = computed(() => store.canUndo.value)
  const canRedo = computed(() => store.canRedo.value)
  const hasChanges = computed(() => store.hasChanges.value)

  return {
    undo,
    redo,
    getDiffSummary,
    getChangeCount,
    hasUnsavedChanges,
    resetChanges,
    resetProperties,
    canUndo,
    canRedo,
    hasChanges,
  }
}
