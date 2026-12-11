// =============================================================================
// Shortcut bindings — one registry for every Agentation key
// =============================================================================
//
// Settings → Shortcuts edits these. The toolbar's key handler, Draw mode's key
// handler, the pause-animations key and every tooltip hint read from here, so a
// rebind takes effect everywhere at once.
//
// A binding is a combo string: optional "Cmd+", "Ctrl+", "Alt+" and "Shift+"
// prefixes in that order, then KeyboardEvent.code ("KeyF", "Alt+Shift+KeyA",
// "Cmd+KeyK"). Letters match on e.code because Option rewrites e.key on macOS.
// Cmd/Ctrl combos are bindable, except the editing keys Draw mode and the page
// own (Cmd+Z, Cmd+V and so on, see RESERVED_MOD_CODES). Cmd+C is the default Copy;
// Draw mode keeps it for copying selected layers.
//
// Only differences from the default are stored. '' means "no shortcut".
//

import { ref, type Ref } from 'vue'

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export type ShortcutId =
  | 'toggle-toolbar'
  | 'feedback'
  | 'edit'
  | 'copy'
  | 'markers'
  | 'clear'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'select'
  | 'marquee'
  | 'layout'
  | 'measure'
  | 'handoff'
  | 'inspect-element'
  | 'pause'

/** Where a shortcut is live. Two shortcuts clash only when they share a scope. */
export type ShortcutScope = 'toolbar' | 'draw'

export type ShortcutGroup = 'General' | 'Draw' | 'Modes'

export type ShortcutDef = {
  id: ShortcutId
  label: string
  group: ShortcutGroup
  /** Combo string; the shipped default. */
  default: string
  scopes: readonly ShortcutScope[]
}

/** Cmd on Mac, Ctrl elsewhere: the modifier the shipped defaults use. */
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Cmd+' : 'Ctrl+'

const BOTH = ['toolbar', 'draw'] as const
const TOOLBAR = ['toolbar'] as const
const DRAW = ['draw'] as const

export const SHORTCUTS: readonly ShortcutDef[] = [
  { id: 'toggle-toolbar', label: 'Open or close toolbar', group: 'General', default: `${MOD}Shift+KeyA`, scopes: BOTH },
  { id: 'feedback', label: 'Feedback', group: 'General', default: 'KeyC', scopes: BOTH },
  { id: 'edit', label: 'Edit', group: 'General', default: 'KeyE', scopes: BOTH },
  { id: 'copy', label: 'Copy', group: 'General', default: `${MOD}KeyC`, scopes: BOTH },
  { id: 'markers', label: 'Hide or show markers', group: 'General', default: 'KeyH', scopes: TOOLBAR },
  { id: 'clear', label: 'Clear all', group: 'General', default: 'KeyX', scopes: TOOLBAR },

  { id: 'pen', label: 'Pen', group: 'Draw', default: 'KeyD', scopes: BOTH },
  { id: 'rect', label: 'Rectangle', group: 'Draw', default: 'KeyR', scopes: BOTH },
  { id: 'ellipse', label: 'Ellipse', group: 'Draw', default: 'KeyO', scopes: BOTH },
  { id: 'line', label: 'Line', group: 'Draw', default: 'KeyL', scopes: BOTH },
  { id: 'arrow', label: 'Arrow', group: 'Draw', default: 'KeyA', scopes: BOTH },
  { id: 'text', label: 'Text', group: 'Draw', default: 'KeyT', scopes: BOTH },
  { id: 'select', label: 'Select layers', group: 'Draw', default: 'KeyV', scopes: DRAW },
  { id: 'marquee', label: 'Select area', group: 'Draw', default: 'KeyM', scopes: DRAW },

  { id: 'layout', label: 'Layout', group: 'Modes', default: 'Shift+KeyL', scopes: TOOLBAR },
  { id: 'measure', label: 'Measure', group: 'Modes', default: 'KeyM', scopes: TOOLBAR },
  { id: 'handoff', label: 'Handoff notes', group: 'Modes', default: 'KeyN', scopes: TOOLBAR },
  { id: 'inspect-element', label: 'Inspect element', group: 'Modes', default: 'KeyI', scopes: TOOLBAR },
  { id: 'pause', label: 'Pause animations', group: 'Modes', default: 'KeyP', scopes: TOOLBAR },
]

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = ['General', 'Draw', 'Modes']

