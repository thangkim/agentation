import { describe, expect, it } from 'vitest'
import {
  TOOLBAR_ITEMS,
  computeToolbarWidth,
  defaultItemsState,
  moveItem,
  parseItemsState,
} from './use-toolbar-pinning'

describe('parseItemsState', () => {
  it('falls back to defaults for missing or broken input', () => {
    expect(parseItemsState(null)).toEqual(defaultItemsState())
    expect(parseItemsState('not json')).toEqual(defaultItemsState())
    expect(parseItemsState('{"order":1}')).toEqual(defaultItemsState())
  })

  it('shows the §9 defaults', () => {
    expect(defaultItemsState().shown).toEqual(['feedback', 'edit', 'draw', 'shapes', 'text', 'send', 'markers', 'clear'])
  })

  it('drops unknown ids and inserts new ones after their registry neighbour', () => {
    const all = TOOLBAR_ITEMS.map((i) => i.id).filter((id) => id !== 'text')
    const raw = JSON.stringify({ order: ['bogus', ...all.reverse()], shown: ['clear', 'bogus'] })
    const state = parseItemsState(raw)
    expect(state.order).toHaveLength(TOOLBAR_ITEMS.length)
    expect(state.order).not.toContain('bogus')
    // 'shapes' precedes 'text' in the registry
    expect(state.order[state.order.indexOf('shapes') + 1]).toBe('text')
    expect(state.shown).toEqual(['clear', 'text'])
  })
})

describe('moveItem', () => {
  it('moves and clamps', () => {
    const order = defaultItemsState().order
    expect(moveItem(order, 'clear', 0)[0]).toBe('clear')
    expect(moveItem(order, 'feedback', 99).at(-1)).toBe('feedback')
    expect(moveItem(order, 'feedback', 0)).toEqual(order)
  })
})

describe('computeToolbarWidth', () => {
  it('adds padding and gaps', () => {
    expect(computeToolbarWidth([])).toBe(12)
    expect(computeToolbarWidth([34])).toBe(46)
    expect(computeToolbarWidth([34, 48])).toBe(12 + 82 + 6)
  })
})
