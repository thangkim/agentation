// =============================================================================
// useHandoffKeyboard — global keyboard navigation for handoff markers.
//
// Active only while the handoff overlay is mounted AND the composer is closed.
// Inside the composer, AnnotationPopup/PopupShell already own the keymap
// (Cmd+Enter save, Esc cancel, etc.) — we deliberately keep out of its way.
//
// Bindings:
//   ArrowLeft  / ArrowRight    — cycle focus across notes (wrap-around)
//   Enter                      — open the focused note in the composer
//   Delete / Backspace         — delete the focused note (with window.confirm)
//
// Read-only mode skips Delete and routes Enter to "no-op" — the marker has no
// edit affordance. Esc cascade (composer → multi-select → mode-exit) stays
// owned by the existing Agentation.vue handler so we don't double-handle it.
// =============================================================================

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { UseHandoffModeReturn } from './use-handoff-mode'
import { querySelectorDeep } from '../utils/frame-pierce'

export type UseHandoffKeyboardOptions = {
  /** True while handoff overlay is mounted. */
  active: Ref<boolean>
  handoff: UseHandoffModeReturn
  /** When true, suppress edit/delete affordances. */
  readOnly?: Ref<boolean>
}

export function useHandoffKeyboard(options: UseHandoffKeyboardOptions) {
  const { active, handoff, readOnly } = options

  /** Index into handoff.notes — the "focused" marker for keyboard nav. */
  const focusedIndex = ref<number>(-1)

  const focusedNote = computed(() => {
    const idx = focusedIndex.value
    if (idx < 0) return null
    return handoff.notes.value[idx] ?? null
  })

  function focusFirst(): void {
    focusedIndex.value = handoff.notes.value.length > 0 ? 0 : -1
  }

  function focusNext(): void {
    const total = handoff.notes.value.length
    if (total === 0) {
      focusedIndex.value = -1
      return
    }
    const cur = focusedIndex.value
    focusedIndex.value = cur < 0 ? 0 : (cur + 1) % total
    pulseFocused()
  }

  function focusPrev(): void {
    const total = handoff.notes.value.length
    if (total === 0) {
      focusedIndex.value = -1
      return
    }
    const cur = focusedIndex.value
    focusedIndex.value = cur < 0 ? total - 1 : (cur - 1 + total) % total
    pulseFocused()
  }

  // Flash the focused marker so the user can spot it post-keyboard move.
  // Reuses the existing recentlyRedirectedNoteId pulse channel.
  function pulseFocused(): void {
    const note = focusedNote.value
    if (note) handoff.flashNote(note.id)
  }

  // ---------------------------------------------------------------------------
  // Global keydown listener
  // ---------------------------------------------------------------------------

  function isTypingInForm(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false
    const tag = target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
    return target.isContentEditable
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (!active.value) return
    if (handoff.composerOpen.value) return
    if (isTypingInForm(e.target)) return

    switch (e.key) {
      case 'ArrowRight':
        focusNext()
        e.preventDefault()
        break
      case 'ArrowLeft':
        focusPrev()
        e.preventDefault()
        break
      case 'Enter': {
        if (readOnly?.value) return
        const note = focusedNote.value
        if (!note) return
        const el = querySelectorDeep(note.element.cssSelector)
        if (!el) return
        handoff.openComposer(el, note.id)
        e.preventDefault()
        break
      }
      case 'Delete':
      case 'Backspace': {
        if (readOnly?.value) return
        const note = focusedNote.value
        if (!note) return
        // window.confirm is good enough for an internal tool. A proper modal
        // belongs to the panel UX; not in scope here.
        const ok = typeof window !== 'undefined'
          ? window.confirm('Delete this handoff note?')
          : false
        if (!ok) return
        // Adjust focus before delete so the after-state lands on a sensible
        // neighbour, not -1.
        const total = handoff.notes.value.length
        const wasAt = focusedIndex.value
        handoff.deleteNote(note.id)
        const newTotal = total - 1
        focusedIndex.value = newTotal === 0 ? -1 : Math.min(wasAt, newTotal - 1)
        e.preventDefault()
        break
      }
    }
  }

  watch(
    active,
    (isActive) => {
      if (typeof window === 'undefined') return
      if (isActive) {
        window.addEventListener('keydown', handleKeydown)
      } else {
        window.removeEventListener('keydown', handleKeydown)
        focusedIndex.value = -1
      }
    },
    { immediate: true },
  )

  // Keep focusedIndex in range when notes are added/removed externally.
  watch(
    () => handoff.notes.value.length,
    (total) => {
      if (focusedIndex.value >= total) {
        focusedIndex.value = total > 0 ? total - 1 : -1
      }
    },
  )

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleKeydown)
    }
  })

  return {
    focusedIndex,
    focusedNote,
    focusFirst,
    focusNext,
    focusPrev,
  }
}

export type UseHandoffKeyboardReturn = ReturnType<typeof useHandoffKeyboard>
