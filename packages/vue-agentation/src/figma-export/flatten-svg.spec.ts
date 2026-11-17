// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { flattenSvgForCapture } from './flatten-svg'

beforeEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild)
})

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

function makeSvg(): SVGElement {
  return document.createElementNS(SVG_NS, 'svg')
}

function appendSvgChild(parent: Element, tag: string, attrs: Record<string, string> = {}): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as SVGElement
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.appendChild(el)
  return el
}

describe('flattenSvgForCapture — <use> sprite refs', () => {
  it('inlines a <use href="#id"> targeting a <symbol> in the document', () => {
    const sprite = makeSvg()
    sprite.setAttribute('style', 'display:none')
    const symbol = appendSvgChild(sprite, 'symbol', { id: 'icon-clock', viewBox: '0 0 24 24' })
    appendSvgChild(symbol, 'path', { d: 'M12 2v10' })
    document.body.appendChild(sprite)

    const svg = makeSvg()
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    const use = appendSvgChild(svg, 'use')
    use.setAttribute('href', '#icon-clock')
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toContain('<use')
    expect(out).toContain('d="M12 2v10"')
    expect(out).toContain('viewBox="0 0 24 24"')
  })

  it('inlines a <use xlink:href="#id"> (legacy attribute form)', () => {
    const sprite = makeSvg()
    const symbol = appendSvgChild(sprite, 'symbol', { id: 'icon-x' })
    appendSvgChild(symbol, 'circle', { cx: '5', cy: '5', r: '5' })
    document.body.appendChild(sprite)

    const svg = makeSvg()
    const use = appendSvgChild(svg, 'use')
    use.setAttributeNS(XLINK_NS, 'xlink:href', '#icon-x')
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toContain('<use')
    expect(out).toContain('cx="5"')
  })

  it('inlines a non-symbol ref (e.g., a <g>) wrapped in a translate', () => {
    const defs = makeSvg()
    const g = appendSvgChild(defs, 'g', { id: 'group-1' })
    appendSvgChild(g, 'rect', { x: '0', y: '0', width: '10', height: '10' })
    document.body.appendChild(defs)

    const svg = makeSvg()
    const use = appendSvgChild(svg, 'use')
    use.setAttribute('href', '#group-1')
    use.setAttribute('x', '4')
    use.setAttribute('y', '8')
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toContain('<use')
    expect(out).toContain('transform="translate(4,8)"')
    expect(out).toContain('<rect')
  })

  it('leaves the live element unmutated', () => {
    const sprite = makeSvg()
    const symbol = appendSvgChild(sprite, 'symbol', { id: 'icon-a' })
    appendSvgChild(symbol, 'path', { d: 'M0 0' })
    document.body.appendChild(sprite)

    const svg = makeSvg()
    const use = appendSvgChild(svg, 'use')
    use.setAttribute('href', '#icon-a')
    document.body.appendChild(svg)

    flattenSvgForCapture(svg)
    // Live element still has the original <use>, untouched.
    expect(svg.querySelector('use')).not.toBeNull()
  })

  it('handles refs that point at nothing (broken sprite) by leaving the use in place', () => {
    const svg = makeSvg()
    const use = appendSvgChild(svg, 'use')
    use.setAttribute('href', '#missing')
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    // Don't crash, don't strip — Figma will show empty but that's the best
    // we can do when the symbol isn't in the DOM.
    expect(out).toContain('<use')
  })

  it('finds symbols inside a shadow root via getRootNode', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const shadow = host.attachShadow({ mode: 'open' })

    const sprite = makeSvg()
    const symbol = appendSvgChild(sprite, 'symbol', { id: 'shadow-icon' })
    appendSvgChild(symbol, 'path', { d: 'M5 5' })
    shadow.appendChild(sprite)

    const svg = makeSvg()
    const use = appendSvgChild(svg, 'use')
    use.setAttribute('href', '#shadow-icon')
    shadow.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toContain('<use')
    expect(out).toContain('d="M5 5"')
  })
})

