// @vitest-environment jsdom
// =============================================================================
// DOM walker — fixtures cover: nested layout, text node, denylisted subtree,
// depth/node caps, and the multi-root synthetic wrapper.
//
// Fixtures are built programmatically (createElement) — no innerHTML — so the
// security linter is happy and the construction stays explicit.
// =============================================================================

import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  walkDom as walkDomRaw,
  walkMultipleRoots as walkMultipleRootsRaw,
  type WalkOptions,
} from './walk-dom'
import { hdsComponentEnricher } from './component-enrichment'
import { recognizeTokensWithHds } from './token-recognition'
import type { FigmaExportNode } from './types'
import { FIGMA_EXPORT_LIMITS } from './limits'

// These specs exercise the IN-APP behavior, where the HDS enrichment + token
// recognizer are injected into the walker. The walker core is now hook-agnostic
// (clone-only without these), so wire the HDS defaults here once — every
// existing call site and assertion stays unchanged.
const HDS_WALK_DEFAULTS = {
  enrichComponent: hdsComponentEnricher,
  recognizeTokens: recognizeTokensWithHds,
}
const walkDom = (root: HTMLElement, opts: WalkOptions = {}) =>
  walkDomRaw(root, { ...HDS_WALK_DEFAULTS, ...opts })
const walkMultipleRoots = (roots: HTMLElement[], opts: WalkOptions = {}) =>
  walkMultipleRootsRaw(roots, { ...HDS_WALK_DEFAULTS, ...opts })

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

  it('emits a visibility:hidden element with paintSuppressed (preserves layout box)', async () => {
    // CSS spec: `visibility: hidden` keeps the box in layout — it must be
    // emitted so the renderer can preserve the spacer for auto-layout
    // reconciliation (HTreeNode leaf indent canary). The flag instructs the
    // renderer to apply opacity:0 so the box stays invisible.
    const hidden = document.createElement('p')
    hidden.setAttribute('style', 'visibility:hidden;width:16px;height:24px')
    hidden.appendChild(document.createTextNode('invisible'))
    const parent = el('section', { children: [hidden] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = result.root.children.find((c) => c.tag === 'p')
    expect(pNode).toBeDefined()
    expect(pNode?.paintSuppressed).toBe(true)
  })

  it('emits an opacity:0 element with paintSuppressed (preserves layout box)', async () => {
    const hidden = document.createElement('div')
    hidden.setAttribute('style', 'opacity:0;width:24px;height:24px')
    hidden.appendChild(document.createTextNode('ghost'))
    const parent = el('section', { children: [hidden] })

    const result = await walkDom(parent, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const divNode = result.root.children.find((c) => c.tag === 'div')
    expect(divNode).toBeDefined()
    expect(divNode?.paintSuppressed).toBe(true)
  })

  it('does NOT mark plain (visible) elements with paintSuppressed', async () => {
    const visible = document.createElement('div')
    visible.setAttribute('style', 'width:24px;height:24px')
    const parent = el('section', { children: [visible] })

    const result = await walkDom(parent)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const divNode = result.root.children.find((c) => c.tag === 'div')
    expect(divNode).toBeDefined()
    expect(divNode?.paintSuppressed).toBeUndefined()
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

describe('walkDom — structural asset capture for <svg> / <img>', () => {
  // The renderer's primary paths render assets structurally:
  //   - <svg> → figma.createNodeFromSvg(svgSource) → editable vector paths
  //   - <img> → figma.createImageAsync(imageSrc)   → real image, no pixelation
  // The walker must populate the right field so the renderer takes those
  // paths. (Raster fallbacks were removed — vector + image are now the
  // only asset paths.)
  it('captures inline <svg> markup as svgSource', async () => {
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
    expect(result.root.svgSource).toBeDefined()
    expect(result.root.svgSource).toContain('<svg')
  })

  it('captures <img> src as imageSrc', async () => {
    const img = document.createElement('img')
    img.setAttribute('src', 'https://example.com/hero.png')
    img.setAttribute('width', '100')
    img.setAttribute('height', '100')
    document.body.appendChild(img)

    const result = await walkDom(img, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.imageSrc).toBe('https://example.com/hero.png')
  })
})

describe('walkDom — sizing tokens dropped (Phase 1.4)', () => {
  it('emits aesthetic tokens (color, typography) but drops sizing tokens (padding, radius, border-width)', async () => {
    const target = el('div', { attrs: { class: 'p-4 rounded-lg border border-default text-default' } })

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

describe('walkDom — min/max sizing constraints', () => {
  it('captures pixel min/max width/height into computed', async () => {
    const target = el('div')
    const s = target.style as unknown as Record<string, string>
    s.minWidth = '120px'
    s.maxWidth = '480px'
    s.maxHeight = '600px'

    const result = await walkDom(target)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.computed.minWidth).toBe(120)
    expect(result.root.computed.maxWidth).toBe(480)
    expect(result.root.computed.maxHeight).toBe(600)
  })

  it('drops percentage / none constraints (not representable as Figma px bounds)', async () => {
    const target = el('div')
    const s = target.style as unknown as Record<string, string>
    s.maxWidth = '50%'
    // minWidth/minHeight/maxHeight left at their CSS defaults (none/auto/0)

    const result = await walkDom(target)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.computed.maxWidth).toBeUndefined()
    expect(result.root.computed.minWidth).toBeUndefined()
    expect(result.root.computed.maxHeight).toBeUndefined()
  })
})

describe('walkDom — unseal mapped nodes (Phase 1.2)', () => {
  function attachVueInstance(el: HTMLElement, name: string, props: Record<string, unknown>): void {
    const instance: any = {
      type: { __name: name, name },
      vnode: { props: { ...props }, el },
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

describe('walkDom — Phase 4 slot-content emission', () => {
  /**
   * Attach a realistic Vue 3.5 instance shape to `el` for slot-content tests.
   *
   * The walker identifies slot content by walking `instance.subTree` and
   * checking each vnode's `ctx`: vnodes authored by HDS-internal components
   * have ctx === one of the internal instances, vnodes authored by the
   * consumer have ctx === some EXTERNAL instance (the user's page). This
   * helper builds a faithful subTree mirroring the rendered DOM where:
   *   - vnodes for elements NOT in `slotEls` have ctx === instance
   *     (treated as HDS-internal chrome)
   *   - vnodes for elements IN `slotEls` have ctx === a synthesised
   *     "consumer" instance NOT reachable from instance.subTree
   *     (the user's page component)
   */
  function attachVueInstance(
    el: HTMLElement,
    name: string,
    props: Record<string, unknown>,
    slotEls?: Element[],
  ): void {
    const consumer: any = { type: { __name: '_test_consumer' } }
    const instance: any = {
      type: { __name: name, name },
      vnode: { props: { ...props }, el },
      parent: consumer,
      root: null,
      appContext: undefined,
    }
    const slotSet = new Set<Element>(slotEls ?? [])

    function build(domEl: Element): any {
      const ctx = slotSet.has(domEl) ? consumer : instance
      const childVnodes: any[] = []
      for (const child of Array.from(domEl.children)) {
        childVnodes.push(build(child))
      }
      return { el: domEl, ctx, children: childVnodes }
    }
    instance.subTree = build(el)
    ;(el as any).__vueParentComponent = instance
  }

  it('captures ONLY default-slot vnodes into slotOverride.nodes (not chrome)', async () => {
    // Real HModal DOM shape: header band + body content + footer band as
    // sibling children of the modal root. Only the body content is the
    // user's payload — phase 4's original walker cloned all three bands
    // into the slot, producing a duplicated modal in Figma.
    const headerBand = document.createElement('div')
    headerBand.appendChild(document.createTextNode('Header'))
    const bodyChildA = document.createElement('p')
    bodyChildA.appendChild(document.createTextNode('Body line A'))
    const bodyChildB = document.createElement('p')
    bodyChildB.appendChild(document.createTextNode('Body line B'))
    const footerBand = document.createElement('div')
    footerBand.appendChild(document.createTextNode('Footer'))
    const modal = el('div', {
      children: [headerBand, bodyChildA, bodyChildB, footerBand],
    })
    attachVueInstance(modal, 'HModal', { size: 'md', title: 'Confirm delete' }, [
      bodyChildA,
      bodyChildB,
    ])

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const slotOverride = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    expect(slotOverride).toBeDefined()
    if (!slotOverride || slotOverride.type !== 'slot-content') return
    expect(slotOverride.slotIdentifier).toBe('Slot#33638:5')
    // Only the two body <p> elements — header/footer divs excluded.
    expect(slotOverride.nodes).toHaveLength(2)
    expect(slotOverride.nodes[0].tag).toBe('p')
    expect(slotOverride.nodes[1].tag).toBe('p')
    // Direct children of the modal node still include all 4 (the chrome
    // remains walked so default-mode/fallback can clone the full subtree).
    expect(result.root.children).toHaveLength(4)
  })

  it('drills through component vnodes whose .el is a Comment anchor', async () => {
    // Slot content is a fragment-rooted component (`<HCard>…</HCard>` whose
    // template emits a fragment). Vue parks the component vnode's `.el` on
    // a Comment anchor; the real rendered root sits at vnode.component
    // .subTree.el. The walker must drill into subTree.
    const cardRoot = document.createElement('section')
    cardRoot.appendChild(document.createTextNode('card'))
    const modal = el('div', { children: [cardRoot] })
    // Manually patch the subTree so the slot vnode is a component vnode
    // with `.el = null` and the rendered element lives at component.subTree.
    attachVueInstance(modal, 'HModal', { size: 'md' }, [cardRoot])
    const inst: any = (modal as any).__vueParentComponent
    const consumer = inst.parent
    // Replace the cardRoot vnode with a component-vnode shape.
    inst.subTree.children = [{
      el: null,
      ctx: consumer,
      component: { subTree: { el: cardRoot, ctx: consumer, children: [] } },
    }]

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const slotOverride = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    if (!slotOverride || slotOverride.type !== 'slot-content') {
      throw new Error('expected slot-content override')
    }
    expect(slotOverride.nodes).toHaveLength(1)
    expect(slotOverride.nodes[0].tag).toBe('section')
  })

  it('captures slot vnodes that sit DEEP inside the rendered chrome', async () => {
    // HDS HModal/HDrawer/HCollapsible all wrap the default slot inside a
    // body-wrapper element that sits between the component root and the
    // user's slot content. The walker must find slot vnodes anywhere in
    // the subtree, not just at the top level.
    const bodyChildA = document.createElement('p')
    bodyChildA.appendChild(document.createTextNode('Body line A'))
    const bodyChildB = document.createElement('p')
    bodyChildB.appendChild(document.createTextNode('Body line B'))
    const bodyWrapper = document.createElement('div')
    bodyWrapper.appendChild(bodyChildA)
    bodyWrapper.appendChild(bodyChildB)
    const headerBand = document.createElement('div')
    headerBand.appendChild(document.createTextNode('Header'))
    const footerBand = document.createElement('div')
    footerBand.appendChild(document.createTextNode('Footer'))
    const modal = el('div', { children: [headerBand, bodyWrapper, footerBand] })
    attachVueInstance(modal, 'HModal', { size: 'md' }, [bodyChildA, bodyChildB])

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const slotOverride = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    if (!slotOverride || slotOverride.type !== 'slot-content') {
      throw new Error('expected slot-content override')
    }
    // Only the two body <p> elements — header/footer divs AND the
    // body-wrapper itself stay out of the slot subset.
    expect(slotOverride.nodes).toHaveLength(2)
    expect(slotOverride.nodes[0].tag).toBe('p')
    expect(slotOverride.nodes[1].tag).toBe('p')
  })

  it('routes the #description slot to a Header rich-text override and excludes it from the body slot', async () => {
    // description slot = a paragraph with an inline text-link <button>. The
    // walker should fold the link into segments, route them onto the Header's
    // `↳ Description`, and keep that paragraph out of the body Slot.
    const link = document.createElement('button')
    link.appendChild(document.createTextNode('Learn more'))
    ;(link.style as unknown as Record<string, string>).display = 'inline-block'
    const descP = document.createElement('p')
    descP.appendChild(document.createTextNode('A text block. '))
    descP.appendChild(link)
    const bodyChild = document.createElement('p')
    bodyChild.appendChild(document.createTextNode('Body line'))
    const modal = el('div', { children: [descP, bodyChild] })
    attachVueInstance(modal, 'HModal', { size: 'md', title: 'Add AI block' }, [descP, bodyChild])
    const inst: any = (modal as any).__vueParentComponent
    // Fresh slot calls carry the authored text on vnode.children (NOT .el),
    // mirroring how the walker reads named-slot text without a rendered el.
    inst.slots = { description: () => [{ children: [{ children: 'A text block.' }] }] }

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const header = result.root.mapping?.nestedOverrides?.find(n => n.layerName === 'Header')
    const descOverride = header?.slotOverrides?.['↳ Description']
    expect(descOverride?.type).toBe('rich-text')
    if (!descOverride || descOverride.type !== 'rich-text') return
    const joined = descOverride.segments.map(s => s.text).join('')
    expect(joined).toContain('A text block')
    expect(joined).toContain('Learn more')

    // The description paragraph must NOT also land in the body Slot.
    const bodySlot = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    if (bodySlot && bodySlot.type === 'slot-content') {
      const bodyText = JSON.stringify(bodySlot.nodes)
      expect(bodyText).not.toContain('Learn more')
      expect(bodyText).toContain('Body line')
    }
  })

  it('emits empty slotOverride.nodes when the default slot has no content', async () => {
    // Designer used `<HModal>` without body content — no slot vnodes are
    // authored by the consumer. The plugin removes the default placeholder
    // and leaves the slot empty.
    const modal = el('div')
    attachVueInstance(modal, 'HModal', { size: 'md' }, [])

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const slotOverride = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    if (!slotOverride || slotOverride.type !== 'slot-content') {
      throw new Error('expected slot-content override')
    }
    expect(slotOverride.nodes).toEqual([])
  })

  it('keeps slotOverride.nodes independent from node.children (structuredClone)', async () => {
    const body = document.createElement('p')
    body.appendChild(document.createTextNode('Body'))
    const modal = el('div', { children: [body] })
    attachVueInstance(modal, 'HModal', { size: 'md' }, [body])

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const slotOverride = result.root.mapping?.slotOverrides?.['Slot#33638:5']
    if (!slotOverride || slotOverride.type !== 'slot-content') {
      throw new Error('expected slot-content override')
    }
    // Cloned — same shape but not the same identity, so the plugin's slot
    // render and clone fallback don't share child node references.
    expect(slotOverride.nodes[0]).not.toBe(result.root.children[0])
    expect(slotOverride.nodes[0].tag).toBe(result.root.children[0].tag)
  })

  it('does not attach the HModal mapping to descendant divs inside the modal template (no nested-modal recursion)', async () => {
    // Regression: Vue sets __vueParentComponent on EVERY element a component
    // renders. Before the fix in detectComponentChain, every nested <div>
    // inside HModal resolved as HModal because getInstance walked up the DOM
    // and found the same instance pointer. The walker then attached an HModal
    // mapping to each descendant and slot-fill recursed infinitely (verified
    // by the Phase 4 manual smoke — modals nested inside the slot in Figma).
    const headerWrapper = document.createElement('div')
    const bodyWrapper = document.createElement('div')
    const bodyText = document.createElement('p')
    bodyText.appendChild(document.createTextNode('Body'))
    bodyWrapper.appendChild(bodyText)
    const modal = el('div', { children: [headerWrapper, bodyWrapper] })
    // Simulate Vue propagating __vueParentComponent to descendants but only
    // the modal's own root carrying vnode.el = modal.
    const instance: any = {
      type: { __name: 'HModal', name: 'HModal' },
      vnode: { props: { size: 'md' }, el: modal },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(modal as any).__vueParentComponent = instance
    ;(headerWrapper as any).__vueParentComponent = instance
    ;(bodyWrapper as any).__vueParentComponent = instance
    ;(bodyText as any).__vueParentComponent = instance

    const result = await walkDom(modal, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // Root resolves as HModal.
    expect(result.root.mapping).toBeDefined()
    expect(result.root.vueComponent?.name).toBe('HModal')

    // Descendants do NOT carry an HModal mapping — they're plain DOM inside
    // the modal's template, not Vue components themselves.
    const descendants: FigmaExportNode[] = []
    function collect(n: FigmaExportNode): void {
      for (const c of n.children) {
        descendants.push(c)
        collect(c)
      }
    }
    collect(result.root)
    for (const d of descendants) {
      expect(d.mapping).toBeUndefined()
      expect(d.vueComponent).toBeUndefined()
    }
  })

  it('does not emit slot-content for components that have no slot-content mapping (HButton)', async () => {
    const button = el('button', { text: 'Save' })
    attachVueInstance(button, 'HButton', { type: 'primary-highlight', label: 'Save' })

    const result = await walkDom(button, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const overrides = Object.values(result.root.mapping?.slotOverrides ?? {})
    expect(overrides.some(o => o.type === 'slot-content')).toBe(false)
  })
})

describe('walkDom — Phase 4 TreeNode synthetic prop enrichment', () => {
  function attachVueInstance(el: HTMLElement, name: string, props: Record<string, unknown>): void {
    const instance: any = {
      type: { __name: name, name },
      vnode: { props: { ...props }, el },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(el as any).__vueParentComponent = instance
  }

  it('unpacks the node prop into synthetic _label, _icon, _hasChild, _nestLevel and reads _state from data-state', async () => {
    const row = document.createElement('div')
    row.setAttribute('data-state', 'hovered')
    document.body.appendChild(row)
    attachVueInstance(row, 'TreeNode', {
      node: {
        label: 'Dashboards',
        icon: 'folder',
        isLeaf: false,
        children: [{ label: 'child' }],
        tmNode: { level: 2 },
      },
    })

    const result = await walkDom(row)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const props = result.root.vueComponent?.props as Record<string, unknown>
    expect(props._label).toBe('Dashboards')
    expect(props._icon).toBe('folder')
    expect(props._hasChild).toBe(true)
    expect(props._nestLevel).toBe('2')
    expect(props._state).toBe('hovered')
  })

  it('clamps _nestLevel to 0..3', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstance(row, 'TreeNode', {
      node: { label: 'Deep', isLeaf: true, tmNode: { level: 9 } },
    })
    const result = await walkDom(row)
    if (!result.ok) return
    expect((result.root.vueComponent?.props as Record<string, unknown>)._nestLevel).toBe('3')
  })

  it('treats leaf nodes as _hasChild=false even with a children array', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstance(row, 'TreeNode', {
      node: { label: 'L', isLeaf: true, children: [{}], tmNode: { level: 0 } },
    })
    const result = await walkDom(row)
    if (!result.ok) return
    expect((result.root.vueComponent?.props as Record<string, unknown>)._hasChild).toBe(false)
  })

  it('defaults _nestLevel to "0" when tmNode is absent', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstance(row, 'TreeNode', {
      node: { label: 'No level', isLeaf: true },
    })
    const result = await walkDom(row)
    if (!result.ok) return
    expect((result.root.vueComponent?.props as Record<string, unknown>)._nestLevel).toBe('0')
  })

  it('pulls node data from `.hui-tree-node-content` descendant when TreeNode props lack it (real HDS shape)', async () => {
    // Real HDS TreeNode receives only `index` from <Tree>'s v-for and
    // resolves the node via context; the `node` data is bound onto
    // TreeNodeContent at the descendant. The walker must fall back to
    // reading that descendant's vnode props.
    const row = document.createElement('div')
    row.className = 'hui-tree-node'
    const inner = document.createElement('div')
    const content = document.createElement('div')
    content.className = 'hui-tree-node-content'
    inner.appendChild(content)
    row.appendChild(inner)
    document.body.appendChild(row)

    attachVueInstance(row, 'TreeNode', { index: 0 })

    const contentInst: any = {
      type: { __name: 'TreeNodeContent', name: 'TreeNodeContent' },
      vnode: {
        props: {
          node: {
            label: 'Recents',
            icon: 'clock',
            children: [{ label: 'a' }, { label: 'b' }],
          },
        },
        el: content,
      },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(content as any).__vueParentComponent = contentInst

    const result = await walkDom(row)
    if (!result.ok) return
    const props = result.root.vueComponent?.props as Record<string, unknown>
    expect(props._label).toBe('Recents')
    expect(props._icon).toBe('clock')
    expect(props._hasChild).toBe(true)
  })
})

describe('walkDom — Phase 5 Task 5.2 prop-derived synthetics', () => {
  function attachVueInstance(el: HTMLElement, name: string, props: Record<string, unknown>): void {
    const instance: any = {
      type: { __name: name, name },
      vnode: { props: { ...props }, el },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(el as any).__vueParentComponent = instance
  }

  async function walkAndGetProps(root: HTMLElement): Promise<Record<string, unknown>> {
    const result = await walkDom(root)
    if (!result.ok) throw new Error('walkDom failed')
    return result.root.vueComponent?.props as Record<string, unknown>
  }

  it('HTag → _isDashed=true when borderStyle=dashed', async () => {
    const tag = document.createElement('div')
    document.body.appendChild(tag)
    attachVueInstance(tag, 'HTag', { tag: 'Beta', theme: 'red', borderStyle: 'dashed' })
    expect((await walkAndGetProps(tag))._isDashed).toBe(true)
  })

  it('HTag → _isDashed=false for non-dashed borderStyle', async () => {
    const tag = document.createElement('div')
    document.body.appendChild(tag)
    attachVueInstance(tag, 'HTag', { tag: 'Beta', borderStyle: 'solid' })
    expect((await walkAndGetProps(tag))._isDashed).toBe(false)
  })

  it('HSelect → _hasTag=true when multiple AND 2+ resolved options', async () => {
    const sel = document.createElement('div')
    document.body.appendChild(sel)
    attachVueInstance(sel, 'HSelect', {
      multiple: true,
      modelValue: ['a', 'b'],
      options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }],
    })
    expect((await walkAndGetProps(sel))._hasTag).toBe(true)
  })

  it('HSelect → _hasTag=false for single-select trigger', async () => {
    const sel = document.createElement('div')
    document.body.appendChild(sel)
    attachVueInstance(sel, 'HSelect', { modelValue: 'a', options: [{ value: 'a', label: 'A' }] })
    expect((await walkAndGetProps(sel))._hasTag).toBe(false)
  })

  it('HSelect → _hasTag=false for multiple with only 1 resolved match', async () => {
    const sel = document.createElement('div')
    document.body.appendChild(sel)
    attachVueInstance(sel, 'HSelect', {
      multiple: true,
      modelValue: ['a'],
      options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
    })
    expect((await walkAndGetProps(sel))._hasTag).toBe(false)
  })

  it('HFloatingToolbar → _hasText=true when any action has a label', async () => {
    const toolbar = document.createElement('div')
    document.body.appendChild(toolbar)
    attachVueInstance(toolbar, 'HFloatingToolbar', {
      actions: [{ icon: 'configuration' }, { label: 'Save' }],
    })
    expect((await walkAndGetProps(toolbar))._hasText).toBe(true)
  })

  it('HFloatingToolbar → _hasText=false when all actions are icon-only', async () => {
    const toolbar = document.createElement('div')
    document.body.appendChild(toolbar)
    attachVueInstance(toolbar, 'HFloatingToolbar', {
      actions: [{ icon: 'configuration' }, { icon: 'trash-alt' }],
    })
    expect((await walkAndGetProps(toolbar))._hasText).toBe(false)
  })

  it('HFloatingToolbar → _toolbarActionSlots derives per-action Figma payload + visibility gates', async () => {
    const toolbar = document.createElement('div')
    document.body.appendChild(toolbar)
    attachVueInstance(toolbar, 'HFloatingToolbar', {
      actions: [
        { type: 'primary-highlight', label: 'Save', icon: 'configuration' },
        { type: 'tertiary-default', icon: 'pencil' },  // icon-only
        { type: 'tertiary-default', label: 'Delete' },
      ],
    })
    const props = await walkAndGetProps(toolbar)
    expect(props._hasButton2).toBe(true)
    expect(props._hasButton3).toBe(true)
    expect(props._hasButton4).toBe(false)
    expect(props._hasButton5).toBe(false)
    expect(props._hasButton6).toBe(false)
    const slots = props._toolbarActionSlots as Array<Record<string, unknown>>
    expect(slots.length).toBe(3)
    expect(slots[0]).toEqual({
      variantOverrides: { Type: 'Primary/Highlight' },
      slotOverrides: {
        Label: { type: 'text', value: 'Save' },
        'Icon Left': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: 'e0cc2fa5bd13d697d8ef326f84c6532c41d49d48' },
      },
    })
    expect(slots[1]).toEqual({
      variantOverrides: { Type: 'Tertiary/Default', 'Icon Only': 'True' },
      slotOverrides: {
        'Icon Left': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: '03be8dd38ee64bfbdefa73965d5c5106921b77ff' },
      },
    })
  })

  it('HFloatingToolbar → 7 actions still emit only 6 slots (overflow dropped)', async () => {
    const toolbar = document.createElement('div')
    document.body.appendChild(toolbar)
    attachVueInstance(toolbar, 'HFloatingToolbar', {
      actions: new Array(7).fill(0).map((_, i) => ({ type: 'tertiary-default', label: `A${i}` })),
    })
    const props = await walkAndGetProps(toolbar)
    expect(props._hasButton6).toBe(true)
    expect((props._toolbarActionSlots as unknown[]).length).toBe(6)
  })

  it('HFloatingToolbar → no actions leaves _toolbarActionSlots empty + all gates false', async () => {
    const toolbar = document.createElement('div')
    document.body.appendChild(toolbar)
    attachVueInstance(toolbar, 'HFloatingToolbar', { actions: [] })
    const props = await walkAndGetProps(toolbar)
    expect(props._hasButton2).toBe(false)
    expect(props._hasButton6).toBe(false)
    expect((props._toolbarActionSlots as unknown[]).length).toBe(0)
  })

  it('HSegmentedControl → _segmentCount clamps items.length to [2, 6]', async () => {
    const ctl = document.createElement('div')
    document.body.appendChild(ctl)
    attachVueInstance(ctl, 'HSegmentedControl', {
      items: [{ value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }],
    })
    expect((await walkAndGetProps(ctl))._segmentCount).toBe('4')

    const big = document.createElement('div')
    document.body.appendChild(big)
    attachVueInstance(big, 'HSegmentedControl', {
      items: new Array(20).fill(0).map((_, i) => ({ value: i })),
    })
    expect((await walkAndGetProps(big))._segmentCount).toBe('6')

    const tiny = document.createElement('div')
    document.body.appendChild(tiny)
    attachVueInstance(tiny, 'HSegmentedControl', { items: [{ value: 1 }] })
    expect((await walkAndGetProps(tiny))._segmentCount).toBe('2')
  })

  it('HTabs → _tabCount clamps Horizontal to [2, 10]', async () => {
    const tabs = document.createElement('div')
    document.body.appendChild(tabs)
    attachVueInstance(tabs, 'HTabs', {
      orientation: 'horizontal',
      tabs: new Array(15).fill(0).map((_, i) => ({ id: String(i), label: `T${i}` })),
    })
    expect((await walkAndGetProps(tabs))._tabCount).toBe('10')
  })

  it('HTabs → _tabCount clamps Vertical to [1, 15]', async () => {
    const tabs = document.createElement('div')
    document.body.appendChild(tabs)
    attachVueInstance(tabs, 'HTabs', {
      orientation: 'vertical',
      tabs: [{ id: 'a', label: 'A' }],
    })
    expect((await walkAndGetProps(tabs))._tabCount).toBe('1')
  })

  it('HAvatarGroup → _avatarSlots derives Type+Badge per AvatarInfo[i]', async () => {
    const grp = document.createElement('div')
    document.body.appendChild(grp)
    attachVueInstance(grp, 'HAvatarGroup', {
      size: 'md',
      avatars: [
        { image: 'https://example.com/a.jpg' },          // [0] Image
        { initials: 'HD', badge: 'lg' },                  // [1] Text + Large
        { initials: 'AB' },                               // [2] Text only
        { image: 'https://example.com/d.jpg', badge: 'sm' }, // [3] Image + Small
        { name: 'no-content' },                           // [4] no Type, no Badge — empty payload
      ],
    })
    const slots = (await walkAndGetProps(grp))._avatarSlots as Array<{ variantOverrides: Record<string, string> }>
    expect(slots).toEqual([
      { variantOverrides: { Type: 'Image' } },
      { variantOverrides: { Type: 'Text', Badge: 'Large' } },
      { variantOverrides: { Type: 'Text' } },
      { variantOverrides: { Type: 'Image', Badge: 'Small' } },
      { variantOverrides: {} },
    ])
  })

  it('HAvatarGroup → _avatarSlots clamps at 5 positions (master variant layout)', async () => {
    const grp = document.createElement('div')
    document.body.appendChild(grp)
    attachVueInstance(grp, 'HAvatarGroup', {
      size: 'sm',
      avatars: new Array(8).fill(0).map((_, i) => ({ initials: `A${i}` })),
    })
    const slots = (await walkAndGetProps(grp))._avatarSlots as unknown[]
    expect(slots.length).toBe(5)
  })

  it('HAvatarGroup → no _avatarSlots when avatars prop is missing', async () => {
    const grp = document.createElement('div')
    document.body.appendChild(grp)
    attachVueInstance(grp, 'HAvatarGroup', { size: 'md' })
    expect((await walkAndGetProps(grp))._avatarSlots).toBeUndefined()
  })

  it('HCollapsibleSection → _hasLeftButton / _hasRightButton + _headerButtonSlots from buttons tuple', async () => {
    const section = document.createElement('div')
    document.body.appendChild(section)
    attachVueInstance(section, 'HCollapsibleSection', {
      label: 'Section',
      buttons: [
        { type: 'primary-highlight', label: 'Save', icon: 'configuration' },
        { type: 'tertiary-default', icon: 'pencil' }, // icon-only
      ],
    })
    const props = await walkAndGetProps(section)
    expect(props._hasLeftButton).toBe(true)
    expect(props._hasRightButton).toBe(true)
    const slots = props._headerButtonSlots as Array<Record<string, unknown>>
    expect(slots.length).toBe(2)
    expect(slots[0]).toEqual({
      variantOverrides: { Type: 'Primary/Highlight' },
      slotOverrides: {
        Label: { type: 'text', value: 'Save' },
        'Icon Left': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: 'e0cc2fa5bd13d697d8ef326f84c6532c41d49d48' },
      },
    })
    // Icon-only button: no label, so Icon Only=True; pencil icon resolves
    expect(slots[1]).toEqual({
      variantOverrides: { Type: 'Tertiary/Default', 'Icon Only': 'True' },
      slotOverrides: {
        'Icon Left': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: '03be8dd38ee64bfbdefa73965d5c5106921b77ff' },
      },
    })
  })

  it('HCollapsibleSection → _hasRightButton=false with only one button + clamps tuple length 3 to 2', async () => {
    const single = document.createElement('div')
    document.body.appendChild(single)
    attachVueInstance(single, 'HCollapsibleSection', {
      buttons: [{ type: 'primary-highlight', label: 'Only' }],
    })
    const props1 = await walkAndGetProps(single)
    expect(props1._hasLeftButton).toBe(true)
    expect(props1._hasRightButton).toBe(false)
    expect((props1._headerButtonSlots as unknown[]).length).toBe(1)

    const three = document.createElement('div')
    document.body.appendChild(three)
    attachVueInstance(three, 'HCollapsibleSection', {
      buttons: [
        { type: 'primary-highlight', label: 'A' },
        { type: 'tertiary-default', label: 'B' },
        { type: 'tertiary-default', label: 'C' }, // dropped
      ],
    })
    const props3 = await walkAndGetProps(three)
    expect((props3._headerButtonSlots as unknown[]).length).toBe(2)
  })

  it('HCollapsibleSection → buttons absent leaves _headerButtonSlots undefined', async () => {
    const section = document.createElement('div')
    document.body.appendChild(section)
    attachVueInstance(section, 'HCollapsibleSection', { label: 'No buttons' })
    const props = await walkAndGetProps(section)
    expect(props._headerButtonSlots).toBeUndefined()
    expect(props._hasLeftButton).toBeUndefined()
  })

  it('HCollapsibleSection → empty buttons array sets both gates false', async () => {
    const section = document.createElement('div')
    document.body.appendChild(section)
    attachVueInstance(section, 'HCollapsibleSection', { buttons: [] })
    const props = await walkAndGetProps(section)
    expect(props._hasLeftButton).toBe(false)
    expect(props._hasRightButton).toBe(false)
    expect((props._headerButtonSlots as unknown[]).length).toBe(0)
  })

  it('HBreadcrumb → _itemCount clamps to [1, 4] and adjusts when showRoot=false', async () => {
    const bc = document.createElement('div')
    document.body.appendChild(bc)
    attachVueInstance(bc, 'HBreadcrumb', { items: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] })
    expect((await walkAndGetProps(bc))._itemCount).toBe('3')

    const hidden = document.createElement('div')
    document.body.appendChild(hidden)
    attachVueInstance(hidden, 'HBreadcrumb', {
      showRoot: false,
      items: [{ label: 'root' }, { label: 'a' }, { label: 'b' }],
    })
    expect((await walkAndGetProps(hidden))._itemCount).toBe('2')
  })

  it('HBreadcrumb → _breadcrumbSlots resolves label/icon/state with left-pad (5.8.B)', async () => {
    const bc = document.createElement('div')
    document.body.appendChild(bc)
    attachVueInstance(bc, 'HBreadcrumb', {
      items: [
        { id: '1', label: 'Home', icon: 'home' },
        { id: '2', label: 'Reports' },
        { id: '3', label: 'Revenue' },
      ],
    })
    const slots = (await walkAndGetProps(bc))._breadcrumbSlots as Array<Record<string, unknown>>
    expect(slots.length).toBe(4) // left-padded to MAX_CRUMBS
    // Up 3 Level slot is empty (left-pad).
    expect(slots[0]).toEqual({})
    // Position 1: Home with icon
    const home = slots[1] as { variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }
    expect(home.variantOverrides).toEqual({ State: 'Default' })
    expect(home.slotOverrides['Label']).toEqual({ type: 'text', value: 'Home' })
    expect(home.slotOverrides['Icon Left?']).toEqual({ type: 'boolean', value: true })
    expect((home.slotOverrides['↳ Icon Left'] as { type: string }).type).toBe('instance-swap')
    // Position 2: Reports, no icon
    const reports = slots[2] as { variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }
    expect(reports.variantOverrides).toEqual({ State: 'Default' })
    expect(reports.slotOverrides['Icon Left?']).toBeUndefined()
    // Position 3 (last): Revenue → State=Selected
    const revenue = slots[3] as { variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }
    expect(revenue.variantOverrides).toEqual({ State: 'Selected' })
    expect(revenue.slotOverrides['Label']).toEqual({ type: 'text', value: 'Revenue' })
  })

  it('HBreadcrumb → disabled crumb resolves to State=Disabled (overrides last-crumb Selected)', async () => {
    const bc = document.createElement('div')
    document.body.appendChild(bc)
    attachVueInstance(bc, 'HBreadcrumb', {
      items: [
        { id: '1', label: 'Home' },
        { id: '2', label: 'Locked', disabled: true },
      ],
    })
    const slots = (await walkAndGetProps(bc))._breadcrumbSlots as Array<Record<string, unknown>>
    expect(slots.length).toBe(4)
    expect(slots[0]).toEqual({})
    expect(slots[1]).toEqual({})
    const last = slots[3] as { variantOverrides: Record<string, string> }
    expect(last.variantOverrides.State).toBe('Disabled')
  })

  it('HBreadcrumb → showRoot=false drops items[0] from slots', async () => {
    const bc = document.createElement('div')
    document.body.appendChild(bc)
    attachVueInstance(bc, 'HBreadcrumb', {
      showRoot: false,
      items: [
        { id: '1', label: 'root' },
        { id: '2', label: 'a' },
        { id: '3', label: 'b' },
      ],
    })
    const props = await walkAndGetProps(bc)
    expect(props._itemCount).toBe('2')
    const slots = props._breadcrumbSlots as Array<Record<string, unknown>>
    // visibleCount=2 → offset=2 leading empties, slots[2]=a, slots[3]=b
    expect(slots[0]).toEqual({})
    expect(slots[1]).toEqual({})
    const a = slots[2] as { slotOverrides: Record<string, unknown> }
    expect(a.slotOverrides['Label']).toEqual({ type: 'text', value: 'a' })
    const b = slots[3] as { slotOverrides: Record<string, unknown>; variantOverrides: Record<string, string> }
    expect(b.slotOverrides['Label']).toEqual({ type: 'text', value: 'b' })
    expect(b.variantOverrides.State).toBe('Selected')
  })

  it('HBreadcrumb → 6 items clamp to 4 (last 4 visible, root dropped)', async () => {
    const bc = document.createElement('div')
    document.body.appendChild(bc)
    attachVueInstance(bc, 'HBreadcrumb', {
      items: new Array(6).fill(0).map((_, i) => ({ id: String(i), label: `L${i}` })),
    })
    const props = await walkAndGetProps(bc)
    expect(props._itemCount).toBe('4')
    const slots = props._breadcrumbSlots as Array<Record<string, unknown>>
    // visibleCount=4 → no left-pad; first 4 items map (items.slice(0,4)).
    expect((slots[0] as { slotOverrides: { Label: { value: string } } }).slotOverrides.Label.value).toBe('L0')
    expect((slots[3] as { slotOverrides: { Label: { value: string } } }).slotOverrides.Label.value).toBe('L3')
  })

  it('HTagList → _noTags + _tagSlots derives Text/Theme/Closable from props (5.8.G)', async () => {
    const list = document.createElement('div')
    document.body.appendChild(list)
    attachVueInstance(list, 'HTagList', {
      modelValue: ['First', 'Second', 'Third'],
      closeable: true,
      theme: 'blue',
    })
    const props = await walkAndGetProps(list)
    expect(props._noTags).toBe('3')
    expect(props._showRemainingCount).toBe(false)
    const slots = props._tagSlots as Array<Record<string, unknown>>
    expect(slots.length).toBe(3)
    expect(slots[0]).toEqual({
      variantOverrides: { Theme: 'Blue' },
      slotOverrides: {
        Text: { type: 'text', value: 'First' },
        'Closable?': { type: 'boolean', value: true },
      },
    })
    expect(slots[1]).toEqual({
      variantOverrides: { Theme: 'Blue' },
      slotOverrides: {
        Text: { type: 'text', value: 'Second' },
        'Closable?': { type: 'boolean', value: true },
      },
    })
  })

  it('HTagList → clamps _noTags at 5 and flips _showRemainingCount when modelValue overflows', async () => {
    const list = document.createElement('div')
    document.body.appendChild(list)
    attachVueInstance(list, 'HTagList', {
      modelValue: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      closeable: false,
      theme: 'red',
    })
    const props = await walkAndGetProps(list)
    expect(props._noTags).toBe('5')
    expect(props._showRemainingCount).toBe(true)
    const slots = props._tagSlots as unknown[]
    expect(slots.length).toBe(5)
    // First slot reflects closeable=false (must emit explicit override, not
    // drift to the master default `true`).
    const first = slots[0] as { slotOverrides: Record<string, { value: unknown }> }
    expect(first.slotOverrides['Closable?']).toEqual({ type: 'boolean', value: false })
    expect((first.slotOverrides['Text'] as { value: unknown }).value).toBe('a')
  })

  it('HTagList → empty modelValue: no _noTags emitted, _showRemainingCount=false', async () => {
    const list = document.createElement('div')
    document.body.appendChild(list)
    attachVueInstance(list, 'HTagList', { modelValue: [] })
    const props = await walkAndGetProps(list)
    expect(props._noTags).toBeUndefined()
    expect(props._showRemainingCount).toBe(false)
    expect((props._tagSlots as unknown[]).length).toBe(0)
  })

  it('HTagList → object items omit Text override but still emit Closable? + Theme', async () => {
    const list = document.createElement('div')
    document.body.appendChild(list)
    attachVueInstance(list, 'HTagList', {
      modelValue: [{ id: 1, name: 'Alpha' }, { id: 2, name: 'Beta' }],
      closeable: true,
      theme: 'green',
    })
    const props = await walkAndGetProps(list)
    const slots = props._tagSlots as Array<{ variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }>
    expect(slots[0].variantOverrides).toEqual({ Theme: 'Green' })
    expect(slots[0].slotOverrides['Text']).toBeUndefined()
    expect(slots[0].slotOverrides['Closable?']).toEqual({ type: 'boolean', value: true })
  })

  it('HDropdownOptionGroup → _groupLabel pulled from option.label', async () => {
    const grp = document.createElement('div')
    document.body.appendChild(grp)
    attachVueInstance(grp, 'HDropdownOptionGroup', {
      option: { type: 'group', label: 'Recently used', children: [] },
    })
    expect((await walkAndGetProps(grp))._groupLabel).toBe('Recently used')
  })

  it('HDropdownOptionDefault → unpacks option to top-level props + emits _hasChildren/_icon2/_icon3', async () => {
    const opt = document.createElement('div')
    document.body.appendChild(opt)
    attachVueInstance(opt, 'HDropdownOptionDefault', {
      option: {
        label: 'Save',
        description: 'Persist changes',
        shortcut: '⌘S',
        icons: ['floppy', 'cloud', 'check'],
        children: [{ label: 'child' }],
      },
    })
    const props = await walkAndGetProps(opt)
    expect(props.label).toBe('Save')
    expect(props.description).toBe('Persist changes')
    expect(props.shortcut).toBe('⌘S')
    expect(props.icons).toEqual(['floppy', 'cloud', 'check'])
    expect(props._hasChildren).toBe(true)
    expect(props._icon2).toBe('cloud')
    expect(props._icon3).toBe('check')
  })

  it('HDropdownOptionDefault → _hasChildren=false when option.children is missing or empty', async () => {
    const opt = document.createElement('div')
    document.body.appendChild(opt)
    attachVueInstance(opt, 'HDropdownOptionDefault', { option: { label: 'Solo' } })
    expect((await walkAndGetProps(opt))._hasChildren).toBe(false)
  })

  it('HSelectOption → unpacks node.rawNode + emits _isAccordionParent/_hasSubmenu', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstance(row, 'HSelectOption', {
      node: {
        rawNode: { label: 'Folder', icon: 'folder', children: [{ value: 'c1', label: 'c1' }] },
      },
      selected: false,
      expanded: false,
      focused: false,
    })
    const props = await walkAndGetProps(row)
    expect(props.label).toBe('Folder')
    expect(props.icon).toBe('folder')
    expect(props._isAccordionParent).toBe(true)
    expect(props._hasSubmenu).toBe(false)
  })

  it('HSelectOption → _hasSubmenu=true when childrenAsSubmenu', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstance(row, 'HSelectOption', {
      node: {
        rawNode: {
          label: 'More',
          children: [{ value: 'c1', label: 'c1' }],
          childrenAsSubmenu: true,
        },
      },
      selected: false,
      expanded: false,
      focused: false,
    })
    const props = await walkAndGetProps(row)
    expect(props._isAccordionParent).toBe(false)
    expect(props._hasSubmenu).toBe(true)
  })

  it('HHeroBanner → _buttonLabel handles string and object form', async () => {
    const banner = document.createElement('div')
    document.body.appendChild(banner)
    attachVueInstance(banner, 'HHeroBanner', {
      title: 'Welcome',
      button: 'Get started',
      secondaryButton: { label: 'Learn more', icon: 'info' },
    })
    const props = await walkAndGetProps(banner)
    expect(props._buttonLabel).toBe('Get started')
    expect(props._secondaryButtonLabel).toBe('Learn more')
  })

  it('HSegmentedControl → _segmentItems threads label/icon/state/size per segment', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    attachVueInstance(el, 'HSegmentedControl', {
      modelValue: 'recents',
      size: 'sm',
      items: [
        { label: 'Recents', value: 'recents', icon: 'clock' },
        { label: 'Favorites', value: 'favorites', icon: 'favorite' },
      ],
    })
    const props = await walkAndGetProps(el)
    expect(props._segmentCount).toBe('2')
    const slots = props._segmentItems as Array<Record<string, any>>
    expect(slots).toHaveLength(2)
    // Selected segment matches modelValue.
    expect(slots[0].variantOverrides.State).toBe('Selected')
    expect(slots[1].variantOverrides.State).toBe('Default')
    // Parent size propagates to every segment.
    expect(slots[0].variantOverrides.Size).toBe('sm')
    expect(slots[1].variantOverrides.Size).toBe('sm')
    // Label + icon presence threaded.
    expect(slots[0].slotOverrides.Label).toEqual({ type: 'text', value: 'Recents' })
    expect(slots[0].slotOverrides['hasLeftIcon?']).toEqual({ type: 'boolean', value: true })
    expect(slots[0].slotOverrides['↳ Icon']?.type).toBe('instance-swap')
  })

  it('HAccordion → _buttonLabel handles string and object form', async () => {
    const stringForm = document.createElement('div')
    document.body.appendChild(stringForm)
    attachVueInstance(stringForm, 'HAccordion', { label: 'Settings', button: 'Manage' })
    expect((await walkAndGetProps(stringForm))._buttonLabel).toBe('Manage')

    const objForm = document.createElement('div')
    document.body.appendChild(objForm)
    attachVueInstance(objForm, 'HAccordion', {
      label: 'Settings',
      button: { label: 'Edit', icon: 'pencil', type: 'tertiary-default' },
    })
    expect((await walkAndGetProps(objForm))._buttonLabel).toBe('Edit')
  })

  it('HModal → _hasFooter treats bare noFooter ("") and true as no-footer', async () => {
    // <HModal noFooter> serializes noFooter as '' — must read as "no footer".
    const bare = document.createElement('div')
    document.body.appendChild(bare)
    attachVueInstance(bare, 'HModal', { size: 'md', noFooter: '' })
    expect((await walkAndGetProps(bare))._hasFooter).toBe(false)

    const explicitTrue = document.createElement('div')
    document.body.appendChild(explicitTrue)
    attachVueInstance(explicitTrue, 'HModal', { size: 'md', noFooter: true })
    expect((await walkAndGetProps(explicitTrue))._hasFooter).toBe(false)

    // Default (prop absent) → footer shown.
    const def = document.createElement('div')
    document.body.appendChild(def)
    attachVueInstance(def, 'HModal', { size: 'md' })
    expect((await walkAndGetProps(def))._hasFooter).toBe(true)
  })

  it('HShortcut → _shortcutText pulls from default-slot text', async () => {
    const sc = document.createElement('div')
    document.body.appendChild(sc)
    const instance: any = {
      type: { __name: 'HShortcut', name: 'HShortcut' },
      vnode: { props: { theme: 'Dark' }, el: sc },
      slots: { default: () => [{ children: '⌘K' }] },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(sc as any).__vueParentComponent = instance
    expect((await walkAndGetProps(sc))._shortcutText).toBe('⌘K')
  })

  it('HHeroBanner → _descriptionText pulls from default-slot text (NOT title)', async () => {
    const hb = document.createElement('div')
    document.body.appendChild(hb)
    const instance: any = {
      type: { __name: 'HHeroBanner', name: 'HHeroBanner' },
      vnode: { props: { title: 'Welcome' }, el: hb },
      slots: { default: () => [{ children: 'Get started with our platform' }] },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(hb as any).__vueParentComponent = instance
    const props = await walkAndGetProps(hb)
    expect(props.title).toBe('Welcome')
    expect(props._descriptionText).toBe('Get started with our platform')
  })

  it('HCheckbox → _isIndeterminate=true when input.indeterminate is set', async () => {
    const cb = document.createElement('div')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.indeterminate = true
    cb.appendChild(input)
    document.body.appendChild(cb)
    attachVueInstance(cb, 'HCheckbox', { modelValue: false })
    expect((await walkAndGetProps(cb))._isIndeterminate).toBe(true)
  })

  it('HCheckbox → _isIndeterminate=false when input is in a regular checked/unchecked state', async () => {
    const cb = document.createElement('div')
    const input = document.createElement('input')
    input.type = 'checkbox'
    cb.appendChild(input)
    document.body.appendChild(cb)
    attachVueInstance(cb, 'HCheckbox', { modelValue: true })
    expect((await walkAndGetProps(cb))._isIndeterminate).toBe(false)
  })

  it('HCheckbox → _isIndeterminate from aria-checked="mixed" on root', async () => {
    const cb = document.createElement('div')
    cb.setAttribute('aria-checked', 'mixed')
    document.body.appendChild(cb)
    attachVueInstance(cb, 'HCheckbox', {})
    expect((await walkAndGetProps(cb))._isIndeterminate).toBe(true)
  })

  it('HRadio → _isChecked=true from data-state on root', async () => {
    const r = document.createElement('div')
    r.setAttribute('data-state', 'checked')
    document.body.appendChild(r)
    attachVueInstance(r, 'HRadio', { value: 'a' })
    expect((await walkAndGetProps(r))._isChecked).toBe(true)
  })

  it('HRadio → _isChecked=false when nothing in the subtree signals checked', async () => {
    const r = document.createElement('div')
    document.body.appendChild(r)
    attachVueInstance(r, 'HRadio', { value: 'a' })
    expect((await walkAndGetProps(r))._isChecked).toBe(false)
  })

  it('HRadio → _isChecked from native input.checked', async () => {
    const r = document.createElement('div')
    const input = document.createElement('input')
    input.type = 'radio'
    input.checked = true
    r.appendChild(input)
    document.body.appendChild(r)
    attachVueInstance(r, 'HRadio', { value: 'a' })
    expect((await walkAndGetProps(r))._isChecked).toBe(true)
  })

  it('HAvatar → _imageFill captures the rendered <img> src', async () => {
    const a = document.createElement('div')
    const img = document.createElement('img')
    img.setAttribute('src', 'https://example.com/avatars/huy.jpg')
    a.appendChild(img)
    document.body.appendChild(a)
    attachVueInstance(a, 'HAvatar', { image: 'https://example.com/avatars/huy.jpg' })
    expect((await walkAndGetProps(a))._imageFill).toBe('https://example.com/avatars/huy.jpg')
  })

  it('HAvatar → no _imageFill when there is no <img>', async () => {
    const a = document.createElement('div')
    document.body.appendChild(a)
    attachVueInstance(a, 'HAvatar', { initials: 'HD' })
    expect((await walkAndGetProps(a))._imageFill).toBeUndefined()
  })

  it('HDrawer → _hasActions=true when an `actions` named slot is provided', async () => {
    const dr = document.createElement('div')
    document.body.appendChild(dr)
    const instance: any = {
      type: { __name: 'HDrawer', name: 'HDrawer' },
      vnode: { props: { title: 'Settings' }, el: dr },
      slots: { actions: () => [{ type: 'div', children: 'Save' }] },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(dr as any).__vueParentComponent = instance
    expect((await walkAndGetProps(dr))._hasActions).toBe(true)
  })

  it('HDrawer → _hasActions=false when actions slot is missing or empty', async () => {
    const dr = document.createElement('div')
    document.body.appendChild(dr)
    const instance: any = {
      type: { __name: 'HDrawer', name: 'HDrawer' },
      vnode: { props: { title: 'Settings' }, el: dr },
      slots: {},
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(dr as any).__vueParentComponent = instance
    expect((await walkAndGetProps(dr))._hasActions).toBe(false)
  })

  it('HCopyBox → _hasAdditionalButtons=true when slot is provided', async () => {
    const cb = document.createElement('div')
    document.body.appendChild(cb)
    const instance: any = {
      type: { __name: 'HCopyBox', name: 'HCopyBox' },
      vnode: { props: { text: 'npm install' }, el: cb },
      slots: { additionalButtons: () => [{ type: 'button', children: 'Open' }] },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(cb as any).__vueParentComponent = instance
    expect((await walkAndGetProps(cb))._hasAdditionalButtons).toBe(true)
  })

  it('HCopyBox → _hasAdditionalButtons=false when slot is absent', async () => {
    const cb = document.createElement('div')
    document.body.appendChild(cb)
    const instance: any = {
      type: { __name: 'HCopyBox', name: 'HCopyBox' },
      vnode: { props: { text: 'npm install' }, el: cb },
      slots: {},
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(cb as any).__vueParentComponent = instance
    expect((await walkAndGetProps(cb))._hasAdditionalButtons).toBe(false)
  })

  it('HPopoverOnboarding → _leftButtonLabel / _rightButtonLabel handles both forms', async () => {
    const pop = document.createElement('div')
    document.body.appendChild(pop)
    attachVueInstance(pop, 'HPopoverOnboarding', {
      title: 'Step 1',
      leftButton: { label: 'Skip' },
      rightButton: 'Next',
    })
    const props = await walkAndGetProps(pop)
    expect(props._leftButtonLabel).toBe('Skip')
    expect(props._rightButtonLabel).toBe('Next')
  })
})

describe('walkDom — Phase 5 Task 5.2.E parent-propagation synthetics', () => {
  function attachVueInstanceWithParent(
    el: HTMLElement,
    name: string,
    props: Record<string, unknown>,
    parentName: string,
    parentProps: Record<string, unknown>,
    extraVnodeProps?: Record<string, unknown>,
  ): void {
    const parent: any = {
      type: { __name: parentName, name: parentName },
      props: { ...parentProps },
      vnode: { props: { ...parentProps } },
      parent: null,
      root: null,
      appContext: undefined,
    }
    const instance: any = {
      type: { __name: name, name },
      props: { ...props },
      vnode: { props: { ...props, ...(extraVnodeProps ?? {}) }, el },
      parent,
      root: null,
      appContext: undefined,
    }
    ;(el as any).__vueParentComponent = instance
  }

  async function walkAndGetProps(root: HTMLElement): Promise<Record<string, unknown>> {
    const result = await walkDom(root)
    if (!result.ok) throw new Error('walkDom failed')
    return result.root.vueComponent?.props as Record<string, unknown>
  }

  it('HSelectOption → _checkable propagates from parent HSelect.checkable', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'HSelectOption',
      {},
      'HSelect',
      { checkable: true, modelValue: undefined },
      { node: { rawNode: { label: 'Opt', value: 'opt' } } },
    )
    expect((await walkAndGetProps(row))._checkable).toBe(true)
  })

  it('HSelectOption → _isChecked fires in checkmark mode when option is selected', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'HSelectOption',
      {},
      'HSelect',
      { checkable: false, showCheckmark: true, modelValue: 'a' },
      { node: { rawNode: { label: 'A', value: 'a' } } },
    )
    const props = await walkAndGetProps(row)
    expect(props._isChecked).toBe(true)
    expect(props._checkable).toBe(false)
  })

  it('HSelectOption → _isChecked=false in checkbox mode (delegated to nested Checkbox)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'HSelectOption',
      {},
      'HSelect',
      { checkable: true, showCheckmark: true, modelValue: 'a' },
      { node: { rawNode: { label: 'A', value: 'a' } } },
    )
    expect((await walkAndGetProps(row))._isChecked).toBe(false)
  })

  it('HSelectOption → _isChecked handles multi-select modelValue array', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'HSelectOption',
      {},
      'HSelect',
      { checkable: false, showCheckmark: true, multiple: true, modelValue: ['a', 'b'] },
      { node: { rawNode: { label: 'B', value: 'b' } } },
    )
    expect((await walkAndGetProps(row))._isChecked).toBe(true)
  })

  it('HSelectOption → _state reads DOM data-state', async () => {
    const row = document.createElement('div')
    row.setAttribute('data-state', 'hovered')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'HSelectOption',
      {},
      'HSelect',
      { modelValue: undefined },
      { node: { rawNode: { label: 'x', value: 'x' } } },
    )
    expect((await walkAndGetProps(row))._state).toBe('hovered')
  })

  it('HDropdownOptionDefault → _state reads DOM data-state', async () => {
    const row = document.createElement('div')
    row.setAttribute('data-state', 'active')
    document.body.appendChild(row)
    const instance: any = {
      type: { __name: 'HDropdownOptionDefault', name: 'HDropdownOptionDefault' },
      props: {},
      vnode: { props: { option: { label: 'Save' } }, el: row },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(row as any).__vueParentComponent = instance
    expect((await walkAndGetProps(row))._state).toBe('active')
  })

  it('TreeNode → _showCheckbox propagates from parent HTree.checkable', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { checkable: true, showLine: false },
      { node: { label: 'N', isLeaf: false, children: [{ label: 'c' }], tmNode: { level: 1 } } },
    )
    const props = await walkAndGetProps(row)
    expect(props._showCheckbox).toBe(true)
    expect(props._showVerticalLine).toBe(false)
  })

  it('TreeNode → _showVerticalLine = true only when parent.showLine AND nestLevel > 0', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { showLine: true },
      { node: { label: 'N', isLeaf: true, tmNode: { level: 2 } } },
    )
    expect((await walkAndGetProps(row))._showVerticalLine).toBe(true)
  })

  it('TreeNode → _hasEmptyGap=true on every leaf row (reserves the chevron slot for alignment)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { showLine: false },
      { node: { label: 'Leaf', isLeaf: true, tmNode: { level: 1 } } },
    )
    const props = await walkAndGetProps(row)
    expect(props._hasChild).toBe(false)
    expect(props._hasEmptyGap).toBe(true)
  })

  it('TreeNode → _hasEmptyGap=true even on standalone single-row trees (no siblings)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      {},
      { node: { label: 'Lonely', isLeaf: true, tmNode: { level: 0 } } },
    )
    expect((await walkAndGetProps(row))._hasEmptyGap).toBe(true)
  })

  it('TreeNode → _hasEmptyGap=false on a parent row (chevron already takes the slot)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      {},
      { node: { label: 'self', isLeaf: false, children: [{ label: 'c' }], tmNode: { level: 1 } } },
    )
    expect((await walkAndGetProps(row))._hasEmptyGap).toBe(false)
  })

  it('TreeNode → _isExpanded=true when parent HTree.expandedKeys includes the row key', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { expandedKeys: ['section-a', 'section-b'] },
      { node: { key: 'section-a', label: 'A', isLeaf: false, children: [{}], tmNode: { level: 0 } } },
    )
    expect((await walkAndGetProps(row))._isExpanded).toBe(true)
  })

  it('TreeNode → _isExpanded=false when key absent from parent expandedKeys (avoids defaultVariant leak)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { expandedKeys: ['some-other'] },
      { node: { key: 'section-a', label: 'A', isLeaf: false, children: [{}], tmNode: { level: 0 } } },
    )
    expect((await walkAndGetProps(row))._isExpanded).toBe(false)
  })

  it('TreeNode → _isExpanded=false when no parent HTree (defensive)', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    const instance: any = {
      type: { __name: 'TreeNode', name: 'TreeNode' },
      props: {},
      vnode: { props: { node: { key: 'orphan', label: 'Orphan', isLeaf: true, tmNode: { level: 0 } } }, el: row },
      parent: null,
      root: null,
      appContext: undefined,
    }
    ;(row as any).__vueParentComponent = instance
    expect((await walkAndGetProps(row))._isExpanded).toBe(false)
  })

  it('TreeNode → _nestLevel reads .level directly when node is a TmNode wrapper', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { showLine: true },
      { node: { key: 'child', level: 2, rawNode: { label: 'Child', isLeaf: true } } },
    )
    const props = await walkAndGetProps(row)
    expect(props._nestLevel).toBe('2')
    expect(props._label).toBe('Child')
    expect(props._showVerticalLine).toBe(true)
  })

  it('TreeNode → _showVerticalLine=false on level-0 row even when parent.showLine', async () => {
    const row = document.createElement('div')
    document.body.appendChild(row)
    attachVueInstanceWithParent(
      row,
      'TreeNode',
      {},
      'HTree',
      { showLine: true },
      { node: { label: 'Root', isLeaf: true, tmNode: { level: 0 } } },
    )
    expect((await walkAndGetProps(row))._showVerticalLine).toBe(false)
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

// =============================================================================
// SVG element recursion — the walker used to filter children with
// `instanceof HTMLElement`, silently dropping any inline SVG from cloned
// subtrees. The widened recursion captures both HTML and SVG element
// children, and skips SVG-internal recursion because svgSource carries
// the full XML.
// =============================================================================

const SVG_NS = 'http://www.w3.org/2000/svg'

describe('walkDom — SVG element children', () => {
  it('captures an inline SVG as a child node (previously dropped)', async () => {
    const span = document.createElement('span')
    span.setAttribute('class', 'h-icon')
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', 'M0 0L16 16')
    svg.appendChild(path)
    span.appendChild(svg)
    document.body.appendChild(span)

    const result = await walkDom(span, { includeTextContent: true, includeSvgSource: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.tag).toBe('span')
    expect(result.root.children).toHaveLength(1)
    expect(result.root.children[0]!.tag).toBe('svg')
  })

  it('does not walk SVG internals — svgSource is the source of truth', async () => {
    const wrap = document.createElement('div')
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    const g = document.createElementNS(SVG_NS, 'g')
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', 'M0 0L16 16')
    g.appendChild(path)
    svg.appendChild(g)
    wrap.appendChild(svg)
    document.body.appendChild(wrap)

    const result = await walkDom(wrap, { includeTextContent: true, includeSvgSource: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const svgNode = result.root.children[0]
    expect(svgNode).toBeDefined()
    expect(svgNode!.tag).toBe('svg')
    // The <g>/<path> inside the SVG must NOT be walked as separate nodes —
    // svgSource has the entire XML.
    expect(svgNode!.children).toEqual([])
  })

  it('walks both HTML and SVG element children side by side', async () => {
    const wrap = document.createElement('section')
    const h1 = document.createElement('h1')
    h1.appendChild(document.createTextNode('Title'))
    const svg = document.createElementNS(SVG_NS, 'svg')
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Body'))
    wrap.appendChild(h1)
    wrap.appendChild(svg)
    wrap.appendChild(p)
    document.body.appendChild(wrap)

    const result = await walkDom(wrap, { includeTextContent: true, includeSvgSource: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map(c => c.tag)).toEqual(['h1', 'svg', 'p'])
  })
})

// =============================================================================
// Pseudo-element structural walking — ::before / ::after become synthetic
// FigmaExportNode children using computed pseudo styles + a `content`
// classifier. The renderer treats them like any other node, so designers
// get an editable Figma frame/text/image instead of a raster overlay.
//
// jsdom doesn't implement `getComputedStyle(el, '::before')` — the walker's
// walkPseudoElement catches and returns null in that environment, so these
// integration tests verify the no-pseudo path (returns no synthetic
// children). The classifier + position math have unit-test coverage in
// pseudo-element.spec.ts.
// =============================================================================

describe('walkDom — pseudo-element handling under jsdom', () => {
  it('emits no synthetic pseudo children when jsdom rejects pseudo-element computed styles', async () => {
    // jsdom throws `Not implemented` on getComputedStyle(el, '::before'); the
    // walker's try/catch swallows it and emits no synthetic node. Real
    // browsers exercise the structural-emit path (verified manually + via
    // the unit tests for classifyPseudoContent below).
    const wrap = el('div', { attrs: { class: 'with-tree-line', style: 'width: 200px; height: 24px;' } })
    const result = await walkDom(wrap)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // No DOM children + jsdom no-op on pseudos → empty children array.
    expect(result.root.children).toEqual([])
  })
})

// =============================================================================
// resolvePseudoRect — absolute positioning fidelity. Covers Phase 4f:
//   - percentage offsets (left: 50%, etc.)
//   - stretch-by-insets (top:0; bottom:0; height:auto)
//   - transform: translate(...) baked into emitted x/y
//   - composite: the canonical HTreeNode indent-line shape
// =============================================================================

import { resolvePseudoRect } from './walk-dom'

function fakePseudoStyles(overrides: Partial<Record<string, string>>): CSSStyleDeclaration {
  const defaults: Record<string, string> = {
    position: 'absolute',
    width: 'auto',
    height: 'auto',
    left: 'auto',
    right: 'auto',
    top: 'auto',
    bottom: 'auto',
    borderLeftWidth: '0px',
    borderRightWidth: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    fontWeight: '400',
    fontSize: '16px',
    fontFamily: 'sans-serif',
    lineHeight: 'normal',
    transform: 'none',
    content: '',
  }
  const merged = { ...defaults, ...overrides }
  // Cast through `unknown` — we only consume string fields, not the full
  // CSSStyleDeclaration interface.
  return merged as unknown as CSSStyleDeclaration
}

function fakeParentRect(width: number, height: number): DOMRect {
  return { left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}

describe('resolvePseudoRect — absolute positioning fidelity', () => {
  it('(a) resolves percentage left against parent width', () => {
    const parentRect = fakeParentRect(200, 40)
    const ps = fakePseudoStyles({
      position: 'absolute',
      left: '50%',
      top: '0px',
      width: '10px',
      height: '10px',
    })
    const r = resolvePseudoRect({} as never, ps, { kind: 'box' }, parentRect)
    expect(r).not.toBeNull()
    if (!r) return
    expect(r.x).toBe(100)
    expect(r.y).toBe(0)
    expect(r.w).toBe(10)
    expect(r.h).toBe(10)
  })

  it('(b) stretches height when top:0 + bottom:0 + height:auto', () => {
    const parentRect = fakeParentRect(200, 40)
    const ps = fakePseudoStyles({
      position: 'absolute',
      top: '0px',
      bottom: '0px',
      left: '0px',
      width: '4px',
      height: 'auto',
    })
    const r = resolvePseudoRect({} as never, ps, { kind: 'box' }, parentRect)
    if (!r) return
    expect(r.y).toBe(0)
    expect(r.h).toBe(40)
  })

  it('(c) bakes transform: translateX(-50%) into the emitted x', () => {
    const parentRect = fakeParentRect(200, 40)
    const ps = fakePseudoStyles({
      position: 'absolute',
      left: '50%',
      top: '0px',
      width: '20px',
      height: '10px',
      transform: 'translateX(-50%)',
    })
    const r = resolvePseudoRect({} as never, ps, { kind: 'box' }, parentRect)
    if (!r) return
    // left:50% of 200 = 100; translateX(-50% of 20) = -10 → x = 90.
    expect(r.x).toBe(90)
    expect(r.translateApplied).toBe(true)
  })

  it('(d) composite: HTreeNode indent line (top:0; bottom:0; left:50%; translateX(-50%); border-left)', () => {
    const parentRect = fakeParentRect(16, 24)
    const ps = fakePseudoStyles({
      position: 'absolute',
      top: '0px',
      bottom: '0px',
      left: '50%',
      width: 'auto',
      height: 'auto',
      borderLeftWidth: '1px',
      transform: 'translateX(-50%)',
    })
    const r = resolvePseudoRect({} as never, ps, { kind: 'box' }, parentRect)
    if (!r) return
    // height stretches to parent (24); width is 0 (auto, no insets, no
    // content) + border-left 1 → 1; x = left:50% (8) + translateX(-50% of 1)
    // ≈ 8 - 0.5 → rounds to 8 (or 7 depending on rounding); y = 0.
    expect(r.h).toBe(24)
    expect(r.w).toBe(1)
    expect(r.y).toBe(0)
    expect([7, 8]).toContain(r.x)
    expect(r.translateApplied).toBe(true)
  })

  it('does not set translateApplied when transform is none', () => {
    const parentRect = fakeParentRect(200, 40)
    const ps = fakePseudoStyles({
      position: 'absolute',
      left: '10px',
      top: '5px',
      width: '20px',
      height: '20px',
    })
    const r = resolvePseudoRect({} as never, ps, { kind: 'box' }, parentRect)
    if (!r) return
    expect(r.translateApplied).toBe(false)
  })
})

// =============================================================================
// classifyPseudoContent — pure CSS `content` value classifier.
// =============================================================================

import { classifyPseudoContent } from './walk-dom'

describe('classifyPseudoContent — every CSS content form', () => {
  it('absent: missing, none, normal', () => {
    expect(classifyPseudoContent(undefined).kind).toBe('absent')
    expect(classifyPseudoContent('').kind).toBe('absent')
    expect(classifyPseudoContent('none').kind).toBe('absent')
    expect(classifyPseudoContent('normal').kind).toBe('absent')
  })

  it('box: empty string literal `""` or `\'\'`', () => {
    expect(classifyPseudoContent('""').kind).toBe('box')
    expect(classifyPseudoContent("''").kind).toBe('box')
  })

  it('text: single quoted string (browser resolves attr/counter/quote already)', () => {
    expect(classifyPseudoContent('"→"')).toEqual({ kind: 'text', text: '→' })
    expect(classifyPseudoContent('"My Label"')).toEqual({ kind: 'text', text: 'My Label' })
    // counter() resolves to a number string before getComputedStyle returns it.
    expect(classifyPseudoContent('"3"')).toEqual({ kind: 'text', text: '3' })
    // open-quote resolves to the actual quote char.
    expect(classifyPseudoContent('"\\""')).toEqual({ kind: 'text', text: '"' })
  })

  it('text: unicode hex escape decodes to the actual codepoint', () => {
    // Per CSS spec, `\HEX` consumes one optional whitespace terminator —
    // `"\\2022 "` decodes to `"•"`, not `"• "`. (The space is part of the
    // escape sequence, not the string content.)
    expect(classifyPseudoContent('"\\2022 "')).toEqual({ kind: 'text', text: '•' })
    // Hex escape without trailing whitespace also works.
    expect(classifyPseudoContent('"\\2192"')).toEqual({ kind: 'text', text: '→' })
  })

  it('text: concatenated quoted strings join into one string', () => {
    expect(classifyPseudoContent('"prefix " "suffix"'))
      .toEqual({ kind: 'text', text: 'prefix suffix' })
  })

  it('image: single url() call', () => {
    expect(classifyPseudoContent('url("https://example.com/check.svg")'))
      .toEqual({ kind: 'image', src: 'https://example.com/check.svg' })
    expect(classifyPseudoContent("url('check.svg')"))
      .toEqual({ kind: 'image', src: 'check.svg' })
    expect(classifyPseudoContent('url(check.svg)'))
      .toEqual({ kind: 'image', src: 'check.svg' })
  })

  it('mixed: text + url combined — caller should skip + warn', () => {
    expect(classifyPseudoContent('"prefix " url("badge.svg")').kind).toBe('mixed')
  })
})

// =============================================================================
// hasUnsupportedFilter — only drop-shadow + blur are renderer-supported.
// =============================================================================

import { hasUnsupportedFilter } from './walk-dom'

describe('hasUnsupportedFilter', () => {
  it('returns false for none / empty / blur / drop-shadow / both combined', () => {
    expect(hasUnsupportedFilter('none')).toBe(false)
    expect(hasUnsupportedFilter('')).toBe(false)
    expect(hasUnsupportedFilter('blur(4px)')).toBe(false)
    expect(hasUnsupportedFilter('drop-shadow(2px 2px 4px black)')).toBe(false)
    expect(hasUnsupportedFilter('blur(2px) drop-shadow(1px 1px 2px black)')).toBe(false)
  })

  it('returns true when any unsupported function is present', () => {
    expect(hasUnsupportedFilter('grayscale(0.5)')).toBe(true)
    expect(hasUnsupportedFilter('brightness(1.2)')).toBe(true)
    expect(hasUnsupportedFilter('contrast(0.8)')).toBe(true)
    expect(hasUnsupportedFilter('saturate(2)')).toBe(true)
    expect(hasUnsupportedFilter('hue-rotate(90deg)')).toBe(true)
    expect(hasUnsupportedFilter('invert(1)')).toBe(true)
    expect(hasUnsupportedFilter('sepia(0.5)')).toBe(true)
    // Mixed: even one unsupported makes the whole filter unsupported.
    expect(hasUnsupportedFilter('blur(2px) grayscale(0.5)')).toBe(true)
  })

  it('handles paren-nested colors inside drop-shadow without confusion', () => {
    expect(hasUnsupportedFilter('drop-shadow(2px 2px 4px rgba(0, 0, 0, 0.4))')).toBe(false)
  })
})

// =============================================================================
// recognizePrimitiveColorTokens — raw Tailwind palette fallback.
// =============================================================================

import { recognizeSemanticTokens } from '../handoff/design-system-context'

// =============================================================================
// Text-token inheritance — CSS color/font cascade from ancestor classes down
// to the text-bearing descendant. Without this, `<div class="text-gray-700">
// <p>hi</p></div>` would leave the P's text rendering as raw rgb because the
// renderer skips `color` tokens on FRAME nodes and P has no own class.
// =============================================================================

describe('walkDom — text-token inheritance', () => {
  function findByTag(node: FigmaExportNode, tag: string): FigmaExportNode | null {
    if (node.tag === tag) return node
    for (const child of node.children) {
      const hit = findByTag(child, tag)
      if (hit) return hit
    }
    return null
  }

  it('propagates a `color` token from a parent class to the text-bearing descendant', async () => {
    // <div class="text-gray-700"><p>hello</p></div>
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('hello'))
    const wrapper = el('div', { attrs: { class: 'text-gray-700' }, children: [p] })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = findByTag(result.root, 'p')
    expect(pNode).not.toBeNull()
    const colorToken = pNode!.tokens?.find(t => t.cssProperty === 'color')
    expect(colorToken).toBeDefined()
    expect(colorToken?.tokenName).toBe('Light/Gray/700')
  })

  it('own color class on the text-bearing element wins over an inherited one', async () => {
    // <div class="text-gray-700"><p class="text-blue-500">hello</p></div>
    const p = document.createElement('p')
    p.setAttribute('class', 'text-blue-500')
    p.appendChild(document.createTextNode('hello'))
    const wrapper = el('div', { attrs: { class: 'text-gray-700' }, children: [p] })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = findByTag(result.root, 'p')
    const colorTokens = (pNode!.tokens ?? []).filter(t => t.cssProperty === 'color')
    expect(colorTokens.length).toBe(1)
    expect(colorTokens[0]?.tokenName).toBe('Light/Blue/500')
  })

  it('cascade reaches through multiple intermediate elements with no own color', async () => {
    // <div class="text-gray-700"><div><div><p>hello</p></div></div></div>
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('hello'))
    const inner = document.createElement('div')
    inner.appendChild(p)
    const middle = document.createElement('div')
    middle.appendChild(inner)
    const wrapper = el('div', { attrs: { class: 'text-gray-700' }, children: [middle] })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = findByTag(result.root, 'p')
    const colorToken = pNode!.tokens?.find(t => t.cssProperty === 'color')
    expect(colorToken?.tokenName).toBe('Light/Gray/700')
  })

  it('nearer ancestor wins over more distant one (CSS nearest-class rule)', async () => {
    // <div class="text-blue-500"><div class="text-gray-700"><p>hi</p></div></div>
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('hi'))
    const inner = document.createElement('div')
    inner.setAttribute('class', 'text-gray-700')
    inner.appendChild(p)
    const wrapper = el('div', { attrs: { class: 'text-blue-500' }, children: [inner] })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = findByTag(result.root, 'p')
    const colorToken = pNode!.tokens?.find(t => t.cssProperty === 'color')
    expect(colorToken?.tokenName).toBe('Light/Gray/700')
  })

  it('does not attach a color token to elements with no direct text', async () => {
    // The inner empty <span> should NOT receive an inherited color token,
    // only the text-bearing P should.
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('hi'))
    const emptySpan = document.createElement('span')
    const wrapper = el('div', {
      attrs: { class: 'text-gray-700' },
      children: [emptySpan, p],
    })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const spanNode = findByTag(result.root, 'span')
    expect(spanNode!.tokens?.find(t => t.cssProperty === 'color')).toBeUndefined()
    const pNode = findByTag(result.root, 'p')
    expect(pNode!.tokens?.find(t => t.cssProperty === 'color')?.tokenName).toBe('Light/Gray/700')
  })

  it('also propagates semantic color tokens (text-default), not just primitives', async () => {
    // text-default is an HDS semantic token. Same cascade path covers it.
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('hi'))
    const wrapper = el('div', { attrs: { class: 'text-default' }, children: [p] })

    const result = await walkDom(wrapper, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const pNode = findByTag(result.root, 'p')
    expect(pNode!.tokens?.find(t => t.cssProperty === 'color')?.tokenName).toBe('text/default')
  })
})

describe('recognizeSemanticTokens — primitive color fallback', () => {
  it('maps `text-gray-700` to `Light/Gray/700`', () => {
    expect(recognizeSemanticTokens(['text-gray-700']))
      .toEqual([{ class: 'text-gray-700', tokenName: 'Light/Gray/700', cssProperty: 'color' }])
  })

  it('maps `bg-blue-500` to `Light/Blue/500`', () => {
    expect(recognizeSemanticTokens(['bg-blue-500']))
      .toEqual([{ class: 'bg-blue-500', tokenName: 'Light/Blue/500', cssProperty: 'background-color' }])
  })

  it('maps `border-red-300` to `Light/Red/300`', () => {
    expect(recognizeSemanticTokens(['border-red-300']))
      .toEqual([{ class: 'border-red-300', tokenName: 'Light/Red/300', cssProperty: 'border-color' }])
  })

  it('semantic match wins over primitive when both could apply', () => {
    // `text-default` is in HDS textColors, so it should NOT fall through to
    // primitive even though it superficially matches the pattern.
    const tokens = recognizeSemanticTokens(['text-default'])
    expect(tokens.length).toBe(1)
    expect(tokens[0]?.tokenName).toBe('text-default')
  })

  it('ignores unknown palettes (e.g. `text-mauve-400`)', () => {
    expect(recognizeSemanticTokens(['text-mauve-400'])).toEqual([])
  })

  it('ignores out-of-range shades (e.g. `text-gray-1000`)', () => {
    expect(recognizeSemanticTokens(['text-gray-1000'])).toEqual([])
  })
})

// =============================================================================
// Phase 2b — rich-text inline-flow predicates and helpers
// =============================================================================

import { hasVisibleBoxStyling } from './walk-dom'

function styleFor(target: HTMLElement, css: Record<string, string>): CSSStyleDeclaration {
  for (const [k, v] of Object.entries(css)) {
    ;(target.style as unknown as Record<string, string>)[k] = v
  }
  return window.getComputedStyle(target)
}

describe('hasVisibleBoxStyling', () => {
  it('returns false for an unstyled span', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, {}))).toBe(false)
  })

  it('returns true when background-color is opaque', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { backgroundColor: 'rgb(255, 0, 0)' }))).toBe(true)
  })

  it('returns false for transparent background', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { backgroundColor: 'rgba(0, 0, 0, 0)' }))).toBe(false)
  })

  it('returns true for any padding side > 0', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { paddingLeft: '4px' }))).toBe(true)
  })

  it('returns true for border radius', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { borderTopLeftRadius: '4px' }))).toBe(true)
  })

  it('returns true for box shadow', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { boxShadow: '0 1px 2px rgba(0,0,0,0.1)' }))).toBe(true)
  })

  it('returns true for any border width > 0', () => {
    const span = el('span', { text: 'x' })
    expect(hasVisibleBoxStyling(styleFor(span, { borderLeftWidth: '1px', borderLeftStyle: 'solid' }))).toBe(true)
  })
})

