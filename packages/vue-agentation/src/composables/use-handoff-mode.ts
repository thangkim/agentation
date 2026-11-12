// =============================================================================
// useHandoffMode — lifecycle owner for the handoff overlay.
//
// Owns the "what is the overlay rendering right now" state:
//   - selectedElement: which DOM node the composer is anchored to
//   - elementContext: HandoffElementContext for that node (async)
//   - composerOpen: whether the AnnotationPopup-shape composer is visible
//   - editingNoteId: when set, composer edits an existing note instead of
//     creating a new one
//
// Persistence is delegated to useHandoffDraft. This composable is a thin
// orchestration layer that wires user intent (right-click → open, save →
// persist, marker click → edit) to draft mutations.
// =============================================================================

import { getCurrentInstance, onBeforeUnmount, ref, computed, shallowRef } from 'vue'
import type { Ref } from 'vue'
import type {
  HandoffElementContext,
  HandoffNote,
  HandoffSection,
} from '../handoff/types'
import { getElementContext } from '../handoff/element-context'
import { getTopRect, querySelectorDeep } from '../utils/frame-pierce'
import type { UseHandoffDraftReturn } from './use-handoff-draft'

export type UseHandoffModeOptions = {
  /** True while the toolbar is in 'handoff' mode. Used to gate auto-close logic. */
  isHandoffMode: Ref<boolean>
  /** Draft store — receives note CRUD. */
  draft: UseHandoffDraftReturn
  /** Optional read source. Prod read-only uses sidecar notes instead of draft notes. */
  notes?: Readonly<Ref<HandoffNote[]>>
}

