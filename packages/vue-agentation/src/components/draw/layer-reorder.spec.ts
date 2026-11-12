import { describe, expect, it } from 'vitest'
import { dropGap, dropTargetIndex, rowOfIndex } from './layer-reorder'

// Scene of 4 layers: [screenshot, A, B, C]. Panel rows: 0 = C, 1 = B, 2 = A.
const COUNT = 4

function applyMove(layers: string[], id: string, to: number): string[] {
  const next = [...layers]
  const from = next.indexOf(id)
  const [layer] = next.splice(from, 1)
  next.splice(to, 0, layer)
  return next
}

describe('dropGap', () => {
  const mids = [14, 42, 70]
  it('picks the first row whose middle is below the pointer', () => {
    expect(dropGap(0, mids)).toBe(0)
    expect(dropGap(20, mids)).toBe(1)
    expect(dropGap(69, mids)).toBe(2)
  })
  it('returns the row count past the last row', () => {
    expect(dropGap(200, mids)).toBe(3)
    expect(dropGap(5, [])).toBe(0)
  })
})

describe('rowOfIndex', () => {
  it('maps newest layer to the top row', () => {
    expect(rowOfIndex(3, COUNT)).toBe(0)
    expect(rowOfIndex(1, COUNT)).toBe(2)
  })
})

describe('dropTargetIndex', () => {
  const layers = ['shot', 'A', 'B', 'C']

  it('ignores drops next to the dragged row', () => {
    expect(dropTargetIndex(1, 1, COUNT)).toBeNull()
    expect(dropTargetIndex(1, 2, COUNT)).toBeNull()
  })

  it('moves the top row to just above the screenshot', () => {
    const to = dropTargetIndex(0, 3, COUNT)
    expect(to).toBe(1)
    expect(applyMove(layers, 'C', to!)).toEqual(['shot', 'C', 'A', 'B'])
  })

  it('moves the bottom mark to the top', () => {
    const to = dropTargetIndex(2, 0, COUNT)
    expect(to).toBe(3)
    expect(applyMove(layers, 'A', to!)).toEqual(['shot', 'B', 'C', 'A'])
  })

  it('moves a row down by one', () => {
    // Drag C (row 0) into the gap below B (gap 2): C ends just under B.
    const to = dropTargetIndex(0, 2, COUNT)
    expect(applyMove(layers, 'C', to!)).toEqual(['shot', 'A', 'C', 'B'])
  })

  it('never targets the screenshot slot', () => {
    expect(dropTargetIndex(0, 99, COUNT)).toBe(1)
    expect(dropTargetIndex(3, 0, COUNT)).toBeNull()
  })
})
