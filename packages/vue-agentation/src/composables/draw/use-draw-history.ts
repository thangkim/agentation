// =============================================================================
// Draw mode — undo/redo over scene snapshots
// =============================================================================
//
// Every change to the scene records a snapshot of the layers and the pixel
// selection (marquee) BEFORE it.
// Callers call `record()` once before mutating. For a continuous gesture
// (drag, resize, rotate, typing) record once at the start; if the gesture is
// cancelled (Esc), `cancel()` restores that snapshot and drops it.
//
// Snapshots are deep copies of plain layer objects. Image data URLs are
// strings, so copies share them cheaply.
//

import { computed, ref, type Ref } from 'vue'
import type { DrawLayer, DrawMarquee } from './types'

const MAX_STEPS = 100

export type DrawHistory = ReturnType<typeof useDrawHistory>

type Snapshot = { layers: DrawLayer[]; marquee: DrawMarquee | null }

function cloneLayers(layers: DrawLayer[]): DrawLayer[] {
  return layers.map(layer => JSON.parse(JSON.stringify(layer)) as DrawLayer)
}

export function useDrawHistory(layers: Ref<DrawLayer[]>, marquee: Ref<DrawMarquee | null> = ref(null)) {
  const past = ref<Snapshot[]>([])
  const future = ref<Snapshot[]>([])

  function snapshot(): Snapshot {
    return { layers: cloneLayers(layers.value), marquee: marquee.value ? { ...marquee.value } : null }
  }

  function restore(s: Snapshot): void {
    layers.value = s.layers
    marquee.value = s.marquee
  }

  /** Snapshot the current layers and selection before a change. Clears redo. */
  function record(): void {
    past.value.push(snapshot())
    if (past.value.length > MAX_STEPS) past.value.shift()
    future.value = []
  }

  function undo(): boolean {
    const prev = past.value.pop()
    if (!prev) return false
    future.value.push(snapshot())
    restore(prev)
    return true
  }

  function redo(): boolean {
    const next = future.value.pop()
    if (!next) return false
    past.value.push(snapshot())
    restore(next)
    return true
  }

  /** Undo the last `record()` without making it redoable (cancelled gesture). */
  function cancel(): boolean {
    const prev = past.value.pop()
    if (!prev) return false
    restore(prev)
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

  /** Apply `fn` to the bottom layer of every snapshot (the screenshot, once its pixels arrive). */
  function patchBottomLayer(fn: (layer: DrawLayer) => void): void {
    for (const s of [...past.value, ...future.value]) {
      const bottom = s.layers[0]
      if (bottom) fn(bottom)
    }
  }

  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  return { record, undo, redo, cancel, dropLast, reset, patchBottomLayer, canUndo, canRedo }
}
