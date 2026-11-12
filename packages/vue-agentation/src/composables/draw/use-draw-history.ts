// =============================================================================
// Draw mode — undo/redo over scene snapshots
// =============================================================================
//
// Every change to the scene records a snapshot of the layers BEFORE it.
// Callers call `record()` once before mutating. For a continuous gesture
// (drag, resize, rotate, typing) record once at the start; if the gesture is
// cancelled (Esc), `cancel()` restores that snapshot and drops it.
//
// Snapshots are deep copies of plain layer objects. Image data URLs are
// strings, so copies share them cheaply.
//

import { computed, ref, type Ref } from 'vue'
import type { DrawLayer } from './types'

const MAX_STEPS = 100

export type DrawHistory = ReturnType<typeof useDrawHistory>

function cloneLayers(layers: DrawLayer[]): DrawLayer[] {
  return layers.map(layer => JSON.parse(JSON.stringify(layer)) as DrawLayer)
}

export function useDrawHistory(layers: Ref<DrawLayer[]>) {
  const past = ref<DrawLayer[][]>([])
  const future = ref<DrawLayer[][]>([])

  /** Snapshot the current layers before a change. Clears redo. */
  function record(): void {
    past.value.push(cloneLayers(layers.value))
    if (past.value.length > MAX_STEPS) past.value.shift()
    future.value = []
  }

  function undo(): boolean {
    const prev = past.value.pop()
    if (!prev) return false
    future.value.push(cloneLayers(layers.value))
    layers.value = prev
    return true
  }

  function redo(): boolean {
    const next = future.value.pop()
    if (!next) return false
    past.value.push(cloneLayers(layers.value))
    layers.value = next
    return true
  }

  /** Undo the last `record()` without making it redoable (cancelled gesture). */
  function cancel(): boolean {
    const prev = past.value.pop()
    if (!prev) return false
    layers.value = prev
    return true
  }

  /** Drop the last snapshot without restoring it (gesture changed nothing). */
  function dropLast(): void {
    past.value.pop()
  }

  function reset(): void {
    past.value = []
    future.value = []
  }

  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  return { record, undo, redo, cancel, dropLast, reset, canUndo, canRedo }
}
