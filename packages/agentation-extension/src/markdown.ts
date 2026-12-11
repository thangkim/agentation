// =============================================================================
// Markdown pages
// =============================================================================
//
// Agentation selects rendered elements, so a Markdown file has to be rendered
// before it can take notes. This file turns two kinds of page into HTML whose
// blocks carry the file and the lines they came from (data-md-source,
// data-md-lines), which vue-agentation's detectSourceFile reads into each note:
//
// - A .md file opened from disk (file://). Chrome shows it as plain text in a
//   single <pre>; the extension matches file:///*.md so page.js runs there.
// - A page that embeds the text as <script type="text/markdown"
//   data-md-source="…">, which the bb Agentation Draw plugin serves for its
//   browser tabs and file preview.
//

import MarkdownIt from 'markdown-it'
import { MARKDOWN_LINES_ATTR, MARKDOWN_SOURCE_ATTR } from 'vue-agentation'

const MARKDOWN_PATH = /\.(md|markdown|mdx)$/i
const STYLE_ID = 'agentation-markdown-styles'

export interface MarkdownDocument {
  text: string
  /** Shown in notes: a path an agent can open. */
  source: string
}

/** Chrome's view of a text file: a body that holds one <pre> and nothing else. */
function plainTextFile(): string | null {
  const body = document.body
  if (!body || body.children.length !== 1) return null
  const pre = body.firstElementChild
  return pre?.tagName === 'PRE' ? pre.textContent ?? '' : null
}

/**
 * A script element ends at the first "</script", which Markdown can hold. A
 * server that cannot rule that out sends the text as a JSON string with "<"
 * escaped, and marks it data-encoding="json".
 */
function embeddedText(script: HTMLScriptElement): string {
  const text = script.textContent ?? ''
  if (script.dataset.encoding !== 'json') return text
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

export function findMarkdownDocument(): MarkdownDocument | null {
  if (document.querySelector(`[${MARKDOWN_LINES_ATTR}]`)) return null

  const embedded = document.querySelector<HTMLScriptElement>(`script[type="text/markdown"][${MARKDOWN_SOURCE_ATTR}]`)
  if (embedded) return { text: embeddedText(embedded), source: embedded.getAttribute(MARKDOWN_SOURCE_ATTR) ?? '' }

  if (location.protocol !== 'file:' || !MARKDOWN_PATH.test(location.pathname)) return null
  const text = plainTextFile()
  return text === null ? null : { text, source: decodeURIComponent(location.pathname) }
}

/**
 * Front matter is not Markdown: rendered as is, its fences become rules and its
 * keys a heading. Show it as a YAML code block instead. Only the two fence lines
 * change, so every line number stays the same.
 */
export function fenceFrontMatter(text: string): string {
  const lines = text.split('\n')
  if (lines[0]?.trim() !== '---') return text
  const close = lines.findIndex((line, i) => i > 0 && line.trim() === '---')
  if (close < 0) return text
  lines[0] = '```yaml'
  lines[close] = '```'
  return lines.join('\n')
}

function createRenderer(): MarkdownIt {
  const md = new MarkdownIt({ html: true, linkify: true })
  md.core.ruler.push('agentation_source_lines', (state) => {
    for (const token of state.tokens) {
      if (!token.map || token.nesting === -1) continue
      const [start, end] = token.map
      token.attrSet(MARKDOWN_LINES_ATTR, `${start + 1}-${Math.max(start + 1, end)}`)
    }
  })
  // Code blocks render their attributes on <code>; the mark belongs on <pre>, the box a click lands on.
  for (const rule of ['fence', 'code_block'] as const) {
    const original = md.renderer.rules[rule]!
    md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
      const lines = tokens[idx].attrGet(MARKDOWN_LINES_ATTR)
      if (lines === null) return original(tokens, idx, options, env, self)
      tokens[idx].attrs = tokens[idx].attrs?.filter(([name]) => name !== MARKDOWN_LINES_ATTR) ?? null
      return original(tokens, idx, options, env, self).replace('<pre', `<pre ${MARKDOWN_LINES_ATTR}="${lines}"`)
    }
  }
  return md
}

export function renderMarkdown(doc: MarkdownDocument): string {
  const html = createRenderer().render(fenceFrontMatter(doc.text))
  const source = doc.source.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<article class="agentation-md" ${MARKDOWN_SOURCE_ATTR}="${source}">${html}</article>`
}

/** Replaces the page with the rendered file. Returns false when this is not a Markdown page. */
export function renderMarkdownPage(): boolean {
  const doc = findMarkdownDocument()
  if (!doc) return false
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = MARKDOWN_CSS
    document.head.appendChild(style)
  }
  const kept = Array.from(document.body.querySelectorAll('script'))
  document.body.innerHTML = renderMarkdown(doc)
  for (const script of kept) document.body.appendChild(script)
  document.title = doc.source.split('/').pop() || doc.source
  return true
}

const MARKDOWN_CSS = `
html { background: #fff; }
body { margin: 0; }
.agentation-md {
  box-sizing: border-box; max-width: 860px; margin: 0 auto; padding: 40px 32px 96px;
  font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Helvetica, Arial, sans-serif;
  color: #1f2328; word-wrap: break-word;
}
.agentation-md > :first-child { margin-top: 0; }
.agentation-md h1, .agentation-md h2, .agentation-md h3, .agentation-md h4, .agentation-md h5, .agentation-md h6 {
  margin: 24px 0 16px; font-weight: 600; line-height: 1.25;
}
.agentation-md h1 { font-size: 2em; padding-bottom: .3em; border-bottom: 1px solid #d1d9e0; }
.agentation-md h2 { font-size: 1.5em; padding-bottom: .3em; border-bottom: 1px solid #d1d9e0; }
.agentation-md h3 { font-size: 1.25em; }
.agentation-md h4 { font-size: 1em; }
.agentation-md p, .agentation-md ul, .agentation-md ol, .agentation-md blockquote, .agentation-md pre,
.agentation-md table, .agentation-md details { margin: 0 0 16px; }
.agentation-md ul, .agentation-md ol { padding-left: 2em; }
.agentation-md li + li { margin-top: .25em; }
.agentation-md li > p { margin: 0; }
.agentation-md blockquote { padding: 0 1em; color: #59636e; border-left: .25em solid #d1d9e0; }
.agentation-md code { padding: .2em .4em; font: 85%/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; background: #eff1f3; border-radius: 6px; }
.agentation-md pre { padding: 16px; overflow: auto; background: #f6f8fa; border-radius: 6px; }
.agentation-md pre code { padding: 0; background: none; font-size: 85%; }
.agentation-md table { border-collapse: collapse; display: block; overflow: auto; }
.agentation-md th, .agentation-md td { padding: 6px 13px; border: 1px solid #d1d9e0; }
.agentation-md th { font-weight: 600; background: #f6f8fa; }
.agentation-md hr { height: .25em; margin: 24px 0; background: #d1d9e0; border: 0; }
.agentation-md img { max-width: 100%; }
.agentation-md a { color: #0969da; }
`