import { isTextRangeEligible, NON_TEXT_ELEMENTS } from './walk-dom'

describe('isTextRangeEligible', () => {
  it('returns true for a plain unstyled span', () => {
    const span = el('span', { text: 'x' })
    expect(isTextRangeEligible(span, window.getComputedStyle(span))).toBe(true)
  })

  it('returns false for svg', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.appendChild(svg as unknown as Node)
    expect(isTextRangeEligible(svg as unknown as Element, window.getComputedStyle(svg as unknown as Element))).toBe(false)
  })

  it('returns false for img', () => {
    const img = el('img')
    expect(isTextRangeEligible(img, window.getComputedStyle(img))).toBe(false)
  })

  it('returns true for a bare text-only button (inline text link)', () => {
    // A <button> used as an inline link — only text, no box paint — folds
    // into a styled text run rather than a standalone node.
    const button = el('button', { text: 'Learn more' })
    expect(isTextRangeEligible(button, window.getComputedStyle(button))).toBe(true)
  })

  it('returns false for a button with visible box styling', () => {
    const button = el('button', { text: 'Save' })
    ;(button.style as unknown as Record<string, string>).backgroundColor = 'rgb(27, 124, 228)'
    expect(isTextRangeEligible(button, window.getComputedStyle(button))).toBe(false)
  })

  it('returns false for a button containing a non-text element (icon)', () => {
    const button = el('button', { text: 'Filter' })
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    button.appendChild(svg as unknown as Node)
    expect(isTextRangeEligible(button, window.getComputedStyle(button))).toBe(false)
  })

  it('returns false when box styling is visible', () => {
    const span = el('span', { text: 'x' })
    ;(span.style as unknown as Record<string, string>).backgroundColor = 'rgb(255, 0, 0)'
    expect(isTextRangeEligible(span, window.getComputedStyle(span))).toBe(false)
  })

  it('exposes NON_TEXT_ELEMENTS with the expected tags', () => {
    expect(NON_TEXT_ELEMENTS.has('svg')).toBe(true)
    expect(NON_TEXT_ELEMENTS.has('img')).toBe(true)
    expect(NON_TEXT_ELEMENTS.has('button')).toBe(true)
    expect(NON_TEXT_ELEMENTS.has('span')).toBe(false)
  })
})

