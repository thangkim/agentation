// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDesignSystem, loadPublishedDesignSystem, registerDesignSystem, resetDesignSystem } from './design-system'
import { classify, scanDocument } from './design-systems/discover'
import { parseDesignSystem } from './design-systems/types'
import { scanTypeStyles } from './design-systems/type-styles'
import { describeToken, findMatchingToken, getTokenSpec, resolveToken } from './design-tokens'

const remoteDocs = new Set<Document>()
// What each mirrored frame has reported; absent until its agent answers.
const remoteTokens = new Map<Document, unknown>()
vi.mock('../../utils/remote-frame', () => ({
  isRemoteDocument: (doc: Document) => remoteDocs.has(doc),
  getRemoteDesignTokens: (doc: Document) => remoteTokens.get(doc) ?? null,
  onRemoteDesignTokens: () => () => {},
  getRemoteStyle: () => null,
}))

/** A fresh document with this CSS, so the per-document cache never carries over between tests. */
function docWith(css: string, attrs = ''): Document {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.head.innerHTML = `<style ${attrs}>${css}</style>`
  return doc
}

// What an anfra page's Tailwind build emits for the app's roles (holistics/anfra-landing app-DESIGN.md).
const ANFRA_CSS = `
  .text-title { font-size: 20px; line-height: 28px; font-weight: 600 }
  .text-body { font-size: 14px; line-height: 20px }
  .text-caption { font-size: 12px; line-height: 16px }
  .text-weak { color: rgb(100, 100, 100) }
  .text-default { color: rgb(20, 20, 20) }
  .border-default { border-color: rgb(220, 220, 220) }
  .border-b { border-bottom-width: 1px }
  .border { border-width: 1px }
  .shadow-e2 { box-shadow: 0 2px 4px rgba(0,0,0,.1) }
  .rounded-xl { border-radius: 12px }
  .rounded-md { border-radius: 6px }
  .rounded-pill { border-radius: 9999px }
  .p-4 { padding: 16px }
  .p-0\\.5 { padding: 2px }
  .gap-2 { gap: 8px }
  @media (min-width: 768px) { .px-6 { padding-left: 24px; padding-right: 24px } }
  .hover\\:text-default:hover { color: black }
  .kpi { font-size: 30px }
  .text-\\[12px\\] { font-size: 12px }
  .text-sm\\/6 { font-size: 14px; line-height: 24px }
  .card .text-heading { font-size: 18px }
`

// The vocabulary of the anfra app (holistics/anfra-landing docs/app-DESIGN.md).
const ANFRA = {
  name: 'anfra',
  textStyles: ['text-title', 'text-heading', 'text-body', 'text-label', 'text-caption', 'text-code'],
  textColors: ['text-default', 'text-weak', 'text-placeholder', 'text-highlight-default', 'text-danger-default'],
  borderColors: ['border-default', 'border-strong', 'border-input'],
  shadows: ['shadow-none', 'shadow-e1', 'shadow-e2'],
  radii: ['md', 'lg', 'xl', 'pill'],
}

// A document's stylesheets are re-read at most once a second; each test starts a new second.
let clock = Date.now()
beforeEach(() => {
  clock += 10_000
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
})

