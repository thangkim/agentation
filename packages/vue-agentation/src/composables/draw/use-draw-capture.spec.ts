// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cullOffscreen } from './use-draw-capture'

const VIEW = { w: 1000, h: 800 }

/** jsdom has no layout: rects come from `data-top` (px from the viewport top) on each element, or its nearest ancestor with one. */
function installRects(): void {
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    let el: Element | null = this
    while (el && !el.hasAttribute('data-top')) el = el.parentElement
    const top = el ? Number(el.getAttribute('data-top')) : 0
    return { top, bottom: top + 40, left: 0, right: 100, width: 100, height: 40, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  }
}

/** `count` sibling blocks, the first at the top of the screen, the rest stacked below by `step` px. */
function column(count: number, step: number, tag = 'div'): { root: HTMLElement; blocks: HTMLElement[] } {
  const root = document.createElement('div')
  const blocks: HTMLElement[] = []
  for (let i = 0; i < count; i++) {
    const block = document.createElement(tag)
    block.setAttribute('data-top', String(i * step))
    block.innerHTML = '<p>text <b>bold</b></p><p>more</p>'
    root.appendChild(block)
    blocks.push(block)
  }
  document.body.appendChild(root)
  return { root, blocks }
}

describe('cullOffscreen', () => {
  const original = Element.prototype.getBoundingClientRect

  beforeEach(() => {
    installRects()
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    })
  })

  afterEach(() => {
    Element.prototype.getBoundingClientRect = original
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('leaves small pages alone', () => {
    const { root } = column(100, 500)
    expect(cullOffscreen(root, VIEW.w, VIEW.h)).toBeNull()
  })

  it('empties blocks far below the viewport and keeps the ones on screen', () => {
    const { root, blocks } = column(700, 100)
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)!
    expect(hollow).not.toBeNull()
    expect(hollow.has(blocks[0])).toBe(false)
    expect(hollow.has(blocks[7])).toBe(false)
    expect(hollow.has(blocks[400])).toBe(true)
    expect(hollow.has(blocks[699])).toBe(true)
  })

  it('keeps blocks within the margin around the viewport', () => {
    const { root, blocks } = column(700, 100)
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)!
    // top 900 is 100px past the bottom edge: inside the 200px margin
    expect(hollow.has(blocks[9])).toBe(false)
    // top 1100 is 300px past: outside
    expect(hollow.has(blocks[11])).toBe(true)
  })

  it('hollows only the topmost off-screen element, not its descendants', () => {
    const { root, blocks } = column(700, 100)
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)!
    expect(hollow.has(blocks[400])).toBe(true)
    for (const p of Array.from(blocks[400].querySelectorAll('p'))) expect(hollow.has(p)).toBe(false)
  })

  it('never empties an ancestor of something on screen', () => {
    const { root, blocks } = column(700, 100)
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-top', '5000')
    const inner = document.createElement('div')
    inner.setAttribute('data-top', '100')
    wrapper.appendChild(inner)
    inner.innerHTML = '<span>visible</span>'
    root.appendChild(wrapper)
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)!
    expect(hollow.has(wrapper)).toBe(false)
    expect(hollow.has(inner)).toBe(false)
    expect(hollow.has(blocks[400])).toBe(true)
  })

  it('does not empty inline boxes, whose size would collapse', () => {
    const { root, blocks } = column(700, 100, 'span')
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)
    expect(hollow?.has(blocks[400]) ?? false).toBe(false)
  })

  it('does not empty table boxes', () => {
    const root = document.createElement('table')
    const body = document.createElement('tbody')
    root.appendChild(body)
    const rows: HTMLElement[] = []
    for (let i = 0; i < 700; i++) {
      const tr = document.createElement('tr')
      tr.setAttribute('data-top', String(i * 100))
      tr.innerHTML = '<td>cell</td>'
      body.appendChild(tr)
      rows.push(tr)
    }
    document.body.appendChild(root)
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)
    expect(hollow?.has(rows[400]) ?? false).toBe(false)
  })

  it('does not empty a shadow host', () => {
    const { root, blocks } = column(700, 100)
    blocks[400].attachShadow({ mode: 'open' })
    const hollow = cullOffscreen(root, VIEW.w, VIEW.h)!
    expect(hollow.has(blocks[400])).toBe(false)
    expect(hollow.has(blocks[401])).toBe(true)
  })

  it("is switched off by localStorage 'agentation-draw-cull' = 'off'", () => {
    const { root } = column(700, 100)
    localStorage.setItem('agentation-draw-cull', 'off')
    expect(cullOffscreen(root, VIEW.w, VIEW.h)).toBeNull()
  })
})
