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
// Every key below is a default: Settings → Shortcuts rebinds or clears it
// (use-shortcut-bindings.ts). Keys match on e.code because Option rewrites
// e.key on macOS.
// Cmd+Z undoes the last annotation deletion.
//

import { onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { DrawShape, DrawTool } from './draw/types'
import { useShortcutBindings, type ShortcutId } from './use-shortcut-bindings'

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
  cancelAnnotation: () => void
  /** Alt+S — screenshot the pending selection to clipboard + Downloads. */
  captureSelection: () => void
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
    cancelAnnotation,
    captureSelection,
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

  const bindings = useShortcutBindings()

  /** Draw actions that enter Draw mode with that tool. */
  const DRAW_ACTIONS: Partial<Record<ShortcutId, DrawTool | DrawShape>> = {
    pen: 'pen',
    rect: 'rect',
    ellipse: 'ellipse',
    line: 'line',
    arrow: 'arrow',
    text: 'text',
  }

  /** Armed: the page is about to freeze, so only the Draw keys, Feedback and Edit apply. */
  const isArmedAction = (id: ShortcutId) => id in DRAW_ACTIONS || id === 'feedback' || id === 'edit'

  function handleKeyDown(e: KeyboardEvent) {
    if (isDrawActive.value || bindings.recording.value) return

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

    const action = bindings.actionFor(e, 'toolbar')

    // -------------------------------------------------------------------------
    // Everything else — only while the toolbar is open and never while typing.
    // -------------------------------------------------------------------------
    if (isTyping || e.metaKey || e.ctrlKey || !isActive.value) return

    // G — guide sub-mode, measurement mode only (fixed, like the other measure keys)
    if (!action) {
      if (e.code === 'KeyG' && !e.altKey && !e.shiftKey && isMeasurementMode.value) {
        e.preventDefault()
        measurementGuideSubMode.value = !measurementGuideSubMode.value
      }
      return
    }

    if (isDrawArmed?.value && !isArmedAction(action)) return

    const drawTool = DRAW_ACTIONS[action]
    if (drawTool) {
      e.preventDefault()
      enterDraw(drawTool)
      return
    }

    switch (action) {
      case 'layout':
        e.preventDefault()
        toggleDesignMode()
        return

      case 'feedback':
        e.preventDefault()
        toggleFeedback()
        return

      // Edit (CSS property panel). toggleInspect closes other modes first.
      case 'edit':
        e.preventDefault()
        toggleInspect()
        return

      // Inspect element (DevMode-style)
      case 'inspect-element':
        e.preventDefault()
        toggleInspectMode()
        return

      case 'handoff':
        e.preventDefault()
        toggleHandoffMode()
        return

      case 'measure':
        e.preventDefault()
        toggleMeasurementMode()
        return

      // Pause animations: handled in use-hover-passthrough.ts (tap vs hold).

      case 'markers':
        if (annotationCount.value > 0) {
          e.preventDefault()
          toggleMarkers()
        }
        return

      case 'copy':
        if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
          e.preventDefault()
          copyOutput()
        }
        return

      case 'clear':
        if (annotationCount.value > 0 || designPlacementCount.value > 0 || hasRearrangeState.value) {
          e.preventDefault()
          clearAll()
        }
        return
    }
  }

  // Open the toolbar, or close every panel/mode and collapse it in one press.
  function toggleToolbar() {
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
  }

  // Alt+S and the toolbar toggle run in the capture phase on window: the
  // annotation popup's textarea stops keydown propagation, and it holds focus
  // right after a selection, so a bubble-phase listener on document never sees
  // the key until a click moves focus away. Both combos need Alt, so they
  // never collide with typing and are safe to take from inside a field.
  // Matches e.code because Option+S types "ß" and Option+Shift+A "Å" on macOS.
  function handleCaptureKey(e: KeyboardEvent) {
    if (isDrawActive.value || bindings.recording.value) return

    if (bindings.actionFor(e, 'toolbar') === 'toggle-toolbar') {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) toggleToolbar()
      return
    }

    if (e.code !== 'KeyS' || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
    if (!isActive.value) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) captureSelection()
  }

  onMounted(() => {
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keydown', handleCaptureKey, true)
  })
  onUnmounted(() => {
    document.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('keydown', handleCaptureKey, true)
  })
}
