// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fenceFrontMatter, findMarkdownDocument, renderMarkdown } from './markdown'

function render(text: string): Document {
  document.body.innerHTML = renderMarkdown({ text, source: 'docs/a&b.md' })
  return document
}

describe('renderMarkdown', () => {
  it('marks each block with the lines it spans', () => {
    const doc = render('# Title\n\nFirst line\nsecond line\n\n- one\n- two\n')
    expect(doc.querySelector('h1')?.getAttribute('data-md-lines')).toBe('1-1')
    expect(doc.querySelector('p')?.getAttribute('data-md-lines')).toBe('3-4')
    expect(Array.from(doc.querySelectorAll('li')).map(li => li.getAttribute('data-md-lines'))).toEqual(['6-6', '7-7'])
  })

  it('names the file on the root, escaped', () => {
    expect(render('x').querySelector('article')?.getAttribute('data-md-source')).toBe('docs/a&b.md')
  })

  it('marks fenced code and table rows', () => {
    const doc = render('```js\nlet a\n```\n\n| a |\n|---|\n| 1 |\n')
    expect(doc.querySelector('pre')?.getAttribute('data-md-lines')).toBe('1-3')
    expect(doc.querySelector('tbody tr')?.getAttribute('data-md-lines')).toBe('7-7')
  })

  it('keeps line numbers after front matter', () => {
    const doc = render('---\ntitle: x\n---\n\n# After\n')
    expect(doc.querySelector('h1')?.getAttribute('data-md-lines')).toBe('5-5')
    expect(doc.querySelector('pre code')?.className).toBe('language-yaml')
  })
})

describe('fenceFrontMatter', () => {
  it('leaves text without front matter alone', () => {
    expect(fenceFrontMatter('# x\n---\n')).toBe('# x\n---\n')
  })
})

describe('findMarkdownDocument', () => {
  it('reads JSON-encoded text that holds a closing script tag', () => {
    const text = 'Use </script> with care\n'
    const json = JSON.stringify(text).replace(/</g, '\\u003c')
    document.body.innerHTML = `<script type="text/markdown" data-md-source="/a.md" data-encoding="json">${json}</script>`
    expect(findMarkdownDocument()).toEqual({ text, source: '/a.md' })
  })
})
