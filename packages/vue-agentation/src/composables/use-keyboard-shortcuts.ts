// =============================================================================
// Keyboard Shortcuts Composable
// =============================================================================
//
// Global keydown listener wiring toolbar actions to keyboard shortcuts while
// the toolbar is NOT in Draw mode (inside Draw mode, use-draw-keys.ts owns the
// keyboard and swallows every key before this listener sees it).
// Esc closes popups and panels one step at a time and never collapses the
// toolbar; only the close button or Shift+Option+A does.
// Shift+Option+A toggles the toolbar: expands it when collapsed, and closes
// every panel/mode and collapses it in one press while open.
// Letters match on e.code because Option rewrites e.key on macOS.
// Cmd+Z undoes the last annotation deletion.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { DrawShape, DrawTool } from './draw/types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type KeyboardShortcutHandlers = {
  isActive: Ref<boolean>
  /** Draw mode is on: this handler stands aside (use-draw-keys.ts owns the keys). */
  isDrawActive: Ref<boolean>
  /** Draw is armed (tool picked, page still live): only the Draw keys, F, E and Esc apply. */
  isDrawArmed?: Ref<boolean>
  /** Esc while armed: close an open toolbar popover, otherwise disarm. */
  cancelDrawArm?: () => void
  /** Feedback on: hover highlights, click opens the popup. */
  feedbackEnabled: Ref<boolean>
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
  toggleFeedback: () => void
  /** Enter Draw mode with `tool` picked (D: pen; R O L A T: that tool). */
  enterDraw: (tool: DrawTool) => void
  /** Layout mode (Shift+L). */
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
  /** Closes toolbar popovers the shortcut handler itself doesn't track (history,
   *  handoff, more, measure shortcuts, the handoff composer) — called before the
   *  Shift+Option+A collapse chain so nothing is left open behind a collapsed toolbar. */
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
    isDrawActive,
    isDrawArmed,
    cancelDrawArm,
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
    setIsActive,
    toggleFeedback,
    enterDraw,
    toggleDesignMode,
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

  /** R O L A T enter Draw mode with that tool; D with the pen. */
  const DRAW_KEYS: Record<string, DrawTool | DrawShape> = {
    KeyD: 'pen',
    KeyR: 'rect',
    KeyO: 'ellipse',
    KeyL: 'line',
    KeyA: 'arrow',
    KeyT: 'text',
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (isDrawActive.value) return

    const target = e.target as HTMLElement
    const isTyping =
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable

    // -------------------------------------------------------------------------
    // Escape — closes one popup/panel per press (fires even while typing).
    // Never collapses the toolbar.
    // -------------------------------------------------------------------------
    if (e.key === 'Escape') {
      if (isDrawArmed?.value) {
        cancelDrawArm?.()
        return
      }
      if (isDesignMode.value && activeDesignComponent.value) {
        clearActiveDesignComponent()
        return
      }
      if (isDesignMode.value) {
        closeDesignMode()
        return
      }
      if (showSettings.value) {
        setShowSettings(false)
        return
      }
      if (showInspect?.value) {
        toggleInspect()
        return
      }
      if (isMeasurementMode.value) {
        toggleMeasurementMode()
        return
      }
      if (pendingMultiSelectCount.value > 0) {
        clearPendingMultiSelect()
        return
      }
      // A pending annotation popup handles its own Escape; history, handoff
      // and the other toolbar popovers close on outside click.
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
    // Cmd+Z — undo last annotation deletion (only when active and not typing)
    // -------------------------------------------------------------------------
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.code === 'KeyZ') {
      if (!isTyping && isActive.value && lastDeletedAnnotation.value) {
        e.preventDefault()
        undoLastDelete()
      }
      return
    }

    // -------------------------------------------------------------------------
    // Shift+Option+A — open the toolbar, or close every panel/mode and
    // collapse it in one press.
    // -------------------------------------------------------------------------
    if (e.code === 'KeyA' && e.shiftKey && e.altKey && !isTyping && !e.metaKey && !e.ctrlKey) {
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
      if (pendingMultiSelectCount.value > 0) clearPendingMultiSelect()
      if (pendingAnnotation.value) cancelAnnotation()
      setIsActive(false)
      return
    }

    // -------------------------------------------------------------------------
    // Single-key shortcuts — only while the toolbar is open, never while
    // typing or with Cmd/Ctrl/Option held. Shift only combines with L.
    // -------------------------------------------------------------------------
    if (isTyping || e.metaKey || e.ctrlKey || e.altKey || !isActive.value) return

    // Armed: the page is about to freeze, so only the Draw keys, F and E apply.
    if (isDrawArmed?.value && (e.shiftKey || !(DRAW_KEYS[e.code] || e.code === 'KeyF' || e.code === 'KeyE'))) return

    // Shift+L — Layout mode
    if (e.code === 'KeyL' && e.shiftKey) {
      e.preventDefault()
      toggleDesignMode()
      return
    }
    if (e.shiftKey) return

    const drawTool = DRAW_KEYS[e.code]
    if (drawTool) {
      e.preventDefault()
      enterDraw(drawTool)
      return
    }

    switch (e.code) {
      // F — Feedback on/off
      case 'KeyF':
        e.preventDefault()
        toggleFeedback()
        return

      // E — Edit (CSS property panel). toggleInspect closes other modes first.
      case 'KeyE':
        e.preventDefault()
        toggleInspect()
        return

      // I — Inspect element (DevMode-style)
      case 'KeyI':
        e.preventDefault()
        toggleInspectMode()
        return

      // N — Handoff notes
      case 'KeyN':
        e.preventDefault()
        toggleHandoffMode()
        return

      // M — Measure
      case 'KeyM':
        e.preventDefault()
        toggleMeasurementMode()
        return

      // G — guide sub-mode, measurement mode only
      case 'KeyG':
        if (isMeasurementMode.value) {
          e.preventDefault()
          measurementGuideSubMode.value = !measurementGuideSubMode.value
        }
        return

      // P — pause animations: handled in use-hover-passthrough.ts (tap vs hold).

      // H — hide/show markers
      case 'KeyH':
        if (annotationCount.value > 0) {
          e.preventDefault()
          toggleMarkers()
        }
        return

      // C — copy
      case 'KeyC':
        if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
          e.preventDefault()
          copyOutput()
        }
        return

      // X — clear all
      case 'KeyX':
        if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
          e.preventDefault()
          clearAll()
        }
        return

      // S — send (measurement mode's S is taken by the toolbar's shortcuts popover)
      case 'KeyS':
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
