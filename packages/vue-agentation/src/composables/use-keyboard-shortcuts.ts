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
  annotationCount: Ref<number>
  designPlacementCount: Ref<number>
  hasRearrangeState: Ref<boolean>
  sendState: Ref<string>
  hasValidWebhook: Ref<boolean>

  deactivate: () => void
  setIsActive: (val: boolean) => void
  setIsDrawMode: (val: boolean) => void
  toggleDesignMode: () => void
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
    closeDesignMode,
    clearActiveDesignComponent,
    setShowSettings,
    clearPendingMultiSelect,
    undoLastDelete,
    toggleFreeze,
    toggleMarkers,
    copyOutput,
    clearAll,
    sendToWebhook,
    cancelAnnotation,
    toggleInspect,
    showInspect,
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
    if (e.key === 'b' || e.key === 'B') {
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
      if (showInspect?.value) toggleInspect() // close inspect panel before toggling
      if (pendingAnnotation.value) cancelAnnotation()
      toggleDesignMode()
      return
    }

    // "I" — toggle inspect panel
    if (e.key === 'i' || e.key === 'I') {
      e.preventDefault()
      if (showSettings.value) setShowSettings(false) // close settings panel
      if (isDesignMode.value) closeDesignMode() // close design mode
      if (isDrawMode.value) setIsDrawMode(false) // close draw mode
      toggleInspect()
      return
    }

    // "M" — toggle measurement mode
    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault()
      if (isDesignMode.value) closeDesignMode()
      if (isDrawMode.value) setIsDrawMode(false)
      if (showSettings.value) setShowSettings(false)
      if (showInspect?.value) toggleInspect()
      toggleMeasurementMode()
      return
    }

    // "G" — toggle guide sub-mode (only when measurement mode active)
    if ((e.key === 'g' || e.key === 'G') && isMeasurementMode.value) {
      e.preventDefault()
      measurementGuideSubMode.value = !measurementGuideSubMode.value
      return
    }

    // "P" — toggle pause/freeze (React 3418-3422)
    if (e.key === 'p' || e.key === 'P') {
      e.preventDefault()
      toggleFreeze()
      return
    }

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
