import { ref, type Ref } from 'vue'

export type PopoverKey =
  | 'settings'
  | 'history'
  | 'handoff'
  | 'inspect'
  | 'more'
  | 'measure-shortcuts'
  | 'design'
  | 'draw'
  | 'measurement'

export interface UseToolbarPopoversOptions {
  /** showSettings is owned by useOrchestratorActions — pass it in */
  showSettings: Ref<boolean>
  /** Mode closers (no-op when not active) */
  closeDesignMode: () => void
  closeDrawMode: () => void
  exitMeasurementIfActive: () => void
}

/**
 * Owns toolbar popover visibility state and the cross-popover dismissal rule:
 * opening one popover closes all others (and exits any overlay mode).
 *
 * Settings visibility lives in useOrchestratorActions because it drives
 * settings-page exit animations — we just orchestrate it here.
 */
export function useToolbarPopovers(opts: UseToolbarPopoversOptions) {
  const showHistory = ref(false)
  const showHandoff = ref(false)
  const showInspect = ref(false)
  const showMore = ref(false)
  const showMeasureShortcuts = ref(false)

  function closeOtherPopovers(except?: PopoverKey) {
    if (except !== 'settings') opts.showSettings.value = false
    if (except !== 'history') showHistory.value = false
    if (except !== 'handoff') showHandoff.value = false
    if (except !== 'inspect') showInspect.value = false
    if (except !== 'more') showMore.value = false
    if (except !== 'measure-shortcuts') showMeasureShortcuts.value = false
    if (except !== 'design') opts.closeDesignMode()
    if (except !== 'draw') opts.closeDrawMode()
    if (except !== 'measurement') opts.exitMeasurementIfActive()
  }

  function toggleSettings() {
    closeOtherPopovers('settings')
    opts.showSettings.value = !opts.showSettings.value
  }

  function toggleHistory() {
    closeOtherPopovers('history')
    showHistory.value = !showHistory.value
  }

  /**
   * Toggle the handoff notes panel. Unlike `toggleHandoffMode`, this does NOT
   * touch the mode itself — it only opens/closes the dropdown sharing the
   * AgentationPanel shell. The toolbar button's click handler decides which
   * to call based on whether handoff mode is already active (measurement-
   * button pattern).
   */
  function toggleHandoff() {
    closeOtherPopovers('handoff')
    showHandoff.value = !showHandoff.value
  }

  function toggleMore() {
    closeOtherPopovers('more')
    showMore.value = !showMore.value
  }

  function toggleInspect() {
    closeOtherPopovers('inspect')
    showInspect.value = !showInspect.value
  }

  /** Sub-popover of measurement mode — closes peers but keeps measurement alive */
  function toggleMeasureShortcuts() {
    opts.showSettings.value = false
    showHistory.value = false
    showHandoff.value = false
    showInspect.value = false
    showMore.value = false
    showMeasureShortcuts.value = !showMeasureShortcuts.value
  }

  return {
    showHistory,
    showHandoff,
    showInspect,
    showMore,
    showMeasureShortcuts,
    closeOtherPopovers,
    toggleSettings,
    toggleHistory,
    toggleHandoff,
    toggleMore,
    toggleInspect,
    toggleMeasureShortcuts,
  }
}
