import { ref, type Ref } from 'vue'

export type PopoverKey =
  | 'settings'
  | 'history'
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
  const showInspect = ref(false)
  const showMore = ref(false)
  const showMeasureShortcuts = ref(false)

  function closeOtherPopovers(except?: PopoverKey) {
    if (except !== 'settings') opts.showSettings.value = false
    if (except !== 'history') showHistory.value = false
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
    showInspect.value = false
    showMore.value = false
    showMeasureShortcuts.value = !showMeasureShortcuts.value
  }

  return {
    showHistory,
    showInspect,
    showMore,
    showMeasureShortcuts,
    closeOtherPopovers,
    toggleSettings,
    toggleHistory,
    toggleMore,
    toggleInspect,
    toggleMeasureShortcuts,
  }
}
