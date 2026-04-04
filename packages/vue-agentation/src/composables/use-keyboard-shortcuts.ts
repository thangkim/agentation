// =============================================================================
// Keyboard Shortcuts Composable
// =============================================================================
//
// Global keydown listener wiring toolbar actions to keyboard shortcuts.
// Escape chain: settings → design mode → draw mode → multi-select → deactivate.
// Cmd+Z undo for last deleted annotation.
// Ported from React source ~lines 3365-3503.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type KeyboardShortcutHandlers = {
  isActive: Ref<boolean>
  isDrawMode: Ref<boolean>
  isDesignMode: Ref<boolean>
  showSettings: Ref<boolean>
  pendingAnnotation: Ref<unknown>
  pendingMultiSelectCount: Ref<number>
  activeDesignComponent: Ref<unknown>
  lastDeletedAnnotation: Ref<unknown>

  deactivate: () => void
  setIsActive: (val: boolean) => void
  setIsDrawMode: (val: boolean) => void
  toggleDesignMode: () => void
  closeDesignMode: () => void
  clearActiveDesignComponent: () => void
  setShowSettings: (val: boolean) => void
  clearPendingMultiSelect: () => void
  undoLastDelete: () => void
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers) {
  const {
    isActive,
    isDrawMode,
    isDesignMode,
    showSettings,
    pendingAnnotation,
    pendingMultiSelectCount,
    activeDesignComponent,
    lastDeletedAnnotation,
    deactivate,
    setIsActive,
    setIsDrawMode,
    toggleDesignMode,
    closeDesignMode,
    clearActiveDesignComponent,
    setShowSettings,
    clearPendingMultiSelect,
    undoLastDelete,
  } = handlers

  function handleKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement
    const isTyping =
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable

    // -------------------------------------------------------------------------
    // Escape — priority chain (always fires, even while typing)
    // -------------------------------------------------------------------------
    if (e.key === 'Escape') {
      // 1. Close settings panel first
      if (showSettings.value) {
        setShowSettings(false)
        return
      }
      // 2. Exit design component selection
      if (isDesignMode.value && activeDesignComponent.value) {
        clearActiveDesignComponent()
        return
      }
      // 3. Exit design mode
      if (isDesignMode.value) {
        closeDesignMode()
        return
      }
      // 4. Exit draw mode
      if (isDrawMode.value) {
        setIsDrawMode(false)
        return
      }
      // 5. Clear pending multi-select
      if (pendingMultiSelectCount.value > 0) {
        clearPendingMultiSelect()
        return
      }
      // 6. Let pending annotation popup handle its own Escape (popup watches this)
      if (pendingAnnotation.value) {
        return
      }
      // 7. Deactivate toolbar
      if (isActive.value) {
        deactivate()
      }
      return
    }

    // -------------------------------------------------------------------------
    // Cmd/Ctrl+Shift+F — toggle feedback mode
    // -------------------------------------------------------------------------
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault()
      if (isActive.value) {
        deactivate()
      } else {
        setIsActive(true)
      }
      return
    }

    // -------------------------------------------------------------------------
    // Cmd+Z — undo last annotation deletion
    // [H3 fix] Only intercept when active and NOT typing in an input field
    // -------------------------------------------------------------------------
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      if (!isTyping && isActive.value && lastDeletedAnnotation.value) {
        e.preventDefault()
        undoLastDelete()
      }
      return
    }

    // -------------------------------------------------------------------------
    // Single-key shortcuts — skip when typing or modifier held
    // -------------------------------------------------------------------------
    if (isTyping || e.metaKey || e.ctrlKey || !isActive.value) return

    // "D" — toggle draw mode
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault()
      if (isDesignMode.value) closeDesignMode()
      setIsDrawMode(!isDrawMode.value)
      return
    }

    // "L" — toggle design/layout mode
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault()
      if (isDrawMode.value) setIsDrawMode(false)
      if (showSettings.value) setShowSettings(false)
      toggleDesignMode()
      return
    }
  }

  onMounted(() => document.addEventListener('keydown', handleKeyDown))
  onUnmounted(() => document.removeEventListener('keydown', handleKeyDown))
}
