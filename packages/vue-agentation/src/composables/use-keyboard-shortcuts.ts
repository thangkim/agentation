// =============================================================================
// Keyboard Shortcuts Composable
// =============================================================================
//
// Global keydown listener wiring toolbar actions to keyboard shortcuts.
// Escape chain: settings → design mode → draw mode → multi-select → deactivate.
// Shift+Option+B toggles the toolbar the same way: expands it when collapsed,
// and collapses everything (closing panels, exiting modes) when pressed again
// while active. Esc reaches the same end state one step at a time;
// Shift+Option+B does it in a single press.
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
  annotationCount: Ref<number>
  designPlacementCount: Ref<number>
  hasRearrangeState: Ref<boolean>
  sendState: Ref<string>
  hasValidWebhook: Ref<boolean>

  deactivate: () => void
  setIsActive: (val: boolean) => void
  setIsDrawMode: (val: boolean) => void
  toggleDesignMode: () => void
  /** Comprehensive toggle — closes every other mode/popover before entering. */
  toggleDrawMode: () => void
  closeDesignMode: () => void
  clearActiveDesignComponent: () => void
  setShowSettings: (val: boolean) => void
  clearPendingMultiSelect: () => void
  undoLastDelete: () => void
  toggleFreeze: () => void
  toggleMarkers: () => void
  copyOutput: () => void
  clearAll: () => void
  sendToWebhook: () => void
  cancelAnnotation: () => void
  toggleInspect: () => void
  showInspect: Ref<boolean>
  /** Closes toolbar popovers the shortcut handler itself doesn't track (history,
   *  handoff, more, measure shortcuts, the handoff composer) — called before the
   *  Shift+Option+B collapse chain so nothing is left open behind a collapsed toolbar. */
  closeExtraPanels?: () => void
  /** Inspect mode (DevMode-style element inspection, distinct from the inspect panel above). */
  toggleInspectMode: () => void
  /** Handoff mode — note authoring overlay. */
  toggleHandoffMode: () => void
  isMeasurementMode: Ref<boolean>
  toggleMeasurementMode: () => void
  measurementGuideSubMode: Ref<boolean>
  measurementToolMode: Ref<'none' | 'select' | 'guides'>
  setMeasurementToolMode: (mode: 'none' | 'select' | 'guides') => void
  toggleGuideOrientation: () => void
  removeSelectedGuides: () => void
  selectedMeasurementId?: Ref<string | null>
  removeMeasurement?: (id: string) => void
  clearMeasurements: () => void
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
    annotationCount,
    designPlacementCount,
    hasRearrangeState,
    sendState,
    hasValidWebhook,
    deactivate,
    setIsActive,
    setIsDrawMode,
    toggleDesignMode,
    toggleDrawMode,
    closeDesignMode,
    clearActiveDesignComponent,
    setShowSettings,
    clearPendingMultiSelect,
    undoLastDelete,
    toggleMarkers,
    copyOutput,
    clearAll,
    sendToWebhook,
    cancelAnnotation,
    toggleInspect,
    showInspect,
    closeExtraPanels,
    toggleInspectMode,
    toggleHandoffMode,
    isMeasurementMode,
    toggleMeasurementMode,
    measurementGuideSubMode,
    selectedMeasurementId,
    removeMeasurement,
    clearMeasurements,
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
      // 1. Exit design component selection
      if (isDesignMode.value && activeDesignComponent.value) {
        clearActiveDesignComponent()
        return
      }
      // 2. Exit design mode
      if (isDesignMode.value) {
        closeDesignMode()
        return
      }
      // 3. Close settings panel (after design mode — matches React priority)
      if (showSettings.value) {
        setShowSettings(false)
        return
      }
      // 3b. Close inspect panel
      if (showInspect?.value) {
        toggleInspect()
        return
      }
      // 4. Exit measurement mode
      if (isMeasurementMode.value) {
        toggleMeasurementMode()
        return
      }
      // 5. Exit draw mode
      if (isDrawMode.value) {
        setIsDrawMode(false)
        return
      }
      // 5. Clear pending multi-select
      if (pendingMultiSelectCount.value > 0) {
        clearPendingMultiSelect()
        return
      }
      // 6. Let pending annotation popup handle its own Escape (popup watches
      // this) — don't also deactivate here while one is open.
      if (pendingAnnotation.value) {
        return
      }
      // 7. Nothing else was open — deactivate the toolbar (same end state
      // Shift+Option+B reaches in one press).
      if (isActive.value) {
        deactivate()
      }
      return
    }

    // -------------------------------------------------------------------------
    // Backspace/Delete — remove selected measurement (when measurement mode)
    // -------------------------------------------------------------------------
    if ((e.key === 'Backspace' || e.key === 'Delete') && !isTyping && isMeasurementMode.value) {
      if (selectedMeasurementId?.value) {
        e.preventDefault()
        removeMeasurement?.(selectedMeasurementId.value)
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
    // Shift+Option+B — toggle the toolbar: expands it when collapsed; pressed
    // again while active, it closes every panel/mode and collapses it in one
    // press. Matched on e.code because Option rewrites e.key on macOS.
    // -------------------------------------------------------------------------
    if (e.code === 'KeyB' && e.shiftKey && e.altKey && !isTyping && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      if (!isActive.value) {
        setIsActive(true)
        return
      }
      closeExtraPanels?.()
      if (isDesignMode.value) closeDesignMode()
      if (showSettings.value) setShowSettings(false)
      if (showInspect?.value) toggleInspect()
      if (isMeasurementMode.value) toggleMeasurementMode()
      if (isDrawMode.value) setIsDrawMode(false)
      if (pendingMultiSelectCount.value > 0) clearPendingMultiSelect()
      if (pendingAnnotation.value) cancelAnnotation()
      setIsActive(false)
      return
    }

    // -------------------------------------------------------------------------
    // Single-key shortcuts — skip when typing or modifier held
    // -------------------------------------------------------------------------
    if (isTyping || e.metaKey || e.ctrlKey || !isActive.value) return

    // "D" — toggle inspect mode (Figma DevMode-style). toggleInspectMode in
    // Agentation.vue handles closing other mutually-exclusive modes.
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault()
      toggleInspectMode()
      return
    }

    // "N" — toggle handoff mode. Per phase 5 red team [C3], shortcut moved
    // from D (collided with draw mode/devmode) to N ("Note").
    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault()
      toggleHandoffMode()
      return
    }

    // "B" — toggle draw mode (was 'D' historically; moved here so 'D' could
    // be used for DevMode-style inspect to match its toolbar tooltip).
    // toggleDrawMode is the same comprehensive toggle the toolbar's Draw
    // button uses — closes every other mode/popover before entering, so
    // only one mode is ever active at a time (Pause animations excepted).
    if (e.key === 'b' || e.key === 'B') {
      e.preventDefault()
      toggleDrawMode()
      return
    }

    // "L" — toggle design/layout mode. Same comprehensive toggle as the
    // toolbar's Layout button.
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault()
      toggleDesignMode()
      return
    }

    // "E" — toggle the Edit (CSS property) panel. toggleInspect already
    // closes every other mode/popover before opening (see guardedToggleInspect).
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault()
      toggleInspect()
      return
    }

    // "M" — toggle measurement mode. toggleMeasurementMode already closes
    // every other mode/popover before entering.
    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault()
      toggleMeasurementMode()
      return
    }

    // "G" — toggle guide sub-mode (only when measurement mode active)
    if ((e.key === 'g' || e.key === 'G') && isMeasurementMode.value) {
      e.preventDefault()
      measurementGuideSubMode.value = !measurementGuideSubMode.value
      return
    }

    // "P" — tap toggles pause, hold peeks under the shield. Handled in
    // use-hover-passthrough.ts, which needs keyup to tell a tap from a hold.

    // "H" — toggle marker visibility (React 3440-3446)
    if (e.key === 'h' || e.key === 'H') {
      if (annotationCount.value > 0) {
        e.preventDefault()
        toggleMarkers()
      }
      return
    }

    // "C" — copy output (React 3448-3455)
    if (e.key === 'c' || e.key === 'C') {
      if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
        e.preventDefault()
        copyOutput()
      }
      return
    }

    // "X" — clear all (React 3457-3465)
    if (e.key === 'x' || e.key === 'X') {
      if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
        e.preventDefault()
        clearAll()
      }
      return
    }

    // "S" — send annotations (React 3468-3480)
    if (e.key === 's' || e.key === 'S') {
      if (annotationCount.value > 0 && hasValidWebhook.value && sendState.value === 'idle') {
        e.preventDefault()
        sendToWebhook()
      }
      return
    }
  }

  onMounted(() => document.addEventListener('keydown', handleKeyDown))
  onUnmounted(() => document.removeEventListener('keydown', handleKeyDown))
}