import { isInlineFlowContainer, allInlineChildrenAreTextRangeEligible } from './walk-dom'

describe('isInlineFlowContainer', () => {
  it('returns true for <p>text <span>foo</span></p>', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('text '))
    const span = document.createElement('span')
    span.appendChild(document.createTextNode('foo'))
    p.appendChild(span)
    document.body.appendChild(p)
    expect(isInlineFlowContainer(p)).toBe(true)
  })

  it('returns false when a block child is present', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('text'))
    const div = document.createElement('div')
    p.appendChild(div)
    document.body.appendChild(p)
    expect(isInlineFlowContainer(p)).toBe(false)
  })

  it('returns true for <p><span>a</span><span>b</span></p> (all-inline, no direct text)', () => {
    const p = document.createElement('p')
    const a = document.createElement('span'); a.appendChild(document.createTextNode('a'))
    const b = document.createElement('span'); b.appendChild(document.createTextNode('b'))
    p.appendChild(a); p.appendChild(b)
    document.body.appendChild(p)
    expect(isInlineFlowContainer(p)).toBe(true)
  })

  it('returns false for a bare div with no children', () => {
    const div = el('div')
    expect(isInlineFlowContainer(div)).toBe(false)
  })

  it('ignores whitespace-only text nodes when classifying', () => {
    const div = document.createElement('div')
    div.appendChild(document.createTextNode('   '))
    document.body.appendChild(div)
    expect(isInlineFlowContainer(div)).toBe(false)
  })
})

