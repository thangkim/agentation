// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFrameChain, getStyleOf, getTopRect, elementsFromPointDeep, isInPage, querySelectorDeep, warmFrames } from './frame-pierce'
import {
  getRemoteFrameDocument,
  getRemoteDesignTokens,
  onRemoteDesignTokens,
  remoteElementsFromPoint,
  ensureRemoteElementDetails,
} from './remote-frame'

type Flags = [string, string, string, string, string, string, string, string, string]

const flags = (over: Partial<Record<'position' | 'z' | 'overflow' | 'pointer', string>> = {}): Flags => [
  'block',
  over.position ?? 'static',
  'visible',
  over.pointer ?? 'auto',
  'auto',
  over.z ?? 'auto',
  over.overflow ?? 'visible',
  over.overflow ?? 'visible',
  '1',
]

interface Node {
  i: number
  t: string
  f: Flags
  a?: Record<string, string>
  c?: Array<Node | string>
  rect: [number, number, number, number]
}

/** Flattens a tree the way the frame agent does: spec without rects, rects in pre-order. */
function toSnapshot(root: Node, ver = 1) {
  const rects: number[] = []
  const strip = (n: Node): Record<string, unknown> => {
    rects.push(...n.rect)
    const out: Record<string, unknown> = { i: n.i, t: n.t, f: n.f }
    if (n.a) out.a = n.a
    if (n.c) out.c = n.c.map((c) => (typeof c === 'string' ? c : strip(c)))
    return out
  }
  const tree = strip(root)
  return { type: 'snapshot', ver, tree, rects: new Float32Array(rects), viewport: { w: 400, h: 300, sx: 0, sy: 0 } }
}

let iframe: HTMLIFrameElement

function deliver(message: Record<string, unknown>) {
  window.dispatchEvent(
    new MessageEvent('message', { data: { __agentation: 'frame-agent/1', ...message }, source: iframe.contentWindow }),
  )
}

function mount(root: Node) {
  expect(getRemoteFrameDocument(iframe)).toBeNull()
  deliver(toSnapshot(root))
  const doc = getRemoteFrameDocument(iframe)
  expect(doc).not.toBeNull()
  return doc!
}

beforeEach(() => {
  document.body.innerHTML = ''
  iframe = document.createElement('iframe')
  document.body.appendChild(iframe)
  iframe.getBoundingClientRect = () => new DOMRect(100, 50, 400, 300)
  // A sandboxed frame without allow-same-origin has no readable document; jsdom's iframe always does.
  Object.defineProperty(iframe, 'contentDocument', { get: () => null })
})

describe('mirror document', () => {
  it('builds elements, attributes and text from a snapshot', () => {
    const doc = mount({
      i: 1,
      t: 'body',
      f: flags(),
      rect: [0, 0, 400, 300],
      c: [
        { i: 2, t: 'button', f: flags(), a: { class: 'save', id: 'go' }, rect: [10, 10, 80, 30], c: ['Save'] },
        { i: 3, t: 'p', f: flags(), rect: [10, 60, 200, 20], c: ['Hello'] },
      ],
    })
    const button = doc.querySelector('button.save#go')!
    expect(button.textContent).toBe('Save')
    expect(doc.querySelectorAll('body > *').length).toBe(2)
  })

  it('reuses elements across snapshots and drops removed ones', () => {
    const tree = (withP: boolean): Node => ({
      i: 1,
      t: 'body',
      f: flags(),
      rect: [0, 0, 400, 300],
      c: [
        { i: 2, t: 'button', f: flags(), rect: [10, 10, 80, 30], c: ['Save'] },
        ...(withP ? [{ i: 3, t: 'p', f: flags(), rect: [10, 60, 200, 20] } as Node] : []),
      ],
    })
    const doc = mount(tree(true))
    const button = doc.querySelector('button')!
    const p = doc.querySelector('p')!
    deliver(toSnapshot(tree(false), 2))
    expect(doc.querySelector('button')).toBe(button)
    expect(p.isConnected).toBe(false)
    expect(isInPage(p)).toBe(false)
  })

  it('ignores snapshots that are malformed or hostile', () => {
    const doc = mount({ i: 1, t: 'body', f: flags(), rect: [0, 0, 400, 300] })
    deliver({ type: 'snapshot', ver: 2, tree: { i: 1, t: 'script src=x', f: [] }, rects: new Float32Array(4) })
    deliver({ type: 'snapshot', ver: 3, tree: { i: 1, t: 'body', f: [], c: [{ i: 2, t: 'div', f: [] }] }, rects: new Float32Array(4) })
    expect(doc.body.children.length).toBe(0)
  })

  it('answers getBoundingClientRect in the frame viewport and maps it to the page', () => {
    const doc = mount({
      i: 1,
      t: 'body',
      f: flags(),
      rect: [0, 0, 400, 300],
      c: [{ i: 2, t: 'button', f: flags(), rect: [10, 20, 80, 30] }],
    })
    const button = doc.querySelector('button')!
    expect(button.getBoundingClientRect().toJSON()).toMatchObject({ x: 10, y: 20, width: 80, height: 30 })
    expect(getFrameChain(button)).toEqual([iframe])
    expect(getTopRect(button).toJSON()).toMatchObject({ x: 110, y: 70, width: 80, height: 30 })
  })

  it('follows frame selectors into the mirror', () => {
    iframe.id = 'demo'
    const doc = mount({
      i: 1,
      t: 'body',
      f: flags(),
      rect: [0, 0, 400, 300],
      c: [{ i: 2, t: 'button', f: flags(), a: { id: 'go' }, rect: [10, 20, 80, 30] }],
    })
    expect(querySelectorDeep('iframe#demo >>> #go')).toBe(doc.querySelector('#go'))
  })
})

