// =============================================================================
// useHandoffElementTracking — keep handoff markers + connectors glued to their
// target elements through scroll, resize, and DOM mutation.
//
// Each note's primary `element.cssSelector` is resolved to a live HTMLElement
// once, then re-resolved when it drops out of the DOM. The element ref is fed
// into the RAF registry exported by `use-live-element-tracking`, which calls
// our callback whenever the rect changes (or becomes null when the element
// disappears).
//
// Exposes a reactive `Map<noteId, Rect | null>` so consumers can:
//   - place a marker at the element's top-right corner
//   - draw a connector to the element's edge
//   - grey out / hide the marker + connector when rect is null
// =============================================================================

import { reactive, watch, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { HandoffNote } from '../handoff/types'
import type { Rect } from '../measurement/types'
import { register } from '../measurement/composables/use-live-element-tracking'
import { isInPage, querySelectorDeep } from '../utils/frame-pierce'

export type UseHandoffElementTrackingOptions = {
  notes: Ref<readonly HandoffNote[]>
  /** Only run the RAF subscriptions while handoff mode is active. */
  enabled: Ref<boolean>
}

export function useHandoffElementTracking(options: UseHandoffElementTrackingOptions) {
  const { notes, enabled } = options

  /** Per-note live rect; null when the element is no longer in the DOM. */
  const rects = reactive(new Map<string, Rect | null>())

  /** Cached element resolutions — avoids re-querying the selector every frame. */
  const elementCache = new Map<string, HTMLElement | null>()

  /** Active RAF registrations keyed by note id. */
  const unsubs = new Map<string, () => void>()

  function resolveElement(note: HandoffNote): HTMLElement | null {
    const cached = elementCache.get(note.id)
    if (cached && isInPage(cached)) return cached

    try {
      const el = querySelectorDeep(note.element.cssSelector)
      elementCache.set(note.id, el)
      return el
    } catch {
      elementCache.set(note.id, null)
      return null
    }
  }

  function subscribe(note: HandoffNote): void {
    if (unsubs.has(note.id)) return
    const unsub = register(
      `handoff-note-${note.id}`,
      () => resolveElement(note),
      (rect) => {
        rects.set(note.id, rect)
        if (rect === null) {
          // Element dropped out — drop the cache so the next tick re-queries.
          elementCache.delete(note.id)
        }
      },
    )
    unsubs.set(note.id, unsub)
  }

  function unsubscribe(noteId: string): void {
    const unsub = unsubs.get(noteId)
    if (unsub) unsub()
    unsubs.delete(noteId)
    rects.delete(noteId)
    elementCache.delete(noteId)
  }

  function clearAll(): void {
    for (const unsub of unsubs.values()) unsub()
    unsubs.clear()
    rects.clear()
    elementCache.clear()
  }

  // ---------------------------------------------------------------------------
  // Sync subscriptions to current notes list whenever enabled.
  // ---------------------------------------------------------------------------

  // Deep watch is required because `useHandoffDraft` mutates `notes.value` in
  // place (Array.push / splice). A shallow ref watcher wouldn't fire on those
  // mutations, leaving freshly added notes without an RAF subscription until
  // the user re-toggled handoff mode. Body is idempotent (subscribe() is a
  // no-op for already-subscribed notes) so extra fires on section edits are
  // cheap.
  watch(
    [enabled, notes],
    ([on, list]) => {
      if (!on) {
        clearAll()
        return
      }
      const liveIds = new Set(list.map((n) => n.id))
      for (const id of unsubs.keys()) {
        if (!liveIds.has(id)) unsubscribe(id)
      }
      for (const note of list) subscribe(note)
    },
    { immediate: true, deep: true },
  )

  onUnmounted(clearAll)

  return {
    rects,
  }
}

export type UseHandoffElementTrackingReturn = ReturnType<typeof useHandoffElementTracking>
