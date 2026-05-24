// @vitest-environment jsdom
// =============================================================================
// DOM walker — fixtures cover: nested layout, text node, denylisted subtree,
// depth/node caps, and the multi-root synthetic wrapper.
//
// Fixtures are built programmatically (createElement) — no innerHTML — so the
// security linter is happy and the construction stays explicit.
// =============================================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { walkDom, walkMultipleRoots } from './walk-dom'
import type { FigmaExportNode } from './types'
import { FIGMA_EXPORT_LIMITS } from './limits'

beforeEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild)
})

function el(tag: string, opts: { text?: string; attrs?: Record<string, string>; children?: HTMLElement[] } = {}): HTMLElement {
  const node = document.createElement(tag)
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, v)
  }
  if (opts.text !== undefined) node.appendChild(document.createTextNode(opts.text))
  if (opts.children) {
    for (const child of opts.children) node.appendChild(child)
  }
  document.body.appendChild(node)
  return node
}

function attach(node: HTMLElement): HTMLElement {
  document.body.appendChild(node)
  return node
}

describe('walkDom — basic traversal', () => {
  it('produces a single FigmaExportNode for a leaf element', async () => {
    const target = el('div')
    const result = await walkDom(target)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.tag).toBe('div')
    expect(result.root.children).toEqual([])
    expect(result.nodeCount).toBe(1)
  })

  it('recurses into nested children and records tags', async () => {
    const h1 = document.createElement('h1')
    h1.appendChild(document.createTextNode('Title'))
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Body'))
    const section = el('section', { children: [h1, p] })

    const result = await walkDom(section)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.tag).toBe('section')
    expect(result.root.children.map(c => c.tag)).toEqual(['h1', 'p'])
    expect(result.nodeCount).toBe(3)
  })

  it('only captures direct text content when includeTextContent is on', async () => {
    const button = el('button', { text: 'Save' })

    const off = await walkDom(button)
    expect(off.ok).toBe(true)
    if (off.ok) expect(off.root.text).toBeUndefined()

    const on = await walkDom(button, { includeTextContent: true })
    expect(on.ok).toBe(true)
    if (on.ok) expect(on.root.text).toBe('Save')
  })
})

describe('walkDom — denylist', () => {
  it('refuses to walk a root inside agentation infrastructure', async () => {
    const inner = document.createElement('span')
    const mid = document.createElement('div')
    mid.appendChild(inner)
    el('div', { attrs: { 'data-agentation-root': '' }, children: [mid] })

    const result = await walkDom(inner)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toContain('agentation infrastructure')
  })

  it('skips denylisted subtrees mid-walk but keeps siblings', async () => {
    const kept1 = document.createElement('p')
    kept1.appendChild(document.createTextNode('kept'))
    const toolbar = document.createElement('div')
    toolbar.setAttribute('data-feedback-toolbar', '')
    toolbar.appendChild(document.createElement('button'))
    const kept2 = document.createElement('p')
    kept2.appendChild(document.createTextNode('also kept'))

    const section = el('section', { children: [kept1, toolbar, kept2] })

    const result = await walkDom(section)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map(c => c.tag)).toEqual(['p', 'p'])
    expect(result.nodeCount).toBe(3)
  })
})

describe('walkDom — limits', () => {
  it('stops recursing once nodesMax is exhausted', async () => {
    const wrapper = document.createElement('div')
    for (let i = 0; i < FIGMA_EXPORT_LIMITS.nodesMax + 50; i++) {
      wrapper.appendChild(document.createElement('span'))
    }
    attach(wrapper)

    const result = await walkDom(wrapper)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toMatch(/node limit|nodes/i)
    expect(result.nodeCount).toBeGreaterThanOrEqual(FIGMA_EXPORT_LIMITS.nodesMax)
  }, 10_000)

  it('truncates long direct text to textMax with an ellipsis marker', async () => {
    const long = 'a'.repeat(FIGMA_EXPORT_LIMITS.textMax + 50)
    const p = el('p', { text: long })

    const result = await walkDom(p, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.text).toBeDefined()
    expect(result.root.text!.length).toBe(FIGMA_EXPORT_LIMITS.textMax)
    expect(result.root.text!.endsWith('…')).toBe(true)
  })
})

