// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { useCssManipulation } from './use-css-manipulation'
import { getControlPanelStore } from './use-control-panel-store'
import type { TokenSpec } from '../inspectors/design-tokens'

const PROPS = ['font-size', 'line-height', 'font-weight', 'font-family', 'letter-spacing']

// A text style given by values, as a published `typography` or the page's own rules give it.
const spec: TokenSpec = {
  tokens: ['title', 'mono-label'],
  family: /(?!)/,
  cssProps: PROPS,
  matchProps: PROPS.slice(0, 3),
  writes: new Map([
    ['title', { 'font-size': '20px', 'line-height': '28px', 'font-weight': '600', 'font-family': '', 'letter-spacing': '' }],
    ['mono-label', { 'font-size': '12px', 'line-height': '16px', 'font-weight': '400', 'font-family': 'var(--mono)', 'letter-spacing': '0.025em' }],
  ]),
}

afterEach(() => {
  document.body.innerHTML = ''
  getControlPanelStore().clearAll()
})

describe('applying a text style given by values', () => {
  it('writes its declarations inline, touches no class, and undoes back to the earlier inline values', () => {
    const el = document.createElement('div')
    el.id = 'target'
    el.className = 'title kicker'
    el.style.setProperty('font-size', '13px')
    document.body.appendChild(el)
    const manipulation = useCssManipulation()
    manipulation.selectElement(el)

    manipulation.applyToken('text-style', 'mono-label', spec, '')
    expect(el.className).toBe('title kicker')
    expect(el.style.getPropertyValue('font-size')).toBe('12px')
    expect(el.style.getPropertyValue('font-family')).toBe('var(--mono)')
    expect(el.style.getPropertyValue('letter-spacing')).toBe('0.025em')

    // A style that leaves the family to the page clears the one the last style wrote
    manipulation.applyToken('text-style', 'title', spec, 'mono-label')
    expect(el.style.getPropertyValue('font-size')).toBe('20px')
    expect(el.style.getPropertyValue('font-family')).toBe('')
    expect(el.style.getPropertyValue('letter-spacing')).toBe('')

    const changes = getControlPanelStore().getChangesForElement('div#target')
    expect(changes.map(c => c.newValue)).toEqual(['mono-label', 'title'])
    expect(changes[1].token!.inlineOnly).toBe(true)
    manipulation.applyUndo(changes)
    expect(el.className).toBe('title kicker')
    expect(el.style.getPropertyValue('font-size')).toBe('13px')
    expect(el.style.getPropertyValue('font-family')).toBe('')
  })
})
