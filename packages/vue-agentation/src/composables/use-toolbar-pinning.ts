// =============================================================================
// Toolbar items — order and visibility
// =============================================================================
//
// Holds which toolbar items are shown and in what order (Settings → Toolbar
// items). State is shared by every caller on the page (the toolbar and the
// settings list read and write the same refs) and persisted to localStorage.
// Settings and Close are not items: they are always shown, at the end.
//
// Also exports the width constants the toolbar uses to size its expanded
// pill from the buttons it renders, so the CSS width transition stays smooth.
//

import { ref, computed, type Ref } from 'vue'

// ---------------------------------------------------------------------------
// Item registry
// ---------------------------------------------------------------------------

export type ToolbarItemId =
  | 'feedback'
  | 'edit'
  | 'draw'
  | 'shapes'
  | 'text'
  | 'send'
  | 'markers'
  | 'clear'
  | 'layout'
  | 'freeze'
  | 'measure'
  | 'handoff'
  | 'inspect-element'
  | 'history'

export type ToolbarItemDef = {
  id: ToolbarItemId
  label: string
  shortcut: string
  defaultShown: boolean
  /** Split buttons (main part + ▾) are wider than a plain button. */
  split?: boolean
}

/** Default order. Items not shown by default sit after Clear all. */
export const TOOLBAR_ITEMS: readonly ToolbarItemDef[] = [
  { id: 'feedback',        label: 'Feedback',         shortcut: 'F',       defaultShown: true },
  { id: 'edit',            label: 'Edit',             shortcut: 'E',       defaultShown: true },
  { id: 'draw',            label: 'Draw',             shortcut: 'D',       defaultShown: true },
  { id: 'shapes',          label: 'Shapes',           shortcut: 'R O L A', defaultShown: true, split: true },
  { id: 'text',            label: 'Text',             shortcut: 'T',       defaultShown: true },
  { id: 'send',            label: 'Send / Copy',      shortcut: 'S / C',   defaultShown: true, split: true },
  { id: 'markers',         label: 'Hide markers',     shortcut: 'H',       defaultShown: true },
  { id: 'clear',           label: 'Clear all',        shortcut: 'X',       defaultShown: true },
  { id: 'layout',          label: 'Layout',           shortcut: '⇧L',      defaultShown: false },
  { id: 'freeze',          label: 'Pause animations', shortcut: 'P',       defaultShown: false },
  { id: 'measure',         label: 'Measure',          shortcut: 'M',       defaultShown: false },
  { id: 'handoff',         label: 'Handoff notes',    shortcut: 'N',       defaultShown: false },
  { id: 'inspect-element', label: 'Inspect element',  shortcut: 'I',       defaultShown: false },
  { id: 'history',         label: 'History',          shortcut: '',        defaultShown: false },
]

const ITEM_BY_ID = new Map(TOOLBAR_ITEMS.map((i) => [i.id, i]))

// ---------------------------------------------------------------------------
// Width constants — must match AgentationToolbar.vue's CSS
// ---------------------------------------------------------------------------

/** .control-button width */
export const BUTTON_WIDTH = 34
/** .split-button: 34px main part + 14px chevron */
export const SPLIT_WIDTH = 48
/** .split-button.send-cta: the labelled "Add to chat" button, 90px main part + 22px chevron */
export const SEND_CTA_WIDTH = 112
/** .split-button.send-cta[data-target="copy"]: the labelled "Copy" button, 64px main part + 22px chevron */
export const COPY_CTA_WIDTH = 86
/** .ag-toolbar-controls gap (0.375rem) */
const GAP = 6
/** .expanded padding (0.375rem × 2) */
const PADDING = 12
/** .divider: 1px wide + 0.125rem margin each side */
const DIVIDER_WIDTH = 5

/**
 * Width of an expanded toolbar whose controls row holds `widths` (one entry
 * per flex child, divider included), joined by the row gap.
 */
export function computeToolbarWidth(widths: readonly number[]): number {
  if (widths.length === 0) return PADDING
  const sum = widths.reduce((a, b) => a + b, 0)
  return PADDING + sum + (widths.length - 1) * GAP
}