describe('allInlineChildrenAreTextRangeEligible', () => {
  it('returns true when only spans + text are children', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('text '))
    const span = document.createElement('span')
    span.appendChild(document.createTextNode('foo'))
    p.appendChild(span)
    document.body.appendChild(p)
    expect(allInlineChildrenAreTextRangeEligible(p)).toBe(true)
  })

  it('returns false when an inline svg is present', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('text '))
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    p.appendChild(svg as unknown as Node)
    document.body.appendChild(p)
    expect(allInlineChildrenAreTextRangeEligible(p)).toBe(false)
  })

  it('returns false when a span has visible box styling', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('text '))
    const span = document.createElement('span')
    ;(span.style as unknown as Record<string, string>).backgroundColor = 'rgb(0, 255, 0)'
    span.appendChild(document.createTextNode('pill'))
    p.appendChild(span)
    document.body.appendChild(p)
    expect(allInlineChildrenAreTextRangeEligible(p)).toBe(false)
  })

  it('recurses into nested phrasing descendants', () => {
    const p = document.createElement('p')
    const outer = document.createElement('span')
    const inner = document.createElement('strong')
    ;(inner.style as unknown as Record<string, string>).backgroundColor = 'rgb(255, 0, 0)'
    inner.appendChild(document.createTextNode('x'))
    outer.appendChild(inner)
    p.appendChild(outer)
    document.body.appendChild(p)
    expect(allInlineChildrenAreTextRangeEligible(p)).toBe(false)
  })
})