const DEF_BY_ID = new Map(SHORTCUTS.map((d) => [d.id, d]))

// ---------------------------------------------------------------------------
// Combo helpers (pure, unit-tested)
// ---------------------------------------------------------------------------

const MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight',
  'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
])

/**
 * Combo for a key event, or null when it can't be a shortcut (a bare modifier).
 */
export function comboFromEvent(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>): string | null {
  if (!e.code || MODIFIER_CODES.has(e.code) || e.code === 'Unidentified') return null
  return `${e.metaKey ? 'Cmd+' : ''}${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.code}`
}

/** KeyboardEvent.code part of a combo ("Alt+Shift+KeyA" → "KeyA"). */
export function codeOfCombo(combo: string): string {
  return combo.slice(combo.lastIndexOf('+') + 1)
}

const KEY_LABELS: Record<string, string> = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  IntlBackslash: '\\', Space: 'Space', Enter: 'Enter', Tab: 'Tab',
  Backspace: '⌫', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
}

function keyLabel(code: string): string {
  if (KEY_LABELS[code]) return KEY_LABELS[code]
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad/.test(code)) return `Num ${code.slice(6)}`
  return code
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Display text: "⇧L" on Mac, "Shift+L" elsewhere. '' for no shortcut. */
export function formatCombo(combo: string, mac: boolean = IS_MAC): string {
  if (!combo) return ''
  const parts = combo.split('+')
  const code = parts[parts.length - 1]
  const shift = parts.includes('Shift')
  const alt = parts.includes('Alt')
  const cmd = parts.includes('Cmd')
  const ctrl = parts.includes('Ctrl')
  if (mac) return `${ctrl ? '⌃' : ''}${shift ? '⇧' : ''}${alt ? '⌥' : ''}${cmd ? '⌘' : ''}${keyLabel(code)}`
  return [ctrl ? 'Ctrl' : '', cmd ? 'Win' : '', shift ? 'Shift' : '', alt ? 'Alt' : '', keyLabel(code)].filter(Boolean).join('+')
}

/** Keys the editors and Draw mode already own; they can't be bound bare or with Shift/Alt. */
const RESERVED_CODES = new Set([
  'Escape', 'Tab', 'Space', 'Enter', 'NumpadEnter', 'Backspace', 'Delete',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
])

/** Plain Z is Draw mode's zoom; G is the measure guide switch. */
const RESERVED_COMBOS = new Set(['KeyZ', 'KeyG'])

/** Cmd/Ctrl editing keys: Draw mode (undo, redo, cut, copy, paste, duplicate, zoom) and measure (select all) own them. */
const RESERVED_MOD_CODES = new Set([
  'KeyZ', 'KeyY', 'KeyX', 'KeyV', 'KeyD', 'KeyJ', 'KeyA', 'Equal', 'Minus',
])

export function isReservedCombo(combo: string): boolean {
  const parts = combo.split('+')
  const hasMod = parts.includes('Cmd') || parts.includes('Ctrl')
  if (hasMod) {
    const code = codeOfCombo(combo)
    // Cmd+Shift+A is free (it opens the toolbar); Cmd+A selects all guides.
    if (code === 'KeyA' && parts.includes('Shift')) return false
    return RESERVED_MOD_CODES.has(code)
  }
  return RESERVED_CODES.has(codeOfCombo(combo)) || RESERVED_COMBOS.has(combo)
}

export type Overrides = Partial<Record<ShortcutId, string>>

/** Parses stored overrides; unknown ids and non-string values are dropped. */
export function parseOverrides(raw: string | null): Overrides {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Overrides = {}
    for (const [id, combo] of Object.entries(parsed as Record<string, unknown>)) {
      if (DEF_BY_ID.has(id as ShortcutId) && typeof combo === 'string') out[id as ShortcutId] = combo
    }
    return out
  } catch {
    return {}
  }
}

export function effectiveCombo(overrides: Overrides, id: ShortcutId): string {
  const override = overrides[id]
  if (override !== undefined) return override
  return DEF_BY_ID.get(id)?.default ?? ''
}