describe('hit testing', () => {
  const page = (children: Node[], rect: Node['rect'] = [0, 0, 400, 300]): Node => ({
    i: 1,
    t: 'body',
    f: flags(),
    rect,
    c: children,
  })

  it('returns the deepest element first and ends with body and html', () => {
    const doc = mount(
      page([
        {
          i: 2,
          t: 'section',
          f: flags(),
          rect: [0, 0, 400, 100],
          c: [{ i: 3, t: 'button', f: flags(), rect: [10, 10, 80, 30] }],
        },
      ]),
    )
    const stack = remoteElementsFromPoint(doc, 20, 20)
    expect(stack.map((el) => el.localName)).toEqual(['button', 'section', 'body', 'html'])
    expect(remoteElementsFromPoint(doc, 300, 250).map((el) => el.localName)).toEqual(['body', 'html'])
  })

  it('puts a higher z-index above a later sibling', () => {
    const doc = mount(
      page([
        { i: 2, t: 'div', f: flags({ position: 'absolute', z: '10' }), a: { id: 'top' }, rect: [0, 0, 100, 100] },
        { i: 3, t: 'div', f: flags({ position: 'absolute', z: '1' }), a: { id: 'under' }, rect: [0, 0, 100, 100] },
      ]),
    )
    expect(remoteElementsFromPoint(doc, 5, 5)[0].id).toBe('top')
  })

  it('puts a positioned element above an in-flow one, and a later one above an earlier one', () => {
    const doc = mount(
      page([
        { i: 2, t: 'div', f: flags({ position: 'relative' }), a: { id: 'a' }, rect: [0, 0, 100, 100] },
        { i: 3, t: 'div', f: flags(), a: { id: 'flow' }, rect: [0, 0, 100, 100] },
        { i: 4, t: 'div', f: flags({ position: 'relative' }), a: { id: 'b' }, rect: [0, 0, 100, 100] },
      ]),
    )
    expect(remoteElementsFromPoint(doc, 5, 5).map((el) => el.id).slice(0, 3)).toEqual(['b', 'a', 'flow'])
  })

  it('skips pointer-events none and hidden elements', () => {
    const doc = mount(
      page([
        { i: 2, t: 'div', f: flags(), a: { id: 'under' }, rect: [0, 0, 100, 100] },
        { i: 3, t: 'div', f: flags({ position: 'absolute', z: '5', pointer: 'none' }), a: { id: 'veil' }, rect: [0, 0, 100, 100] },
      ]),
    )
    expect(remoteElementsFromPoint(doc, 5, 5)[0].id).toBe('under')
  })

  it('clips children to an overflow ancestor but lets absolute ones escape a static one', () => {
    const doc = mount(
      page([
        {
          i: 2,
          t: 'div',
          f: flags({ overflow: 'hidden' }),
          a: { id: 'clip' },
          rect: [0, 0, 100, 100],
          c: [
            { i: 3, t: 'div', f: flags(), a: { id: 'inflow' }, rect: [0, 0, 300, 300] },
            { i: 4, t: 'div', f: flags({ position: 'absolute' }), a: { id: 'abs' }, rect: [150, 150, 40, 40] },
          ],
        },
        {
          i: 5,
          t: 'div',
          f: flags({ overflow: 'hidden', position: 'relative' }),
          a: { id: 'box' },
          rect: [200, 0, 100, 100],
          c: [{ i: 6, t: 'div', f: flags({ position: 'absolute' }), a: { id: 'inbox' }, rect: [350, 0, 40, 40] }],
        },
      ]),
    )
    const ids = (x: number, y: number) => remoteElementsFromPoint(doc, x, y).map((el) => el.id)
    expect(ids(200, 200)[0]).not.toBe('inflow')
    expect(ids(160, 160)[0]).toBe('abs')
    expect(ids(360, 10)[0]).not.toBe('inbox')
  })

  it('is expanded by elementsFromPointDeep through the frame transform', () => {
    const doc = mount(page([{ i: 2, t: 'button', f: flags(), a: { id: 'go' }, rect: [10, 20, 80, 30] }]))
    const original = document.elementsFromPoint
    document.elementsFromPoint = () => [iframe, document.body, document.documentElement]
    try {
      const stack = elementsFromPointDeep(120, 80)
      expect(stack[0]).toBe(doc.querySelector('#go'))
      expect(stack).toContain(iframe)
    } finally {
      document.elementsFromPoint = original
    }
  })
})

