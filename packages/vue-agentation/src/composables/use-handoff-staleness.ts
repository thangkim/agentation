// =============================================================================
// useHandoffStaleness — flag notes whose target element no longer resolves.
//
// Notes are persisted with a cssSelector pointing at their target element.
// Routes change, conditional renders mount/unmount, components rename their
// roots — any of these can detach the element a note was anchored to. Without
// detection, the marker just hides (because tracking returns no rect) but the
// note silently lingers, which makes the panel count misleading.
//
// This composable watches the DOM with a single MutationObserver, debounces
// re-checks to ~150ms (mutation storms during big route swaps are common),
// and exposes a reactive Set of stale note ids the overlay/panel can render
// against. If the element returns (same selector path resolves again), the
// flag clears automatically — no manual reconciliation needed.
//
// Heuristic, not a guarantee: cssSelector is derived once at capture time and
// can go stale even when the *logical* element still exists (e.g. ancestor
// re-keyed). For phase 9 the "marker greys out" UX is forgiving — if the user
// re-anchors the note, the selector refreshes.
// =============================================================================

import { onBeforeUnmount, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { HandoffNote } from '../handoff/types'
import { querySelectorDeep } from '../utils/frame-pierce'

const DEBOUNCE_MS = 150

export type UseHandoffStalenessOptions = {
  notes: Ref<readonly HandoffNote[]>
  /** Gate the observer — only run while handoff overlay is active to keep
   *  MutationObserver cost off pages that don't use the feature. */
  active: Ref<boolean>
}

export function useHandoffStaleness(options: UseHandoffStalenessOptions) {
  const { notes, active } = options

  /** Set of note ids whose cssSelector no longer resolves to a DOM element. */
  const staleIds = ref<Set<string>>(new Set())

  function isStale(id: string): boolean {
    return staleIds.value.has(id)
  }

  function recheck(): void {
    if (typeof document === 'undefined') return
    const next = new Set<string>()
    for (const note of notes.value) {
      const sel = note.element.cssSelector
      if (!sel) continue
      let found: Element | null = null
      try {
        found = querySelectorDeep(sel)
      } catch {
        // Invalid selector — treat as stale so it shows in greyed state.
        next.add(note.id)
        continue
      }
      if (!found) next.add(note.id)
    }
    // Avoid reassigning the ref when nothing changed — the rendered overlay
    // would re-evaluate every dependent computed otherwise.
    if (!setsEqual(staleIds.value, next)) staleIds.value = next
  }

  // ---------------------------------------------------------------------------
  // Observer lifecycle — start/stop tied to `active` so we don't burn CPU on
  // pages where the user never opens handoff.
  // ---------------------------------------------------------------------------

  let observer: MutationObserver | null = null
  let debounceTimer: number | null = null

  function scheduleRecheck(): void {
    if (debounceTimer !== null) return
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null
      recheck()
    }, DEBOUNCE_MS)
  }

  function start(): void {
    if (observer || typeof window === 'undefined') return
    observer = new MutationObserver(scheduleRecheck)
    observer.observe(document.body, { subtree: true, childList: true })
    // Initial pass so existing stale notes are flagged immediately on mount.
    recheck()
  }

  function stop(): void {
    observer?.disconnect()
    observer = null
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer)
      debounceTimer = null
    }
  }

  watch(
    active,
    (isActive) => {
      if (isActive) start()
      else stop()
    },
    { immediate: true },
  )

  // Recheck when the note list itself changes (add/remove) — observer fires
  // on DOM mutation, but adding a new note doesn't necessarily mutate the
  // DOM, so we need this independent trigger.
  watch(
    () => notes.value.map((n) => n.id).join('|'),
    () => {
      if (active.value) recheck()
    },
  )

  onBeforeUnmount(stop)

  return {
    staleIds,
    isStale,
    recheck,
  }
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const v of a) if (!b.has(v)) return false
  return true
}

export type UseHandoffStalenessReturn = ReturnType<typeof useHandoffStaleness>