import { buildSegments } from './walk-dom'

describe('buildSegments — flat text', () => {
  it('returns one segment for a bare text node', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Hello world'))
    document.body.appendChild(p)
    const segments = buildSegments(p)
    expect(segments).toHaveLength(1)
    expect(segments[0]!.text).toBe('Hello world')
  })

  it('produces one segment per inline child, preserving order', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Welcome, '))
    const span = document.createElement('span')
    span.appendChild(document.createTextNode('Hung'))
    p.appendChild(span)
    p.appendChild(document.createTextNode('!'))
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments.map(s => s.text)).toEqual(['Welcome, ', 'Hung', '!'])
  })

  it('carries the segment-owning element computed style', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    ;(strong.style as unknown as Record<string, string>).fontWeight = '700'
    strong.appendChild(document.createTextNode('world'))
    p.appendChild(strong)
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments).toHaveLength(2)
    expect(segments[1]!.computed.fontWeight).toBe(700)
  })

  it('recurses through nested phrasing elements', () => {
    const p = document.createElement('p')
    const outer = document.createElement('span')
    const inner = document.createElement('strong')
    inner.appendChild(document.createTextNode('bold inside span'))
    outer.appendChild(inner)
    p.appendChild(outer)
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments).toHaveLength(1)
    expect(segments[0]!.text).toBe('bold inside span')
  })
})