afterEach(() => {
  resetDesignSystem()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('discovered design system', () => {
  it('offers the classes the page CSS defines, grouped by what they set', () => {
    const ds = classify(scanDocument(docWith(ANFRA_CSS)))
    expect(ds.textStyles).toEqual(['text-title', 'text-body', 'text-caption'])
    expect(ds.textColors).toEqual(['text-weak', 'text-default'])
    expect(ds.borderColors).toEqual(['border-default'])
    expect(ds.shadows).toEqual(['shadow-e2'])
    expect(ds.radii).toEqual(['md', 'xl', 'pill'])
    expect(ds.spacing).toEqual(['0.5', '2', '4', '6'])
    expect(ds.borderWidths).toEqual([''])
  })

  it('drives the token dropdowns for elements of that document', () => {
    const doc = docWith(ANFRA_CSS)
    expect(getDesignSystem(doc)!.textStyles).toContain('text-title')
    expect(getTokenSpec('text-style', doc)!.tokens).toEqual(['text-title', 'text-body', 'text-caption'])
    expect(getTokenSpec('text-style', doc)!.tokens).not.toContain('text-heading-hero')
  })

  it('offers HDS where the page defines the HDS text styles (the prototypes app)', () => {
    const doc = docWith(`
      .text-heading-hero { font-size: 2rem } .text-title-sm { font-size: 16px }
      .text-body-sm { font-size: 14px } .text-gray-700 { color: gray }`)
    expect(getDesignSystem(doc)!.name).toBe('hds')
    expect(getTokenSpec('text-style', doc)!.tokens).toContain('text-heading-hero')
  })

  it('offers nothing for a page that defines no utility classes', () => {
    const doc = docWith('.kpi { font-size: 30px } body { color: red }')
    expect(getDesignSystem(doc)).toBeNull()
    expect(getTokenSpec('text-style', doc)).toBeNull()
  })

  it('offers the root CSS variables a page of plain CSS uses, by how it uses them', () => {
    // The anfra interaction-patterns gallery: no utility classes, everything over :root variables.
    const doc = docWith(`
      :root { --text: #1b1f27; --muted: #5d6675; --border: #e1e4ea; --accent: #2f5fd0; --r: 8px; --e1: 0 1px 2px rgba(0,0,0,.1);
        --sans: 'Inter Variable', system-ui; --mono: 'Geist Mono', monospace; --paper: #f4f2ee; --fs-sm: 12px; --semi: 600; --lh: 20px; --track: 0.025em }
      body { background: var(--paper); color: var(--text); font: 15px/1.5 var(--sans) }
      .hint { color: var(--muted) }
      .card { border: 1px solid var(--border); border-radius: var(--r); box-shadow: var(--e1) }
      code { font-family: var(--mono); font-size: var(--fs-sm); font-weight: var(--semi); line-height: var(--lh); letter-spacing: var(--track) }
      @media (min-width: 1px) { a:focus { outline-color: var(--accent) } }
      .chip { color: var(--undefined-here) }
      .al { --scoped: 13px; font-size: var(--scoped) }`)
    const ds = getDesignSystem(doc)!
    const names = (role: keyof NonNullable<typeof ds.variables>) => ds.variables![role]?.map(t => t.name)
    expect(names('textColors')).toEqual(['--text', '--muted'])
    expect(names('borderColors')).toEqual(['--border', '--accent'])
    expect(names('fills')).toEqual(['--paper'])
    expect(names('shadows')).toEqual(['--e1'])
    expect(names('radii')).toEqual(['--r'])
    // A variable in the font shorthand is a family or a size, whichever its value is
    expect(names('fontFamilies')).toEqual(['--sans', '--mono'])
    // Only variables defined on the root: --scoped has no single value
    expect(names('fontSizes')).toEqual(['--fs-sm'])
    expect(names('fontWeights')).toEqual(['--semi'])
    expect(names('lineHeights')).toEqual(['--lh'])
    expect(names('letterSpacings')).toEqual(['--track'])
    expect(getTokenSpec('color', doc)!.tokens).toEqual(['var(--text)', 'var(--muted)'])
    expect(getTokenSpec('border-radius', doc)!.tokens).toEqual(['var(--r)'])
    expect(getTokenSpec('background-color', doc)!.tokens).toEqual(['var(--paper)'])
    expect(getTokenSpec('font-family', doc)!.tokens).toEqual(['var(--sans)', 'var(--mono)'])
    expect(getTokenSpec('font-size', doc)!.tokens).toEqual(['var(--fs-sm)'])
    expect(getTokenSpec('font-weight', doc)!.tokens).toEqual(['var(--semi)'])
    expect(getTokenSpec('line-height', doc)!.tokens).toEqual(['var(--lh)'])
    expect(getTokenSpec('letter-spacing', doc)!.tokens).toEqual(['var(--track)'])
    // Variables are single properties; the rules that set a whole type role are the text styles
    expect(getTokenSpec('text-style', doc)!.tokens).toEqual(['body', 'code'])
  })

  it('offers no typography tokens where the CSS sets type with literal values', () => {
    const doc = docWith(':root { --text: #111 } body { color: var(--text); font-size: 12px; font-weight: 600 }')
    expect(getTokenSpec('color', doc)!.tokens).toEqual(['var(--text)'])
    expect(getTokenSpec('font-size', doc)).toBeNull()
    expect(getTokenSpec('font-weight', doc)).toBeNull()
    expect(getTokenSpec('font-family', doc)).toBeNull()
  })

  it('offers the rules that set a whole type role as text styles where no class is one', () => {
    const doc = docWith(`
      :root { --sans: 'Inter Variable', sans-serif }
      body { font-family: var(--sans); font-size: 14px; line-height: 20px }
      h1 { font-size: 20px; line-height: 28px; font-weight: 600 }
      h2, h3 { font-size: 14px; line-height: 20px; font-weight: 600 }
      .kicker { font-size: 12px; line-height: 16px; font-weight: 400; font-family: 'Geist Mono', monospace; letter-spacing: 0.025em }
      .again { font-size: 20px; line-height: 28px; font-weight: 600 }
      .kpi { font-size: 30px }
      .inherit { font-size: inherit; line-height: inherit }`)
    const styles = scanTypeStyles(doc)
    // Largest first; a rule that renders the same values as another is the same style
    expect(styles.map(s => s.name)).toEqual(['h1', 'h2', 'body', '.kicker'])
    expect(styles[0].values).toEqual({ 'font-size': '20px', 'line-height': '28px', 'font-weight': '600' })
    // A family the rule names as a variable stays the variable
    expect(styles[2].values['font-family']).toBe('var(--sans)')
    expect(styles[3].values['letter-spacing']).toBe('0.025em')

    const spec = getTokenSpec('text-style', doc)!
    expect(spec.tokens).toEqual(['h1', 'h2', 'body', '.kicker'])
    // A value style replaces no class, and writes every property it covers (clearing the ones it leaves to the page)
    expect(spec.family.test('h1')).toBe(false)
    expect(spec.writes!.get('h1')).toEqual({ 'font-size': '20px', 'line-height': '28px', 'font-weight': '600', 'font-family': '', 'letter-spacing': '' })
    expect(describeToken('h1', spec, doc)).toBe('20px / 28px · 600')

    const heading = doc.createElement('h1')
    heading.textContent = 'Revenue'
    doc.body.appendChild(heading)
    expect(findMatchingToken(heading, spec)).toBe('h1')
  })

  it('keeps class text styles over the rules of the page', () => {
    const doc = docWith(`${ANFRA_CSS} h1 { font-size: 20px; line-height: 28px }`)
    expect(getTokenSpec('text-style', doc)!.tokens).toEqual(['text-title', 'text-body', 'text-caption'])
    expect(getDesignSystem(doc)!.typeStyles).toBeUndefined()
  })

  it('lets utility classes win over variables for the same role', () => {
    const doc = docWith(`${ANFRA_CSS} :root { --ink: #111; --line: #ddd } p { color: var(--ink) } hr { border-color: var(--line) }`)
    expect(getTokenSpec('color', doc)!.tokens).toEqual(['text-weak', 'text-default'])
    expect(getTokenSpec('border-color', doc)!.tokens).toEqual(['border-default'])
  })

  it("ignores the toolbar's own stylesheets", () => {
    const doc = docWith('.text-title { font-size: 20px } .rounded-xl { border-radius: 12px }', 'id="agentation-extension-styles"')
    expect(getDesignSystem(doc)).toBeNull()
  })

  it('offers nothing for a mirrored frame until its agent has reported tokens', () => {
    const doc = docWith(ANFRA_CSS)
    remoteDocs.add(doc)
    expect(getDesignSystem(doc)).toBeNull()
    expect(getTokenSpec('color', doc)).toBeNull()
    remoteDocs.delete(doc)
  })

  it("offers a mirrored frame the CSS variables its agent reported, not the page's classes", () => {
    registerDesignSystem(ANFRA)
    const doc = docWith('')
    remoteDocs.add(doc)
    remoteTokens.set(doc, {
      textColors: [
        { name: '--ink', values: { color: 'rgb(24, 20, 31)' } },
        { name: '--ink-weak', values: { color: 'rgb(60, 55, 70)' } },
      ],
      borderColors: [{ name: '--border', values: { 'border-color': 'rgba(24, 20, 31, 0.12)' } }],
      shadows: [{ name: '--shadow-e1', values: { 'box-shadow': '0 1px 2px rgba(0, 0, 0, 0.06)' } }],
      radii: [{ name: '--radius', values: { 'border-radius': '10px', 'border-top-left-radius': '10px' } }],
      fills: [{ name: '--surface', values: { 'background-color': 'rgb(250, 250, 250)' } }],
      fontFamilies: [{ name: '--mono', values: { 'font-family': '"Geist Mono", monospace' } }],
      fontSizes: [{ name: '--fs-sm', values: { 'font-size': '12px' } }],
    })

    expect(getTokenSpec('color', doc)!.tokens).toEqual(['var(--ink)', 'var(--ink-weak)'])
    expect(getTokenSpec('border-color', doc)!.tokens).toEqual(['var(--border)'])
    expect(getTokenSpec('box-shadow', doc)!.tokens).toEqual(['var(--shadow-e1)'])
    expect(getTokenSpec('border-radius', doc)!.tokens).toEqual(['var(--radius)'])
    expect(getTokenSpec('border-top-left-radius', doc)!.tokens).toEqual(['var(--radius)'])
    expect(getTokenSpec('background-color', doc)!.tokens).toEqual(['var(--surface)'])
    expect(getTokenSpec('font-family', doc)!.tokens).toEqual(['var(--mono)'])
    expect(getTokenSpec('font-size', doc)!.tokens).toEqual(['var(--fs-sm)'])
    // A role the frame did not report has no dropdown
    expect(getTokenSpec('font-weight', doc)).toBeNull()
    // The frame has no text styles or spacing classes to offer, and the page's registered system does not apply to it
    expect(getTokenSpec('text-style', doc)).toBeNull()
    expect(getTokenSpec('padding', doc)).toBeNull()
    expect(getTokenSpec('color')!.tokens).toContain('text-weak')

    // A variable token replaces no class on the element
    const spec = getTokenSpec('color', doc)!
    expect(spec.family.test('text-weak')).toBe(false)
    expect(spec.family.test('var(--ink)')).toBe(false)
    expect(resolveToken('var(--ink)', ['color'], doc)).toEqual({ color: 'rgb(24, 20, 31)' })
    expect(resolveToken('var(--unknown)', ['color'], doc)).toEqual({ color: '' })

    remoteDocs.delete(doc)
    remoteTokens.delete(doc)
  })

  it('offers nothing for a mirrored frame that reports no variables', () => {
    const doc = docWith('')
    remoteDocs.add(doc)
    remoteTokens.set(doc, { textColors: [], borderColors: [], shadows: [], radii: [] })
    expect(getDesignSystem(doc)).toBeNull()
    remoteDocs.delete(doc)
    remoteTokens.delete(doc)
  })

  it('applies a registered design system to the page, not to its frames', () => {
    registerDesignSystem(ANFRA)
    expect(getDesignSystem()!.name).toBe('anfra')
    expect(getDesignSystem(docWith('.kpi { color: red }'))).toBeNull()
  })
})

describe('registered design system', () => {

  it('offers only the registered text styles, and not the HDS ones', () => {
    registerDesignSystem(ANFRA)
    const spec = getTokenSpec('text-style')!
    expect(spec.tokens).toEqual(ANFRA.textStyles)
    expect(spec.tokens).not.toContain('text-heading-hero')
    // The class a swap removes: the old style or a raw Tailwind size, never a colour
    expect(spec.family.test('text-title')).toBe(true)
    expect(spec.family.test('text-xs')).toBe(true)
    expect(spec.family.test('text-weak')).toBe(false)
  })

  it('keeps text colours and text styles apart', () => {
    registerDesignSystem(ANFRA)
    const color = getTokenSpec('color')!
    expect(color.tokens).toEqual(ANFRA.textColors)
    expect(color.family.test('text-weak')).toBe(true)
    expect(color.family.test('text-body')).toBe(false)
  })

  it('builds radius, border and shadow tokens from the registered steps', () => {
    registerDesignSystem(ANFRA)
    expect(getTokenSpec('border-radius')!.tokens).toEqual(['rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-pill'])
    expect(getTokenSpec('border-top-left-radius')!.tokens).toContain('rounded-tl-pill')
    expect(getTokenSpec('border-color')!.tokens).toEqual(ANFRA.borderColors)
    expect(getTokenSpec('box-shadow')!.tokens).toEqual(ANFRA.shadows)
    expect(getTokenSpec('box-shadow')!.family.test('shadow-e2')).toBe(true)
  })

  it('offers no dropdown for a group the design system does not define', () => {
    registerDesignSystem(ANFRA)
    expect(getTokenSpec('padding')).toBeNull()
    expect(getTokenSpec('border-width')).toBeNull()
    registerDesignSystem({ name: 'bare' })
    expect(getTokenSpec('text-style')).toBeNull()
  })

  it('offers the text styles a descriptor gives by value, with the variables the page uses', () => {
    document.head.innerHTML = `<style>:root { --text: #111; --mono: 'Geist Mono', monospace }
      body { color: var(--text); font-family: var(--mono); font-size: 14px; line-height: 20px }
      h1 { font-size: 20px; line-height: 28px; font-weight: 600 }</style>`
    registerDesignSystem(parseDesignSystem({
      name: 'anfra',
      typography: {
        title: { fontSize: '20px', lineHeight: '28px', fontWeight: 600 },
        caption: { fontSize: '12px', lineHeight: '16px', fontWeight: 400 },
        'mono-label': { fontFamily: 'var(--mono)', fontSize: '12px', lineHeight: '16px', fontWeight: 400, letterSpacing: '0.025em' },
      },
    })!)
    const spec = getTokenSpec('text-style')!
    // The published styles replace the ones the page's rules would give
    expect(spec.tokens).toEqual(['title', 'caption', 'mono-label'])
    expect(spec.writes!.get('mono-label')).toEqual({
      'font-size': '12px', 'line-height': '16px', 'font-weight': '400', 'font-family': 'var(--mono)', 'letter-spacing': '0.025em',
    })
    // A descriptor names no variables, so the page's still drive Color and Font
    expect(getTokenSpec('color')!.tokens).toEqual(['var(--text)'])
    expect(getTokenSpec('font-family')!.tokens).toEqual(['var(--mono)'])
    // Groups the descriptor leaves out stay empty
    expect(getTokenSpec('padding')).toBeNull()

    // Two styles of one size are told apart by what else they write
    const label = document.createElement('span')
    label.style.cssText = 'font-size: 12px; line-height: 16px; font-weight: 400; font-family: var(--mono); letter-spacing: 0.025em'
    document.body.appendChild(label)
    expect(findMatchingToken(label, spec)).toBe('mono-label')
  })

  it('builds spacing with auto margins from the registered steps', () => {
    registerDesignSystem({ name: 'x', spacing: ['0', '2', '4'] })
    expect(getTokenSpec('padding')!.tokens).toEqual(['p-0', 'p-2', 'p-4'])
    expect(getTokenSpec('margin-x')!.tokens).toEqual(['mx-0', 'mx-2', 'mx-4', 'mx-auto'])
    expect(getTokenSpec('padding')!.family.test('px-2')).toBe(true)
  })
})

describe('parseDesignSystem', () => {
  it('keeps plain class names and drops anything else', () => {
    const ds = parseDesignSystem({
      name: ' anfra ',
      textStyles: ['text-title', 'text-body"><img src=x onerror=alert(1)>', 42, 'a b', ''],
      radii: ['md', '', 'x y'],
      extra: 'ignored',
    })
    expect(ds).toEqual({ name: 'anfra', textStyles: ['text-title'], radii: ['md', ''] })
  })

  it('reads a DESIGN.md typography map into text styles given by value', () => {
    const ds = parseDesignSystem({
      name: 'anfra',
      typography: {
        title: { fontFamily: 'Inter', fontSize: '20px', fontWeight: 600, lineHeight: '28px', fontFeature: 'tnum' },
        'no size': { fontWeight: 600 },
        'bad': { fontSize: '12px; color: red' },
        '<script>': { fontSize: '12px' },
      },
    })
    expect(ds!.typeStyles).toEqual([
      { name: 'title', values: { 'font-family': 'Inter', 'font-size': '20px', 'font-weight': '600', 'line-height': '28px' } },
    ])
  })

  it('rejects a value that is not a descriptor', () => {
    expect(parseDesignSystem(null)).toBeNull()
    expect(parseDesignSystem('anfra')).toBeNull()
    expect(parseDesignSystem({ textStyles: ['text-title'] })).toBeNull()
  })
})

describe('a design system published by the page', () => {
  it('is read from an inline JSON script', async () => {
    document.head.innerHTML = `<script type="application/json" data-agentation-design-system>${JSON.stringify(ANFRA)}</script>`
    expect(await loadPublishedDesignSystem()).toBe(true)
    expect(getDesignSystem()!.name).toBe('anfra')
    expect(getTokenSpec('text-style')!.tokens).toEqual(ANFRA.textStyles)
  })

  it('is fetched from a linked file on the same origin', async () => {
    document.head.innerHTML = '<link rel="agentation-design-system" href="/agentation.design-system.json">'
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ANFRA }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await loadPublishedDesignSystem()).toBe(true)
    expect(getDesignSystem()!.name).toBe('anfra')
    vi.unstubAllGlobals()
  })

  it('ignores a linked file on another origin', async () => {
    document.head.innerHTML = '<link rel="agentation-design-system" href="https://elsewhere.example/ds.json">'
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await loadPublishedDesignSystem()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getDesignSystem()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('keeps the current design system when the published one is broken', async () => {
    document.head.innerHTML = '<script type="application/json" data-agentation-design-system>{ nope</script>'
    expect(await loadPublishedDesignSystem()).toBe(false)
    expect(getDesignSystem()).toBeNull()
  })

  it('does nothing when the page publishes none', async () => {
    expect(await loadPublishedDesignSystem()).toBe(false)
  })
})