/** The other shortcut that already uses `combo` in a scope shared with `id`, if any. */
export function findConflict(overrides: Overrides, id: ShortcutId, combo: string): ShortcutDef | null {
  if (!combo) return null
  const def = DEF_BY_ID.get(id)
  if (!def) return null
  for (const other of SHORTCUTS) {
    if (other.id === id || effectiveCombo(overrides, other.id) !== combo) continue
    if (other.scopes.some((s) => def.scopes.includes(s))) return other
  }
  return null
}

/** Which action `combo` triggers in `scope`, if any. */
export function actionForCombo(overrides: Overrides, combo: string, scope: ShortcutScope): ShortcutId | null {
  for (const def of SHORTCUTS) {
    if (def.scopes.includes(scope) && effectiveCombo(overrides, def.id) === combo) return def.id
  }
  return null
}

// ---------------------------------------------------------------------------
// Shared state + persistence
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'agentation-shortcuts'

let shared: Ref<Overrides> | null = null

/** True while a row in Settings is waiting for a key; every live handler stands aside. */
const recording = ref(false)

function load(): Overrides {
  try {
    return parseOverrides(localStorage.getItem(STORAGE_KEY))
  } catch {
    return {}
  }
}

function save(overrides: Overrides): void {
  try {
    if (Object.keys(overrides).length === 0) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides))
  } catch {
    // localStorage may be full or disabled
  }
}

export type SetResult = { ok: true } | { ok: false; reason: string }

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useShortcutBindings() {
  if (!shared) shared = ref<Overrides>(load())
  const state = shared

  function commit(next: Overrides): void {
    state.value = next
    save(next)
  }

  /** Combo for `id`; '' when unassigned. */
  function bindingOf(id: ShortcutId): string {
    return effectiveCombo(state.value, id)
  }

  /** Display text for tooltips and rows; '' when unassigned. */
  function label(id: ShortcutId): string {
    return formatCombo(bindingOf(id))
  }

  function isCustom(id: ShortcutId): boolean {
    return bindingOf(id) !== (DEF_BY_ID.get(id)?.default ?? '')
  }

  function set(id: ShortcutId, combo: string): SetResult {
    if (isReservedCombo(combo)) return { ok: false, reason: `${formatCombo(combo)} can't be a shortcut` }
    const clash = findConflict(state.value, id, combo)
    if (clash) return { ok: false, reason: `Already used by ${clash.label}` }
    return write(id, combo)
  }

  function write(id: ShortcutId, combo: string): SetResult {
    const next = { ...state.value }
    if (combo === (DEF_BY_ID.get(id)?.default ?? '')) delete next[id]
    else next[id] = combo
    commit(next)
    return { ok: true }
  }

  /** No shortcut at all. */
  function clear(id: ShortcutId): void {
    write(id, '')
  }

  /**
   * Back to the default. When another shortcut has taken that key since, it
   * gets unassigned so the default is restorable in one click.
   */
  function reset(id: ShortcutId): void {
    const def = DEF_BY_ID.get(id)
    if (!def) return
    const next = { ...state.value }
    delete next[id]
    const clash = findConflict(next, id, def.default)
    if (clash) next[clash.id] = ''
    commit(next)
  }

  function resetAll(): void {
    commit({})
  }

  /** Action the event triggers in `scope`, or null. Always null while a row is recording. */
  function actionFor(e: KeyboardEvent, scope: ShortcutScope): ShortcutId | null {
    if (recording.value) return null
    const combo = comboFromEvent(e)
    return combo ? actionForCombo(state.value, combo, scope) : null
  }

  function matches(e: KeyboardEvent, id: ShortcutId): boolean {
    if (recording.value) return false
    const combo = comboFromEvent(e)
    return !!combo && combo === bindingOf(id)
  }

  /** KeyboardEvent.code of the bound key, or '' when unassigned. */
  function codeOf(id: ShortcutId): string {
    const combo = bindingOf(id)
    return combo ? codeOfCombo(combo) : ''
  }

  return {
    recording,
    bindingOf,
    label,
    isCustom,
    set,
    clear,
    reset,
    resetAll,
    actionFor,
    matches,
    codeOf,
    hasCustom: () => Object.keys(state.value).length > 0,
  }
}