describe('buildSegments — <br> and <a href>', () => {
  it('emits a \\n segment for <br>', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Line one'))
    p.appendChild(document.createElement('br'))
    p.appendChild(document.createTextNode('Line two'))
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments.map(s => s.text)).toEqual(['Line one', '\n', 'Line two'])
  })

  it('propagates href from <a> ancestor onto descendant segments', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('See '))
    const a = document.createElement('a')
    a.setAttribute('href', 'https://example.com')
    a.appendChild(document.createTextNode('docs'))
    p.appendChild(a)
    p.appendChild(document.createTextNode(' for more.'))
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments).toHaveLength(3)
    expect(segments[0]!.href).toBeUndefined()
    expect(segments[1]!.text).toBe('docs')
    expect(segments[1]!.href).toBe('https://example.com')
    expect(segments[2]!.href).toBeUndefined()
  })

  it('href on outer <a> propagates through nested phrasing', () => {
    const p = document.createElement('p')
    const a = document.createElement('a')
    a.setAttribute('href', 'https://h.io')
    const strong = document.createElement('strong')
    strong.appendChild(document.createTextNode('bold link'))
    a.appendChild(strong)
    p.appendChild(a)
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments).toHaveLength(1)
    expect(segments[0]!.text).toBe('bold link')
    expect(segments[0]!.href).toBe('https://h.io')
  })

  it('collapses Vue template indentation whitespace per CSS white-space normal', () => {
    // Mimics a real DOM `<p>\n  Welcome back,\n  <span>Hung</span>\n  ! ...\n</p>` —
    // each text node has leading/trailing newlines + indentation from the
    // template, which the browser collapses at layout time but DOM preserves
    // verbatim. Walker must normalize before emitting segments.
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('\n        Welcome back,\n        '))
    const span = document.createElement('span')
    span.appendChild(document.createTextNode('Hung'))
    p.appendChild(span)
    p.appendChild(document.createTextNode('\n        ! Read on.\n      '))
    document.body.appendChild(p)

    const segments = buildSegments(p)
    // First segment leading whitespace trimmed at paragraph edge.
    // Cross-boundary dedup removes the duplicate space.
    expect(segments.map(s => s.text)).toEqual([
      'Welcome back, ',
      'Hung',
      ' ! Read on.',
    ])
  })

  it('drops segments that become empty after whitespace normalization', () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('\n      '))  // pure whitespace at start
    const span = document.createElement('span')
    span.appendChild(document.createTextNode('Hi'))
    p.appendChild(span)
    p.appendChild(document.createTextNode('\n    '))    // pure whitespace at end
    document.body.appendChild(p)

    const segments = buildSegments(p)
    expect(segments).toHaveLength(1)
    expect(segments[0]!.text).toBe('Hi')
  })
})