describe('flattenSvgForCapture — url(#id) defs refs', () => {
  it('copies a referenced <linearGradient> into the SVG\'s local <defs>', () => {
    const sprite = makeSvg()
    const grad = appendSvgChild(sprite, 'linearGradient', { id: 'g1' })
    appendSvgChild(grad, 'stop', { offset: '0', 'stop-color': 'red' })
    appendSvgChild(grad, 'stop', { offset: '1', 'stop-color': 'blue' })
    document.body.appendChild(sprite)

    const svg = makeSvg()
    const rect = appendSvgChild(svg, 'rect', { width: '20', height: '20', fill: 'url(#g1)' })
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).toContain('linearGradient')
    expect(out).toContain('id="g1"')
    expect(out).toContain('stop-color="red"')
    expect(out).toContain('fill="url(#g1)"')
  })

  it('inlines a <filter> referenced via filter="url(#id)"', () => {
    const sprite = makeSvg()
    const filter = appendSvgChild(sprite, 'filter', { id: 'f1' })
    appendSvgChild(filter, 'feGaussianBlur', { stdDeviation: '2' })
    document.body.appendChild(sprite)

    const svg = makeSvg()
    const rect = appendSvgChild(svg, 'rect', { width: '20', height: '20', filter: 'url(#f1)' })
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    // The filter element is inlined; Phase 1.5 scrubber may strip it later
    // (since Figma can't render filters), but the FLATTENING itself is
    // generic and correct.
    expect(out).toContain('id="f1"')
  })
})

describe('flattenSvgForCapture — currentColor resolution', () => {
  it('replaces fill="currentColor" with the live element\'s computed color', () => {
    const svg = makeSvg()
    svg.setAttribute('style', 'color: rgb(10, 122, 62)')
    appendSvgChild(svg, 'path', { d: 'M0 0', fill: 'currentColor' })
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toMatch(/fill="currentColor"/)
    expect(out).toContain('rgb(10, 122, 62)')
  })

  it('replaces currentColor inside inline style="…"', () => {
    const svg = makeSvg()
    svg.setAttribute('style', 'color: rgb(255, 0, 0)')
    appendSvgChild(svg, 'path', { d: 'M0 0', style: 'fill: currentColor' })
    document.body.appendChild(svg)

    const out = flattenSvgForCapture(svg)
    expect(out).not.toMatch(/currentColor/)
    expect(out).toContain('rgb(255, 0, 0)')
  })
})

describe('flattenSvgForCapture — nested-svg collapse (Figma stroke scaling)', () => {
  it('hoists a single nested <svg> viewBox onto the root and drops the nesting', () => {
    // The @holistics/icon shape: a 16px host svg wrapping an inner viewBox svg.
    // Figma mis-scales stroke-width across the nesting, so we collapse it.
    const root = makeSvg()
    root.setAttribute('style', 'width: 16px; height: 16px;')
    const inner = appendSvgChild(root, 'svg', { viewBox: '0 0 64 64' })
    appendSvgChild(inner, 'path', {
      d: 'M32 20h21',
      stroke: 'rgb(80, 81, 87)',
      'stroke-width': '4',
    })
    document.body.appendChild(root)

    const out = flattenSvgForCapture(root)
    expect(out.match(/<svg/g)?.length).toBe(1) // nesting collapsed → one svg
    expect(out).toContain('viewBox="0 0 64 64"') // viewBox hoisted to root
    expect(out).toContain('stroke-width="4"') // path + stroke preserved
    expect(out).toContain('d="M32 20h21"')
  })

  it('leaves a root that already has its own viewBox untouched', () => {
    const root = makeSvg()
    root.setAttribute('viewBox', '0 0 16 16')
    const inner = appendSvgChild(root, 'svg', { viewBox: '0 0 64 64' })
    appendSvgChild(inner, 'path', { d: 'M0 0' })
    document.body.appendChild(root)

    const out = flattenSvgForCapture(root)
    expect(out.match(/<svg/g)?.length).toBe(2) // ambiguous → not collapsed
  })

  it('pins root pixel width/height from the rendered size so Figma scales the viewBox', () => {
    // Without width/height ATTRS, Figma sizes the node to the viewBox units
    // (64) and keeps stroke-width absolute → 4px instead of 1px. Pin the
    // rendered px size so Figma scales the viewBox (strokes included) to 16px.
    const root = makeSvg()
    root.setAttribute('style', 'width: 16px; height: 16px;')
    const inner = appendSvgChild(root, 'svg', { viewBox: '0 0 64 64' })
    appendSvgChild(inner, 'path', { d: 'M32 20h21', stroke: 'rgb(0, 0, 0)', 'stroke-width': '4' })
    document.body.appendChild(root)
    // jsdom doesn't lay out — stub the rendered size.
    root.getBoundingClientRect = () =>
      ({ width: 16, height: 16, top: 0, left: 0, right: 16, bottom: 16, x: 0, y: 0, toJSON() {} }) as DOMRect

    const out = flattenSvgForCapture(root)
    expect(out).toContain('viewBox="0 0 64 64"') // collapsed, single coord system
    expect(out).toMatch(/width="16"/) // pixel size pinned as attr
    expect(out).toMatch(/height="16"/)
  })
})

// Note: bakeOneElement baking `fill="none"` for stroke-only icons (so Figma
// doesn't default the vector to black) is verified in a real browser — jsdom
// doesn't compute SVG `fill` from inline style, so it can't exercise that path.