describe('walkDom — visibility filter', () => {
  it('skips a display:none parent and its entire subtree', async () => {
    const hidden = document.createElement('div')
    hidden.setAttribute('style', 'display:none')
    const child = document.createElement('span')
    hidden.appendChild(child)
    const parent = el('section', { children: [hidden] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const tags = result.root.children.map(c => c.tag)
    expect(tags).not.toContain('div')
    // span is inside the hidden div — must be absent too
    function collectTags(node: FigmaExportNode): string[] {
      return [node.tag, ...node.children.flatMap(collectTags)]
    }
    expect(collectTags(result.root)).not.toContain('span')
  })

  it('skips a visibility:hidden element and its entire subtree', async () => {
    const hidden = document.createElement('p')
    hidden.setAttribute('style', 'visibility:hidden')
    hidden.appendChild(document.createTextNode('invisible'))
    const child = document.createElement('em')
    hidden.appendChild(child)
    const parent = el('section', { children: [hidden] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    function collectTags(node: FigmaExportNode): string[] {
      return [node.tag, ...node.children.flatMap(collectTags)]
    }
    // p is the hidden element — must be absent
    expect(result.root.children.map(c => c.tag)).not.toContain('p')
    // em is inside the hidden p — must be absent too
    expect(collectTags(result.root)).not.toContain('em')
  })

  it('skips an opacity:0 element and its entire subtree', async () => {
    const hidden = document.createElement('span')
    hidden.setAttribute('style', 'opacity:0')
    hidden.appendChild(document.createTextNode('ghost'))
    const child = document.createElement('strong')
    hidden.appendChild(child)
    const parent = el('section', { children: [hidden] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    function collectTags(node: FigmaExportNode): string[] {
      return [node.tag, ...node.children.flatMap(collectTags)]
    }
    // span is the opacity:0 element — must be absent
    expect(result.root.children.map(c => c.tag)).not.toContain('span')
    // strong is inside the hidden span — must be absent too
    expect(collectTags(result.root)).not.toContain('strong')
  })

  it('skips an element with a 0×0 bounding rect', async () => {
    // Use explicit width:0;height:0 so computed styles read 0px (not 'auto').
    // jsdom's getBoundingClientRect always returns 0×0 regardless of layout,
    // so the visibility check uses computed style as a guard against false
    // positives on unstyled elements.
    const zeroSize = document.createElement('div')
    zeroSize.setAttribute('style', 'width:0;height:0;overflow:hidden')
    const inner = document.createElement('button')
    zeroSize.appendChild(inner)
    const parent = el('section', { children: [zeroSize] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    function collectTags(node: FigmaExportNode): string[] {
      return [node.tag, ...node.children.flatMap(collectTags)]
    }
    const allTags = collectTags(result.root)
    // The zero-size div and its button child must be absent
    expect(allTags).not.toContain('button')
  })
})

describe('walkDom — raster snapshot for SVG and IMG (Phase 1.6)', () => {
  it('attaches a PNG rasterSnapshot when html-to-image succeeds', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', '24')
    svg.setAttribute('height', '24')
    svg.setAttribute('viewBox', '0 0 24 24')
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    circle.setAttribute('cx', '12')
    circle.setAttribute('cy', '12')
    circle.setAttribute('r', '10')
    svg.appendChild(circle)
    document.body.appendChild(svg)

    const result = await walkDom(svg as unknown as HTMLElement, { includeTextContent: true, includeSvgSource: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // jsdom may not support canvas — accept either outcome but if a raster
    // came back it must be a PNG.
    if (result.root.rasterSnapshot) {
      expect(result.root.rasterSnapshot.mimeType).toBe('image/png')
      expect(typeof result.root.rasterSnapshot.data).toBe('string')
    }
  })
})

describe('walkDom — sizing tokens dropped (Phase 1.4)', () => {
  it('emits aesthetic tokens (color, typography) but drops sizing tokens (padding, radius, border-width)', async () => {
    const target = el('div', { attrs: { class: 'p-4 rounded-lg border border-default text-strong' } })

    const result = await walkDom(target)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const tokens = result.root.tokens ?? []
    expect(tokens.find(t => t.cssProperty === 'padding')).toBeUndefined()
    expect(tokens.find(t => t.cssProperty === 'border-radius')).toBeUndefined()
    expect(tokens.find(t => t.cssProperty === 'border-width')).toBeUndefined()
    expect(tokens.find(t => t.cssProperty === 'color')).toBeDefined()
  })
})

describe('walkDom — unseal mapped nodes (Phase 1.2)', () => {
  function attachVueInstance(el: HTMLElement, name: string, props: Record<string, unknown>): void {
    const instance: any = {
      type: { __name: name, name },
      vnode: { props: { ...props } },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(el as any).__vueParentComponent = instance
  }

  it('emits mapping AND walked children for a mapped HButton (no longer sealed)', async () => {
    const button = document.createElement('button')
    button.setAttribute('class', 'hui-btn hui-btn-primary-highlight')
    const label = document.createElement('span')
    label.appendChild(document.createTextNode('Save'))
    button.appendChild(label)
    document.body.appendChild(button)
    attachVueInstance(button, 'HButton', { type: 'primary-highlight', label: 'Save' })

    const result = await walkDom(button, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // Mapping is set (HButton resolves from the registry).
    expect(result.root.mapping).toBeDefined()
    // AND children are walked — previously was 0 because the walker sealed
    // mapped nodes and returned early before recursing.
    expect(result.root.children.length).toBeGreaterThan(0)
    expect(result.root.children[0].tag).toBe('span')
  })
})

describe('walkMultipleRoots — synthetic wrapper', () => {
  it('returns walkDom directly when only one root is supplied', async () => {
    const child = document.createElement('span')
    const wrapper = el('div', { children: [child] })

    const result = await walkMultipleRoots([wrapper])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.tag).toBe('div')
    expect(result.root.children).toHaveLength(1)
  })

  it('wraps multiple roots in a synthetic div container', async () => {
    const a = el('div', { attrs: { id: 'a' }, children: [(() => { const p = document.createElement('p'); p.appendChild(document.createTextNode('one')); return p })()] })
    const b = el('div', { attrs: { id: 'b' }, children: [(() => { const p = document.createElement('p'); p.appendChild(document.createTextNode('two')); return p })()] })

    const result = await walkMultipleRoots([a, b])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.tag).toBe('div') // synthetic wrapper
    expect(result.root.children).toHaveLength(2)
    expect(result.root.children.map(c => c.tag)).toEqual(['div', 'div'])
  })

  it('skips denylisted roots in a multi-root call', async () => {
    const realChild = document.createElement('p')
    realChild.appendChild(document.createTextNode('real'))
    const real = el('div', { attrs: { id: 'real' }, children: [realChild] })
    const chrome = el('div', { attrs: { id: 'chrome', 'data-agentation-root': '' } })

    const result = await walkMultipleRoots([real, chrome])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children).toHaveLength(1)
    expect(result.root.children[0].tag).toBe('div')
  })
})