describe('computed style', () => {
  it('answers layout flags at once and the rest after the frame replies', async () => {
    const doc = mount({
      i: 1,
      t: 'body',
      f: flags(),
      rect: [0, 0, 400, 300],
      c: [{ i: 2, t: 'button', f: flags({ position: 'fixed' }), rect: [10, 20, 80, 30] }],
    })
    const button = doc.querySelector('button')!
    expect(getStyleOf(button).position).toBe('fixed')
    expect(getStyleOf(button).cursor).toBe('auto')
    expect(getStyleOf(button).color).toBe('')

    const loaded = ensureRemoteElementDetails(button)
    deliver({ type: 'details', rid: 1, id: 2, styles: { color: 'rgb(1, 2, 3)', 'background-color': 'red' } })
    await loaded
    expect(getStyleOf(button).color).toBe('rgb(1, 2, 3)')
    expect(getStyleOf(button).getPropertyValue('background-color')).toBe('red')
    expect(getStyleOf(button).backgroundColor).toBe('red')
  })
})

describe('connection', () => {
  const activations = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter((call) => (call[0] as { type?: string }).type === 'activate').length

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('asks the frame to activate on the first touch, even early in the page life', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1200)
    const spy = vi.spyOn(iframe.contentWindow!, 'postMessage')
    expect(getRemoteFrameDocument(iframe)).toBeNull()
    expect(activations(spy)).toBe(1)
  })

  it('asks again soon when the first activate got no answer, but not on every touch', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1200)
    const spy = vi.spyOn(iframe.contentWindow!, 'postMessage')
    getRemoteFrameDocument(iframe)
    now.mockReturnValue(1400)
    getRemoteFrameDocument(iframe)
    expect(activations(spy)).toBe(1)
    now.mockReturnValue(2300)
    getRemoteFrameDocument(iframe)
    expect(activations(spy)).toBe(2)
  })

  it('warmFrames connects the frames on the page before the first hover', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1200)
    const spy = vi.spyOn(iframe.contentWindow!, 'postMessage')
    warmFrames()
    expect(activations(spy)).toBe(1)
  })
})

