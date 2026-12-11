// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { detectMarkdownSource } from './markdown-source'

function page(html: string): Document {
  document.body.innerHTML = html
  return document
}

describe('detectMarkdownSource', () => {
  it('names the file and the lines of the innermost block', () => {
    const doc = page(`<article data-md-source="docs/plan.md">
      <ul data-md-lines="3-6"><li data-md-lines="4-5"><p id="t">Item</p></li></ul>
    </article>`)
    expect(detectMarkdownSource(doc.getElementById('t')!)).toBe('docs/plan.md:4-5')
  })

  it('writes a one-line block as a single line', () => {
    const doc = page(`<article data-md-source="a.md"><h1 id="t" data-md-lines="1-1">Title</h1></article>`)
    expect(detectMarkdownSource(doc.getElementById('t')!)).toBe('a.md:1')
  })

  it('falls back to the file when no block is marked', () => {
    const doc = page(`<article data-md-source="a.md"><div id="t"></div></article>`)
    expect(detectMarkdownSource(doc.getElementById('t')!)).toBe('a.md')
  })

  it('returns undefined off a Markdown page', () => {
    const doc = page(`<main><p id="t" data-md-lines="1-2">x</p></main>`)
    expect(detectMarkdownSource(doc.getElementById('t')!)).toBeUndefined()
  })
})