import { measureLines } from './walk-dom'

function stubRect(target: Element, rect: { x: number; y: number; w: number; h: number }) {
  const dom = {
    left: rect.x, top: rect.y, right: rect.x + rect.w, bottom: rect.y + rect.h,
    width: rect.w, height: rect.h, x: rect.x, y: rect.y, toJSON: () => ({}),
  } as DOMRect
  ;(target as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => dom
}

// Per-text-node range stubs. measureLines:
//   1. Probes range.selectNodeContents(textNode).getBoundingClientRect() to
//      decide whether layout info is available (jsdom returns 0×0).
//   2. If yes, iterates per-character via Range.setStart+setEnd and groups by
//      Math.round(top).
// This helper stubs the whole-node Range to a single given rect AND makes
// every per-character Range return that same rect, so the text node lands
// on one line at that position. Intra-node line wrapping is exercised in
// real-browser smoke (Task 19).
const stubbedRanges = new WeakMap<Node, { x: number; y: number; w: number; h: number }>()
let rangeStubsInstalled = false

function installRangeStubs() {
  if (rangeStubsInstalled) return
  rangeStubsInstalled = true
  const origBCR = Range.prototype.getBoundingClientRect
  const origCR = Range.prototype.getClientRects
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const stub = stubbedRanges.get(this.startContainer)
    if (stub && this.endContainer === this.startContainer) {
      return {
        left: stub.x, top: stub.y, right: stub.x + stub.w, bottom: stub.y + stub.h,
        width: stub.w, height: stub.h, x: stub.x, y: stub.y, toJSON: () => ({}),
      } as DOMRect
    }
    return origBCR.call(this)
  } as typeof Range.prototype.getBoundingClientRect
  Range.prototype.getClientRects = function (this: Range) {
    const stub = stubbedRanges.get(this.startContainer)
    if (stub && this.endContainer === this.startContainer) {
      return [{
        left: stub.x, top: stub.y, right: stub.x + stub.w, bottom: stub.y + stub.h,
        width: stub.w, height: stub.h, x: stub.x, y: stub.y, toJSON: () => ({}),
      }] as unknown as DOMRectList
    }
    return origCR.call(this)
  } as typeof Range.prototype.getClientRects
}

function stubTextRect(node: Node, rect: { x: number; y: number; w: number; h: number }) {
  installRangeStubs()
  stubbedRanges.set(node, rect)
}

describe('measureLines — single line', () => {
  it('groups one text node + one inline-block element on a single line', async () => {
    const p = document.createElement('p')
    const t1 = document.createTextNode('You earned ')
    const pill = document.createElement('span')
    ;(pill.style as unknown as Record<string, string>).backgroundColor = 'rgb(0, 200, 0)'
    pill.appendChild(document.createTextNode('5 points'))
    const t2 = document.createTextNode(' today')
    p.appendChild(t1); p.appendChild(pill); p.appendChild(t2)
    document.body.appendChild(p)

    stubRect(p, { x: 0, y: 0, w: 300, h: 20 })
    stubRect(pill, { x: 80, y: 0, w: 60, h: 20 })
    stubTextRect(t1, { x: 0, y: 0, w: 80, h: 20 })
    stubTextRect(t2, { x: 140, y: 0, w: 60, h: 20 })

    const lines = await measureLines(p)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.items).toHaveLength(3)
    expect(lines[0]!.items[0]!.kind).toBe('text')
    expect(lines[0]!.items[1]!.kind).toBe('inline')
    expect(lines[0]!.items[2]!.kind).toBe('text')
  })
})

