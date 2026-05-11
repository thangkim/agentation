// =============================================================================
// Toolbar Pinning Composable
// =============================================================================
//
// Manages which toolbar items are pinned (visible) vs hidden (in "More" menu).
// Persists pin state to localStorage. Computes expanded toolbar width dynamically
// based on visible item count — keeps CSS width transition smooth.
//

import { ref, computed, watch, onMounted } from 'vue'

// ---------------------------------------------------------------------------
// Item registry — defines all configurable toolbar items
// ---------------------------------------------------------------------------

export type ToolbarItemId =
  | 'inspect'
  | 'freeze'
  | 'design'
  | 'measurement'
  | 'devmode'
  | 'handoff'
  | 'markers'
  | 'copy'
  | 'history'
  | 'clear'
  | 'settings'

export type ToolbarItemDef = {
  id: ToolbarItemId
  label: string
  shortcut: string
  defaultPinned: boolean
}

/** Ordered list — determines both toolbar and popover item order */
export const TOOLBAR_ITEMS: ToolbarItemDef[] = [
  { id: 'inspect',     label: 'Inspect',          shortcut: 'I', defaultPinned: true },
  { id: 'freeze',      label: 'Pause animations', shortcut: 'P', defaultPinned: false },
  { id: 'design',      label: 'Layout mode',      shortcut: 'L', defaultPinned: true },
  { id: 'measurement', label: 'Measure',           shortcut: 'M', defaultPinned: false },
  { id: 'devmode',     label: 'Inspect element',   shortcut: 'D', defaultPinned: false },
  { id: 'handoff',     label: 'Handoff notes',     shortcut: 'N', defaultPinned: true },
  { id: 'markers',     label: 'Show/hide markers', shortcut: 'H', defaultPinned: false },
  { id: 'copy',        label: 'Copy feedback',     shortcut: 'C', defaultPinned: true },
  { id: 'history',     label: 'Annotation history', shortcut: '',  defaultPinned: true },
  { id: 'clear',       label: 'Clear all',         shortcut: 'X', defaultPinned: true },
  { id: 'settings',    label: 'Settings',          shortcut: '',  defaultPinned: true },
]

// ---------------------------------------------------------------------------
// Constants for width calculation
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'agentation-toolbar-pinned'
const BUTTON_SIZE = 34    // px — .controlButton width/height
const GAP = 6             // px — .controlsContent gap (0.375rem)
const PADDING = 12        // px — .expanded padding (0.375rem × 2)
const DIVIDER_WIDTH = 1   // px — .divider width

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

function loadPinnedIds(): ToolbarItemId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return TOOLBAR_ITEMS.filter(i => i.defaultPinned).map(i => i.id)
    const parsed = JSON.parse(raw) as string[]
    // Validate IDs — filter out stale entries
    const validIds = new Set(TOOLBAR_ITEMS.map(i => i.id))
    return parsed.filter(id => validIds.has(id as ToolbarItemId)) as ToolbarItemId[]
  } catch {
    return TOOLBAR_ITEMS.filter(i => i.defaultPinned).map(i => i.id)
  }
}

function savePinnedIds(ids: ToolbarItemId[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // localStorage may be full or disabled
  }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useToolbarPinning() {
  const pinnedIds = ref<ToolbarItemId[]>(loadPinnedIds())

  let mounted = false
  onMounted(() => { mounted = true })

  watch(pinnedIds, (val) => {
    if (!mounted) return
    savePinnedIds(val)
  }, { deep: true })

  function isPinned(id: ToolbarItemId): boolean {
    return pinnedIds.value.includes(id)
  }

  function togglePin(id: ToolbarItemId): void {
    const idx = pinnedIds.value.indexOf(id)
    if (idx >= 0) {
      pinnedIds.value = pinnedIds.value.filter(i => i !== id)
    } else {
      // Insert in registry order to keep toolbar layout stable
      const registryOrder = TOOLBAR_ITEMS.map(i => i.id)
      const newIds = [...pinnedIds.value, id]
      newIds.sort((a, b) => registryOrder.indexOf(a) - registryOrder.indexOf(b))
      pinnedIds.value = newIds
    }
  }

  /**
   * Compute expanded toolbar width in pixels.
   * Accounts for: pinned buttons + More button + divider + Close button + Send button (conditional).
   *
   * @param hiddenIds Item ids whose buttons are *rendered hidden* (e.g.
   * dev-only buttons in feedbackMode). They stay in `pinnedIds` for user
   * settings but should NOT reserve toolbar width.
   */
  function computeExpandedWidth(hiddenIds: ReadonlySet<ToolbarItemId> = new Set()): number {
    const visibleCount = pinnedIds.value.filter((id) => !hiddenIds.has(id)).length
    const buttonCount = visibleCount + 1 + 1 // + more + close
    const totalButtonWidth = buttonCount * BUTTON_SIZE
    const totalGaps = (buttonCount - 1 + 1) * GAP // +1 gap for divider child
    return PADDING + totalButtonWidth + DIVIDER_WIDTH + totalGaps
  }

  const expandedWidth = computed(() => computeExpandedWidth())

  return {
    pinnedIds,
    isPinned,
    togglePin,
    expandedWidth,
    computeExpandedWidth,
    items: TOOLBAR_ITEMS,
  }
}
