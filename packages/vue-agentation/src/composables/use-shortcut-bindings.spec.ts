import { beforeEach, describe, expect, it } from 'vitest'
import {
  actionForCombo,
  codeOfCombo,
  comboFromEvent,
  effectiveCombo,
  findConflict,
  formatCombo,
  isReservedCombo,
  parseOverrides,
  SHORTCUTS,
  useShortcutBindings,
} from './use-shortcut-bindings'

const key = (code: string, mods: Partial<{ altKey: boolean; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}) => ({
  code,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
})

describe('comboFromEvent', () => {
  it('builds combos from e.code with Alt then Shift', () => {
    expect(comboFromEvent(key('KeyF'))).toBe('KeyF')
    expect(comboFromEvent(key('KeyA', { altKey: true, shiftKey: true }))).toBe('Alt+Shift+KeyA')
  })

  it('ignores bare modifiers', () => {
    expect(comboFromEvent(key('ShiftLeft', { shiftKey: true }))).toBeNull()
    expect(comboFromEvent(key('MetaLeft', { metaKey: true }))).toBeNull()
    expect(comboFromEvent(key('ControlLeft', { ctrlKey: true }))).toBeNull()
  })

  it('builds Cmd and Ctrl combos', () => {
    expect(comboFromEvent(key('KeyK', { metaKey: true }))).toBe('Cmd+KeyK')
    expect(comboFromEvent(key('KeyK', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+KeyK')
  })
})

describe('formatCombo', () => {
  it('uses symbols on Mac and words elsewhere', () => {
    expect(formatCombo('Alt+Shift+KeyA', true)).toBe('⇧⌥A')
    expect(formatCombo('Alt+Shift+KeyA', false)).toBe('Shift+Alt+A')
    expect(formatCombo('Digit3', true)).toBe('3')
    expect(formatCombo('Slash', true)).toBe('/')
  })

  it('is empty for no shortcut', () => {
    expect(formatCombo('', true)).toBe('')
  })
})

describe('isReservedCombo', () => {
  it('blocks keys Draw mode and measure own', () => {
    expect(isReservedCombo('Space')).toBe(true)
    expect(isReservedCombo('Shift+ArrowUp')).toBe(true)
    expect(isReservedCombo('KeyZ')).toBe(true)
    expect(isReservedCombo('KeyG')).toBe(true)
    expect(isReservedCombo('Shift+KeyZ')).toBe(false)
    expect(isReservedCombo('Cmd+KeyZ')).toBe(true)
    expect(isReservedCombo('Ctrl+KeyV')).toBe(true)
    expect(isReservedCombo('Cmd+KeyC')).toBe(false)
    expect(isReservedCombo('Cmd+Shift+KeyA')).toBe(false)
    expect(isReservedCombo('Cmd+KeyA')).toBe(true)
    expect(isReservedCombo('Cmd+KeyK')).toBe(false)
    expect(isReservedCombo('Ctrl+Shift+KeyG')).toBe(false)
    expect(isReservedCombo('KeyB')).toBe(false)
  })
})

describe('overrides', () => {
  it('parses stored overrides and drops unknown ids', () => {
    expect(parseOverrides('{"feedback":"KeyB","nope":"KeyX","edit":""}')).toEqual({ feedback: 'KeyB', edit: '' })
    expect(parseOverrides('not json')).toEqual({})
    expect(parseOverrides(null)).toEqual({})
  })

  it('falls back to the default; empty string means unassigned', () => {
    expect(effectiveCombo({}, 'feedback')).toBe('KeyC')
    expect(effectiveCombo({ feedback: '' }, 'feedback')).toBe('')
    expect(effectiveCombo({ feedback: 'KeyB' }, 'feedback')).toBe('KeyB')
  })
})

describe('conflicts and lookup', () => {
  it('flags a key already used in a shared scope', () => {
    expect(findConflict({}, 'edit', 'KeyC')?.id).toBe('feedback')
  })

  it('allows the same key in scopes that never overlap', () => {
    // Measure (toolbar) and Select area (draw) both default to M.
    expect(findConflict({}, 'marquee', 'KeyM')).toBeNull()
    expect(actionForCombo({}, 'KeyM', 'toolbar')).toBe('measure')
    expect(actionForCombo({}, 'KeyM', 'draw')).toBe('marquee')
  })

  it('a freed key can be taken by another action', () => {
    expect(findConflict({ feedback: '' }, 'edit', 'KeyC')).toBeNull()
  })

  it('unassigned actions match nothing', () => {
    expect(actionForCombo({ feedback: '' }, 'KeyC', 'toolbar')).toBeNull()
  })

  it('codeOfCombo drops modifiers', () => {
    expect(codeOfCombo('Alt+Shift+KeyA')).toBe('KeyA')
    expect(codeOfCombo('KeyP')).toBe('KeyP')
  })
})

describe('useShortcutBindings', () => {
  beforeEach(() => {
    useShortcutBindings().resetAll()
  })

  it('rebinds, rejects clashes, clears and resets', () => {
    const sc = useShortcutBindings()
    expect(sc.label('feedback')).toBe('C')

    expect(sc.set('feedback', 'KeyB')).toEqual({ ok: true })
    expect(sc.label('feedback')).toBe('B')
    expect(sc.isCustom('feedback')).toBe(true)

    expect(sc.set('edit', 'KeyB')).toEqual({ ok: false, reason: 'Already used by Feedback' })
    expect(sc.bindingOf('edit')).toBe('KeyE')

    sc.clear('edit')
    expect(sc.bindingOf('edit')).toBe('')
    expect(sc.label('edit')).toBe('')
    expect(sc.isCustom('edit')).toBe(true)

    sc.reset('edit')
    expect(sc.bindingOf('edit')).toBe('KeyE')
    expect(sc.isCustom('edit')).toBe(false)
  })

  it('setting a key back to its default drops the override', () => {
    const sc = useShortcutBindings()
    sc.set('feedback', 'KeyB')
    sc.set('feedback', 'KeyC')
    expect(sc.isCustom('feedback')).toBe(false)
    expect(sc.hasCustom()).toBe(false)
  })

  it('reset unassigns whoever took the default key since', () => {
    const sc = useShortcutBindings()
    sc.clear('feedback')
    sc.set('edit', 'KeyC')
    sc.reset('feedback')
    expect(sc.bindingOf('feedback')).toBe('KeyC')
    expect(sc.bindingOf('edit')).toBe('')
  })

  it('matches nothing while a row is recording', () => {
    const sc = useShortcutBindings()
    const e = { code: 'KeyC', altKey: false, shiftKey: false, metaKey: false, ctrlKey: false } as KeyboardEvent
    expect(sc.actionFor(e, 'toolbar')).toBe('feedback')
    sc.recording.value = true
    expect(sc.actionFor(e, 'toolbar')).toBeNull()
    expect(sc.matches(e, 'feedback')).toBe(false)
    sc.recording.value = false
  })
})

describe('default bindings', () => {
  it('never share a key within a scope', () => {
    for (const def of SHORTCUTS) {
      expect(findConflict({}, def.id, def.default), `${def.id} vs ${findConflict({}, def.id, def.default)?.id}`).toBeNull()
    }
  })

  it('Cmd/Ctrl+C copies and D draws with the pen; S is unbound, in the toolbar and in Draw mode', () => {
    const sc = useShortcutBindings()
    for (const scope of ['toolbar', 'draw'] as const) {
      expect(sc.actionFor(key('KeyC', { ctrlKey: true }) as KeyboardEvent, scope)).toBe('copy')
      expect(sc.actionFor(key('KeyD') as KeyboardEvent, scope)).toBe('pen')
      expect(sc.actionFor(key('KeyS') as KeyboardEvent, scope)).toBeNull()
    }
  })
})