export function useHandoffMode(options: UseHandoffModeOptions) {
  const { draft } = options
  const notes = options.notes ?? draft.notes

  // ---------------------------------------------------------------------------
  // Sub-mode — separate from "is handoff toggled on" (that's `isHandoffMode`).
  //
  //   'compose' — designer actively annotating. Marker stays minimal on hover
  //               (no rich card), so it doesn't cover nearby elements the
  //               designer may want to annotate next.
  //   'read'    — engineer browsing. Hovering a marker reveals the rich
  //               HandoffReadCard summarising the note.
  //
  // Default 'read' — the rich read card is more useful than the original
  // plan's "compose-by-default" argument anticipated: designers re-read their
  // own notes mid-session ("did I already note this?", "what did I say about
  // the spacing?") and the small marker tooltip is too thin for that. The
  // marker clustering / "card covers neighbour" concern is real but rare, and
  // best solved with smarter placement rather than hiding the card globally.
  // Prod read-only consumers force 'read' via HandoffOverlay's `readOnly` prop
  // either way. Not coupled to feedbackMode — see plan H10 dismissal.
  // ---------------------------------------------------------------------------

  const handoffSubMode = ref<'compose' | 'read'>('read')

  function setHandoffSubMode(next: 'compose' | 'read'): void {
    handoffSubMode.value = next
  }

  // ---------------------------------------------------------------------------
  // Composer anchor + context
  // ---------------------------------------------------------------------------

  /** shallowRef — element identity, not a deep-reactive DOM node. */
  const selectedElement = shallowRef<HTMLElement | null>(null)
  /** Set when the composer was re-anchored via a breadcrumb chip click —
   *  used to force the current chip label inside the composer's breadcrumb. */
  const composerForcedName = ref<string | null>(null)
  const elementContext = ref<HandoffElementContext | null>(null)
  const composerOpen = ref(false)
  const editingNoteId = ref<string | null>(null)
  /**
   * Note id flashed when a redirect happened — e.g. user left-clicked an
   * element that already had a note, so we opened that note for editing
   * instead of creating a duplicate. Cleared after a short pulse so the
   * marker can briefly highlight itself.
   */
  const recentlyRedirectedNoteId = ref<string | null>(null)

  /**
   * Find an existing note targeting the same DOM element as `el`. Matches by
   * resolving the stored cssSelector and comparing element identity — robust
   * across re-renders that change cached HTMLElement references.
   *
   * Returns the matching note id or null.
   */
  function findNoteForElement(el: HTMLElement): string | null {
    for (const note of notes.value) {
      const sel = note.element.cssSelector
      if (!sel) continue
      let match: Element | null = null
      try {
        match = querySelectorDeep(sel)
      } catch {
        // Invalid selector — skip rather than throw.
        continue
      }
      if (match === el) return note.id
    }
    return null
  }

  // Generation counter — every openComposer call bumps this and captures its
  // local copy. After the async getElementContext resolves we compare; if it
  // doesn't match, a newer call has superseded us and we abandon the result.
  // More robust than comparing element identity (which can wedge if a call
  // returns early — subsequent clicks comparing against a stale element ref
  // would all silently discard themselves).
  let generation = 0

  /** True when an edit is in progress; controls whether save creates or updates. */
  const isEditing = computed(() => editingNoteId.value !== null)

  /** Note being edited (if any). */
  const editingNote = computed<HandoffNote | null>(() => {
    if (!editingNoteId.value) return null
    return notes.value.find((n) => n.id === editingNoteId.value) ?? null
  })

  // ---------------------------------------------------------------------------
  // Open / close composer
  // ---------------------------------------------------------------------------

  async function openComposer(el: HTMLElement, existingId?: string): Promise<void> {
    const myGeneration = ++generation

    // One-note-per-element rule: if the caller didn't explicitly target an
    // existing note and the clicked element already has one, redirect to
    // edit it instead of creating a duplicate. Flash the existing marker
    // briefly so the redirect is visible.
    let resolvedExistingId = existingId ?? null
    if (!resolvedExistingId) {
      const existingForElement = findNoteForElement(el)
      if (existingForElement) {
        resolvedExistingId = existingForElement
        recentlyRedirectedNoteId.value = existingForElement
        setTimeout(() => {
          if (recentlyRedirectedNoteId.value === existingForElement) {
            recentlyRedirectedNoteId.value = null
          }
        }, 900)
      }
    }

    selectedElement.value = el
    editingNoteId.value = resolvedExistingId
    elementContext.value = null
    composerOpen.value = false
    composerForcedName.value = null

    let ctx: HandoffElementContext
    try {
      ctx = await getElementContext(el, {
        includeTextContent: draft.preferences.includeTextContent,
      })
    } catch (err) {
      // Never let a context-fetch failure leave selection state wedged —
      // before, a thrown error here meant `composerOpen` stayed false but
      // `selectedElement`/`editingNoteId` stayed set, blocking every
      // subsequent click from re-opening the composer until the overlay
      // remounted (which is exactly what mode-toggling does).
      if (myGeneration === generation) {
        selectedElement.value = null
        editingNoteId.value = null
      }
      // Surface the failure so it's not silently swallowed.
      console.error('[handoff] getElementContext failed:', err)
      return
    }

    // Discard if a newer openComposer call superseded us during the await.
    if (myGeneration !== generation) return

    elementContext.value = ctx
    composerOpen.value = true
  }

  function closeComposer(): void {
    composerOpen.value = false
    elementContext.value = null
    selectedElement.value = null
    editingNoteId.value = null
    composerForcedName.value = null
    // Bump generation so any in-flight openComposer awaits are discarded
    // rather than racing the close.
    generation++
  }

  /**
   * Re-anchor an open composer onto a new element — used by the breadcrumb
   * chips inside the composer popup. Re-resolves the element context for the
   * new target so the spec card + sections snapshot reflect the chosen
   * ancestor. Does NOT trigger the one-note-per-element redirect (caller is
   * mid-authoring) and does NOT reset composer draft state.
   *
   * No-op when editing an existing note — re-anchoring a saved note would
   * invalidate cssSelector + box-model snapshots tied to it.
   */
  async function retargetComposer(
    newEl: HTMLElement,
    forcedName?: string,
  ): Promise<void> {
    if (editingNoteId.value) return
    const myGeneration = ++generation
    // Update selectedElement + forced name immediately so the position
    // (anchored to selectedElement.value) starts animating now. Keep
    // elementContext non-null during the async fetch — nulling it would
    // unmount the popup (v-if guard) and replay the entrance animation
    // on re-mount instead of sliding smoothly to the new rect.
    selectedElement.value = newEl
    composerForcedName.value = forcedName ?? null

    let ctx: HandoffElementContext
    try {
      ctx = await getElementContext(newEl, {
        includeTextContent: draft.preferences.includeTextContent,
      })
    } catch (err) {
      console.error('[handoff] retargetComposer failed:', err)
      return
    }

    // Discard if a newer call superseded us during the await.
    if (myGeneration !== generation) return
    elementContext.value = ctx
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  function rectAnchor(el: HTMLElement): { x: number; y: number } {
    const r = getTopRect(el)
    if (typeof window === 'undefined') return { x: 0, y: 0 }
    // Marker drops at element's top-right; x stored as % of viewport width.
    const xPx = r.left + r.width
    const x = (xPx / window.innerWidth) * 100
    const y = r.top + window.scrollY
    return { x, y }
  }

  /**
   * Save the composer payload — creates a new note when `editingNoteId` is null,
   * otherwise replaces the sections on the existing note.
   *
   * Returns the resulting note (or null when there's no element + context).
   */
  function saveNote(sections: HandoffSection[]): HandoffNote | null {
    if (!selectedElement.value || !elementContext.value) return null

    if (editingNoteId.value) {
      const updated = draft.updateNote(editingNoteId.value, { sections })
      closeComposer()
      return updated
    }

    const { x, y } = rectAnchor(selectedElement.value)
    const note = draft.addNote({
      x,
      y,
      element: elementContext.value,
      sections,
    })
    closeComposer()
    return note
  }

  function deleteNote(id: string): void {
    draft.removeNote(id)
    if (editingNoteId.value === id) closeComposer()
  }

  // SPA navigation: close the composer when the route changes so it doesn't
  // stay anchored to a now-detached DOM element. useHandoffDraft fires this
  // event after re-keying its draft to the new pathname.
  if (typeof window !== 'undefined') {
    const onRouteChange = () => {
      if (composerOpen.value || selectedElement.value) closeComposer()
    }
    window.addEventListener('agentation:routechange', onRouteChange)
    window.addEventListener('popstate', onRouteChange)
    if (getCurrentInstance()) {
      onBeforeUnmount(() => {
        window.removeEventListener('agentation:routechange', onRouteChange)
        window.removeEventListener('popstate', onRouteChange)
      })
    }
  }

  /**
   * Pulse the marker/connector tied to `id` for ~900ms. Reuses the
   * `recentlyRedirectedNoteId` channel that the composer-redirect path
   * already uses — the panel's jump-to-element action drives this directly.
   */
  function flashNote(id: string, ms = 900): void {
    recentlyRedirectedNoteId.value = id
    setTimeout(() => {
      if (recentlyRedirectedNoteId.value === id) {
        recentlyRedirectedNoteId.value = null
      }
    }, ms)
  }

  return {
    selectedElement,
    elementContext,
    composerForcedName,
    composerOpen,
    editingNoteId,
    isEditing,
    editingNote,
    notes,
    preferences: draft.preferences,
    recentlyRedirectedNoteId,
    handoffSubMode,
    setHandoffSubMode,
    openComposer,
    closeComposer,
    retargetComposer,
    saveNote,
    deleteNote,
    flashNote,
  }
}

export type UseHandoffModeReturn = ReturnType<typeof useHandoffMode>
