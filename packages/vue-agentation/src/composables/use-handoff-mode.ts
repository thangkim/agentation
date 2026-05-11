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

import { ref, computed, shallowRef } from 'vue'
import type { Ref } from 'vue'
import type {
  HandoffElementContext,
  HandoffNote,
  HandoffSection,
} from '../handoff/types'
import { getElementContext } from '../handoff/element-context'
import type { UseHandoffDraftReturn } from './use-handoff-draft'

export type UseHandoffModeOptions = {
  /** True while the toolbar is in 'handoff' mode. Used to gate auto-close logic. */
  isHandoffMode: Ref<boolean>
  /** Draft store — receives note CRUD. */
  draft: UseHandoffDraftReturn
}

export function useHandoffMode(options: UseHandoffModeOptions) {
  const { draft } = options

  // ---------------------------------------------------------------------------
  // Composer anchor + context
  // ---------------------------------------------------------------------------

  /** shallowRef — element identity, not a deep-reactive DOM node. */
  const selectedElement = shallowRef<HTMLElement | null>(null)
  const elementContext = ref<HandoffElementContext | null>(null)
  const composerOpen = ref(false)
  const editingNoteId = ref<string | null>(null)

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
    return draft.notes.value.find((n) => n.id === editingNoteId.value) ?? null
  })

  // ---------------------------------------------------------------------------
  // Open / close composer
  // ---------------------------------------------------------------------------

  async function openComposer(el: HTMLElement, existingId?: string): Promise<void> {
    const myGeneration = ++generation
    selectedElement.value = el
    editingNoteId.value = existingId ?? null
    elementContext.value = null
    composerOpen.value = false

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
    // Bump generation so any in-flight openComposer awaits are discarded
    // rather than racing the close.
    generation++
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  function rectAnchor(el: HTMLElement): { x: number; y: number } {
    const r = el.getBoundingClientRect()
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

  return {
    selectedElement,
    elementContext,
    composerOpen,
    editingNoteId,
    isEditing,
    editingNote,
    notes: draft.notes,
    preferences: draft.preferences,
    openComposer,
    closeComposer,
    saveNote,
    deleteNote,
  }
}

export type UseHandoffModeReturn = ReturnType<typeof useHandoffMode>