describe('measureLines — DOMRect regression', () => {
  // Real browsers return DOMRect instances where left/top/right/bottom are
  // prototype getters, not own properties. The original implementation used
  // `{ ...rect }` which dropped those getters, leaked undefined → NaN →
  // null (via JSON.stringify) → validator failure. Stub that real shape
  // here so jsdom catches future regressions.
  it('produces numeric line.rect even when getBoundingClientRect returns a DOMRect-like with prototype getters', async () => {
    const p = document.createElement('p')
    const t1 = document.createTextNode('Status: ')
    const pill = document.createElement('span')
    ;(pill.style as unknown as Record<string, string>).backgroundColor = 'rgb(0,200,0)'
    pill.appendChild(document.createTextNode('OK'))
    p.appendChild(t1); p.appendChild(pill)
    document.body.appendChild(p)

    stubRect(p, { x: 0, y: 0, w: 200, h: 20 })
    // DOMRect-style: getters only, no own left/top/right/bottom.
    const pillRectProto = Object.create(null, {
      left: { get: () => 60 }, top: { get: () => 0 },
      right: { get: () => 90 }, bottom: { get: () => 20 },
      x: { get: () => 60, enumerable: true },
      y: { get: () => 0, enumerable: true },
      width: { get: () => 30, enumerable: true },
      height: { get: () => 20, enumerable: true },
    })
    ;(pill as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => pillRectProto as DOMRect
    stubTextRect(t1, { x: 0, y: 0, w: 50, h: 20 })

    const lines = await measureLines(p)
    expect(lines).toHaveLength(1)
    // All four rect fields must be real finite numbers — the regression was
    // them coming back as NaN (which JSON-serializes to null and breaks the
    // validator).
    expect(Number.isFinite(lines[0]!.rect.x)).toBe(true)
    expect(Number.isFinite(lines[0]!.rect.y)).toBe(true)
    expect(Number.isFinite(lines[0]!.rect.w)).toBe(true)
    expect(Number.isFinite(lines[0]!.rect.h)).toBe(true)
  })
})

describe('measureLines — multi-line bucketing', () => {
  it('places an inline pill on the line where its bounding rect lands', async () => {
    const p = document.createElement('p')
    const t1 = document.createTextNode('Status: ')
    const pill = document.createElement('span')
    ;(pill.style as unknown as Record<string, string>).backgroundColor = 'rgb(0,200,0)'
    pill.appendChild(document.createTextNode('OK'))
    const t2 = document.createTextNode(' for now.')
    p.appendChild(t1); p.appendChild(pill); p.appendChild(t2)
    document.body.appendChild(p)

    stubRect(p, { x: 0, y: 0, w: 200, h: 40 })
    stubRect(pill, { x: 0, y: 20, w: 30, h: 20 })
    stubTextRect(t1, { x: 0, y: 0, w: 50, h: 20 })
    stubTextRect(t2, { x: 30, y: 20, w: 70, h: 20 })

    const lines = await measureLines(p)
    expect(lines).toHaveLength(2)
    expect(lines[0]!.items).toHaveLength(1)
    expect(lines[1]!.items).toHaveLength(2)
    expect(lines[1]!.items[0]!.kind).toBe('inline')
  })

  it('buckets rects whose top differs by <=1px into the same line', async () => {
    const p = document.createElement('p')
    const t1 = document.createTextNode('a')
    const t2 = document.createTextNode('b')
    p.appendChild(t1); p.appendChild(t2)
    document.body.appendChild(p)
    stubRect(p, { x: 0, y: 0, w: 100, h: 20 })
    stubTextRect(t1, { x: 0, y: 0, w: 10, h: 20 })
    stubTextRect(t2, { x: 10, y: 0.7, w: 10, h: 20 })

    const lines = await measureLines(p)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.items).toHaveLength(2)
  })
})

// Intra-text-node line wrapping (a single Text node breaking across multiple
// lines mid-content) is exercised in the real-browser smoke test in Task 19.
// jsdom returns 0x0 from every layout call, and per-character Range rect
// stubbing is too verbose to be useful at this level.

describe('walkDom — richText emission', () => {
  it('emits richText.segments for a pure-text paragraph', async () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('Hello '))
    const strong = document.createElement('strong')
    strong.appendChild(document.createTextNode('world'))
    p.appendChild(strong)
    document.body.appendChild(p)

    const result = await walkDom(p, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.richText?.kind).toBe('segments')
    if (result.root.richText?.kind !== 'segments') return
    expect(result.root.richText.segments.map(s => s.text)).toEqual(['Hello ', 'world'])
    expect(result.root.children).toEqual([])
  })

  it('emits richText.lines for a paragraph with a pill', async () => {
    const p = document.createElement('p')
    p.appendChild(document.createTextNode('See '))
    const pill = document.createElement('span')
    ;(pill.style as unknown as Record<string, string>).backgroundColor = 'rgb(0,200,0)'
    pill.appendChild(document.createTextNode('badge'))
    p.appendChild(pill)
    document.body.appendChild(p)

    stubRect(p, { x: 0, y: 0, w: 100, h: 20 })
    stubRect(pill, { x: 30, y: 0, w: 40, h: 20 })
    stubTextRect(p.childNodes[0]!, { x: 0, y: 0, w: 30, h: 20 })

    const result = await walkDom(p, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.richText?.kind).toBe('lines')
    expect(result.root.children).toEqual([])
  })

  it('falls through to existing behavior when a block child is present', async () => {
    const wrap = document.createElement('p')
    wrap.appendChild(document.createTextNode('text'))
    const block = document.createElement('div')
    wrap.appendChild(block)
    document.body.appendChild(wrap)

    const result = await walkDom(wrap, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.richText).toBeUndefined()
    expect(result.root.children.length).toBeGreaterThan(0)
  })

  it('does not emit richText on a leaf element with only direct text', async () => {
    const span = el('span', { text: 'just text' })
    const result = await walkDom(span, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.richText).toBeUndefined()
    expect(result.root.text).toBe('just text')
  })
})

describe('buildSegments — color token inheritance', () => {
  it('drops inherited color token when child computed color differs', () => {
    const p = document.createElement('p')
    ;(p.style as unknown as Record<string, string>).color = 'rgb(55, 65, 81)'
    p.appendChild(document.createTextNode('Normal text '))
    const badge = document.createElement('span')
    ;(badge.style as unknown as Record<string, string>).color = 'rgb(0, 128, 0)'
    badge.appendChild(document.createTextNode('+12%'))
    p.appendChild(badge)
    document.body.appendChild(p)

    const inheritedTokens = [{ cssProperty: 'color', tokenName: 'text/default' }]
    const segments = buildSegments(p, undefined, inheritedTokens, 'rgb(55, 65, 81)')

    expect(segments).toHaveLength(2)
    expect(segments[0]!.text).toBe('Normal text ')
    expect(segments[0]!.tokens).toContainEqual({ cssProperty: 'color', tokenName: 'text/default' })
    expect(segments[1]!.text).toBe('+12%')
    expect(segments[1]!.tokens ?? []).not.toContainEqual({ cssProperty: 'color', tokenName: 'text/default' })
  })

  it('keeps inherited color token when child computed color matches', () => {
    const p = document.createElement('p')
    ;(p.style as unknown as Record<string, string>).color = 'rgb(55, 65, 81)'
    p.appendChild(document.createTextNode('Same '))
    const span = document.createElement('span')
    ;(span.style as unknown as Record<string, string>).color = 'rgb(55, 65, 81)'
    span.appendChild(document.createTextNode('color'))
    p.appendChild(span)
    document.body.appendChild(p)

    const inheritedTokens = [{ cssProperty: 'color', tokenName: 'text/default' }]
    const segments = buildSegments(p, undefined, inheritedTokens, 'rgb(55, 65, 81)')

    expect(segments).toHaveLength(2)
    expect(segments[0]!.tokens).toContainEqual({ cssProperty: 'color', tokenName: 'text/default' })
    expect(segments[1]!.tokens).toContainEqual({ cssProperty: 'color', tokenName: 'text/default' })
  })

  it('walkNode (inline-block pill) drops inherited color token when computed color differs', async () => {
    // Repro: <p class="text-default">
    //   text + <span class="ai-pill ai-pill-green" style="color: rgb(21,128,61)">+12.4%</span>
    // </p>
    // The pill is an inline-block (box-styled), so it goes through path B's
    // walkNode for inline items — not the segments path. The pill must NOT
    // inherit the parent's text/default color token.
    const p = document.createElement('p')
    ;(p.style as unknown as Record<string, string>).color = 'rgb(33, 35, 39)'
    p.appendChild(document.createTextNode('Total revenue '))
    const pill = document.createElement('span')
    ;(pill.style as unknown as Record<string, string>).display = 'inline-block'
    ;(pill.style as unknown as Record<string, string>).backgroundColor = 'rgb(220, 252, 231)'
    ;(pill.style as unknown as Record<string, string>).color = 'rgb(21, 128, 61)'
    ;(pill.style as unknown as Record<string, string>).padding = '1px 6px'
    ;(pill.style as unknown as Record<string, string>).borderRadius = '4px'
    pill.appendChild(document.createTextNode('+12.4%'))
    p.appendChild(pill)
    document.body.appendChild(p)

    stubRect(p, { x: 0, y: 0, w: 400, h: 20 })
    stubRect(pill, { x: 100, y: 0, w: 60, h: 20 })
    stubTextRect(p.childNodes[0]!, { x: 0, y: 0, w: 100, h: 20 })

    const result = await walkDom(p, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // The pill is a kind: 'inline' item inside the paragraph's richText.lines.
    expect(result.root.richText?.kind).toBe('lines')
    if (result.root.richText?.kind !== 'lines') return

    // Find the pill node
    let pillNode: FigmaExportNode | undefined
    for (const line of result.root.richText.lines) {
      for (const item of line.items) {
        if (item.kind === 'inline' && item.node.tag === 'span') {
          pillNode = item.node
        }
      }
    }
    expect(pillNode).toBeDefined()
    // The pill must not carry an inherited color token because its computed
    // color (green) differs from the ancestor's (text-default dark gray).
    const pillColorToken = pillNode?.tokens?.find(t => t.cssProperty === 'color')
    expect(pillColorToken).toBeUndefined()
  })
})

// List marker tests require real browser CSS cascade — jsdom doesn't compute
// list-style-type from the cascade, so walkListMarker returns null. The marker
// feature is verified through real browser smoke tests (Task 19).

describe('walkDom — richText children array structure', () => {
  it('preserves children array for richText nodes (for markers in real browser)', async () => {
    const ul = document.createElement('ul')
    const li = document.createElement('li')
    li.appendChild(document.createTextNode('Item with '))
    const bold = document.createElement('strong')
    bold.appendChild(document.createTextNode('bold'))
    li.appendChild(bold)
    ul.appendChild(li)
    document.body.appendChild(ul)

    stubRect(ul, { x: 0, y: 0, w: 200, h: 30 })
    stubRect(li, { x: 20, y: 0, w: 180, h: 30 })
    stubRect(bold, { x: 80, y: 0, w: 30, h: 20 })
    stubTextRect(li.childNodes[0]!, { x: 20, y: 0, w: 60, h: 20 })

    const result = await walkDom(ul, { includeTextContent: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const liNode = result.root.children[0]
    expect(liNode).toBeDefined()
    expect(liNode?.richText).toBeDefined()
    // Children array exists for rich text nodes (contains marker in real browser)
    expect(Array.isArray(liNode?.children)).toBe(true)
  })
})

describe('walkDom — align-self capture (Phase 5 Task 5.6)', () => {
  it('captures align-self when set to a non-auto value', async () => {
    const child = document.createElement('div')
    child.style.alignSelf = 'stretch'
    const parent = el('div', { children: [child] })
    parent.style.display = 'flex'
    parent.style.flexDirection = 'column'

    const result = await walkDom(parent)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children[0]?.computed.alignSelf).toBe('stretch')
  })

  it('omits align-self when computed value is auto', async () => {
    const child = document.createElement('div')
    const parent = el('div', { children: [child] })
    parent.style.display = 'flex'

    const result = await walkDom(parent)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children[0]?.computed.alignSelf).toBeUndefined()
  })
})

describe('walkDom — inline-flow keeps box-styled inline descendants as nodes', () => {
  it('does not flatten an inline-flex wrapper around a bordered chip + icon into plain text', async () => {
    // Mirrors the HDS "+ Context" chip: tooltip(block) → group(inline-flex, no
    // box styling) → pill(inline-flex, border + bg-white + radius) → [svg, text].
    // The path-B (measureLines) per-child check must look at the whole inline
    // subtree, not just the wrapper — otherwise the pill + icon collapse to the
    // plain text "Context".
    const tooltip = document.createElement('div') // block container
    const group = document.createElement('div')
    group.style.display = 'inline-flex'
    const pill = document.createElement('div')
    pill.style.display = 'inline-flex'
    pill.style.backgroundColor = 'rgb(255, 255, 255)'
    pill.style.borderRadius = '9999px'
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const label = document.createElement('span')
    label.appendChild(document.createTextNode('Context'))
    pill.appendChild(icon)
    pill.appendChild(label)
    group.appendChild(pill)
    tooltip.appendChild(group)
    document.body.appendChild(tooltip)

    const result = await walkDom(tooltip, { includeTextContent: true })
    if (!result.ok) throw new Error('walkDom failed')

    // Collect every node (children + richText inline items).
    const all: FigmaExportNode[] = []
    const visit = (n: FigmaExportNode): void => {
      all.push(n)
      for (const c of n.children ?? []) visit(c)
      const rt = n.richText
      if (rt && rt.kind === 'lines') {
        for (const line of rt.lines) {
          for (const item of line.items) {
            if (item.kind === 'inline') visit(item.node)
          }
        }
      }
    }
    visit(result.root)

    // The bordered pill (bg white) must survive as a real node, not collapse
    // into a "Context" text segment, and the icon must be captured.
    expect(all.some(n => n.computed?.backgroundColor === 'rgb(255, 255, 255)')).toBe(true)
    expect(all.some(n => n.tag === 'svg')).toBe(true)
  })
})