describe('design tokens', () => {
  const answer = (tokens: unknown) => deliver({ type: 'tokens', rid: 1, tokens })
  const reported = {
    textColors: [{ n: '--ink', v: { color: 'rgb(24, 20, 31)' } }],
    borderColors: [{ n: '--border', v: { 'border-color': 'rgba(24, 20, 31, 0.12)' } }],
    shadows: [],
    radii: [{ n: '--radius', v: { 'border-radius': '10px' } }],
    fontFamilies: [{ n: '--mono', v: { 'font-family': '"Geist Mono", monospace' } }],
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function mirrored() {
    return mount({ i: 1, t: 'body', f: flags(), rect: [0, 0, 400, 300] })
  }

  it('asks the frame once, and again only after the refresh interval', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(10_000)
    const doc = mirrored()
    const spy = vi.spyOn(iframe.contentWindow!, 'postMessage')
    const asks = () => spy.mock.calls.filter((call) => (call[0] as { type?: string }).type === 'tokens').length
    expect(getRemoteDesignTokens(doc)).toBeNull()
    now.mockReturnValue(10_200)
    getRemoteDesignTokens(doc)
    expect(asks()).toBe(1)
    answer(reported)
    now.mockReturnValue(11_000)
    getRemoteDesignTokens(doc)
    expect(asks()).toBe(1)
    now.mockReturnValue(14_000)
    getRemoteDesignTokens(doc)
    expect(asks()).toBe(2)
  })

  it('keeps what the frame reported, by name and with its resolved values', () => {
    const doc = mirrored()
    getRemoteDesignTokens(doc)
    answer(reported)
    expect(getRemoteDesignTokens(doc)).toEqual({
      textColors: [{ name: '--ink', values: { color: 'rgb(24, 20, 31)' } }],
      borderColors: [{ name: '--border', values: { 'border-color': 'rgba(24, 20, 31, 0.12)' } }],
      fills: [],
      shadows: [],
      radii: [{ name: '--radius', values: { 'border-radius': '10px' } }],
      fontFamilies: [{ name: '--mono', values: { 'font-family': '"Geist Mono", monospace' } }],
      fontSizes: [],
      fontWeights: [],
      lineHeights: [],
      letterSpacings: [],
      // An agent from before `vars` reports none
      vars: {},
    })
  })

  it('keeps the custom properties the frame defines, dropping any that could not be one', () => {
    const doc = mirrored()
    getRemoteDesignTokens(doc)
    const many = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`--v${i}`, `${i}px`]))
    answer({
      ...reported,
      vars: {
        '--ink': 'oklch(0.2 0.02 301)',
        '--long': 'x'.repeat(600),
        'color': 'red',
        '--x); background: url(//evil)': 'red',
        [`--${'a'.repeat(61)}`]: 'red',
        '--empty': '',
        '--number': 4,
      },
    })
    const vars = getRemoteDesignTokens(doc)!.vars!
    expect(Object.keys(vars)).toEqual(['--ink', '--long'])
    expect(vars['--ink']).toBe('oklch(0.2 0.02 301)')
    expect(vars['--long']).toHaveLength(500)

    answer({ ...reported, vars: many })
    expect(Object.keys(getRemoteDesignTokens(doc)!.vars!)).toHaveLength(400)
    answer({ ...reported, vars: ['--ink'] })
    expect(getRemoteDesignTokens(doc)!.vars).toEqual({})
  })

  it('tells listeners about a change, but not about the same answer again', () => {
    const doc = mirrored()
    const listener = vi.fn()
    const off = onRemoteDesignTokens(listener)
    getRemoteDesignTokens(doc)
    answer(reported)
    answer(reported)
    expect(listener).toHaveBeenCalledTimes(1)
    answer({ ...reported, textColors: [{ n: '--ink', v: { color: 'rgb(242, 241, 236)' } }] })
    expect(listener).toHaveBeenCalledTimes(2)
    off()
  })

  it('drops names and values that could not be a custom property or a style value', () => {
    const doc = mirrored()
    getRemoteDesignTokens(doc)
    answer({
      textColors: [
        { n: 'color', v: { color: 'red' } },
        { n: '--x); background: url(//evil)', v: { color: 'red' } },
        { n: '--ok', v: { color: 'red', 'x y': 'bad', width: 5 } },
        { n: '--no-values' },
      ],
    })
    expect(getRemoteDesignTokens(doc)!.textColors).toEqual([{ name: '--ok', values: { color: 'red' } }])
  })

  it('forgets the tokens when the frame reloads', () => {
    const doc = mirrored()
    getRemoteDesignTokens(doc)
    answer(reported)
    deliver({ type: 'ready' })
    expect(getRemoteDesignTokens(doc)).toBeNull()
  })
})