/** Trailing children every toolbar has: Settings, divider, Close. */
export const TRAILING_WIDTHS = [BUTTON_WIDTH, DIVIDER_WIDTH, BUTTON_WIDTH] as const

// ---------------------------------------------------------------------------
// Pure state helpers (unit-tested)
// ---------------------------------------------------------------------------

export type ToolbarItemsState = {
  /** Every item id, in the user's order. */
  order: ToolbarItemId[]
  /** Ids of shown items. */
  shown: ToolbarItemId[]
}

export function defaultItemsState(): ToolbarItemsState {
  return {
    order: TOOLBAR_ITEMS.map((i) => i.id),
    shown: TOOLBAR_ITEMS.filter((i) => i.defaultShown).map((i) => i.id),
  }
}

/**
 * Parses stored state. Unknown ids are dropped; items added since the state
 * was saved are inserted after the item that precedes them in the registry,
 * with their default visibility.
 */
export function parseItemsState(raw: string | null): ToolbarItemsState {
  if (!raw) return defaultItemsState()
  try {
    const saved = JSON.parse(raw) as Partial<ToolbarItemsState>
    if (!Array.isArray(saved.order) || !Array.isArray(saved.shown)) return defaultItemsState()
    const order = [...new Set(saved.order)].filter((id): id is ToolbarItemId => ITEM_BY_ID.has(id))
    const known = new Set(order)
    const shown = saved.shown.filter((id): id is ToolbarItemId => known.has(id))
    TOOLBAR_ITEMS.forEach((item, registryIndex) => {
      if (known.has(item.id)) return
      const prev = TOOLBAR_ITEMS.slice(0, registryIndex).reverse().find((p) => order.includes(p.id))
      order.splice(prev ? order.indexOf(prev.id) + 1 : 0, 0, item.id)
      if (item.defaultShown) shown.push(item.id)
    })
    return { order, shown }
  } catch {
    return defaultItemsState()
  }
}

/** Returns a new order with `id` moved to `toIndex` (clamped). */
export function moveItem(order: readonly ToolbarItemId[], id: ToolbarItemId, toIndex: number): ToolbarItemId[] {
  const from = order.indexOf(id)
  if (from < 0) return [...order]
  const next = order.filter((i) => i !== id)
  next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, id)
  return next
}

// ---------------------------------------------------------------------------
// Shared state + persistence
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'agentation-toolbar-items'
// The old "More" menu's key ('agentation-toolbar-pinned') is ignored: its ids
// and defaults predate this list, so everyone starts from the new defaults.

let shared: Ref<ToolbarItemsState> | null = null

function loadState(): ToolbarItemsState {
  try {
    return parseItemsState(localStorage.getItem(STORAGE_KEY))
  } catch {
    return defaultItemsState()
  }
}

function saveState(state: ToolbarItemsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // localStorage may be full or disabled
  }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useToolbarPinning() {
  if (!shared) shared = ref(loadState())
  const state = shared

  function commit(next: ToolbarItemsState): void {
    state.value = next
    saveState(next)
  }

  function isShown(id: ToolbarItemId): boolean {
    return state.value.shown.includes(id)
  }

  function setShown(id: ToolbarItemId, show: boolean): void {
    if (isShown(id) === show) return
    const shown = show ? [...state.value.shown, id] : state.value.shown.filter((i) => i !== id)
    commit({ ...state.value, shown })
  }

  function move(id: ToolbarItemId, toIndex: number): void {
    const order = moveItem(state.value.order, id, toIndex)
    if (order.every((v, i) => v === state.value.order[i])) return
    commit({ ...state.value, order })
  }

  /** Every item def in the user's order. */
  const orderedItems = computed(() =>
    state.value.order.map((id) => ITEM_BY_ID.get(id)!).filter(Boolean),
  )

  return {
    state,
    isShown,
    setShown,
    move,
    orderedItems,
    items: TOOLBAR_ITEMS,
  }
}
