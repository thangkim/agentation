// =============================================================================
// Markdown source lines
// =============================================================================
//
// A Markdown file shown in the browser (a file:// page, or the bb plugin's
// viewer) is rendered by the extension with every block marked by the file
// it came from and the lines it spans. A note on such a page then names the
// lines to edit, the way a note on a Vue page names its component file.
//

export const MARKDOWN_SOURCE_ATTR = 'data-md-source'
export const MARKDOWN_LINES_ATTR = 'data-md-lines'

/** `notes/plan.md:12-14` for the innermost marked block around `element`, or undefined off a Markdown page. */
export function detectMarkdownSource(element: Element): string | undefined {
  const block = element.closest(`[${MARKDOWN_LINES_ATTR}]`)
  const file = element.closest(`[${MARKDOWN_SOURCE_ATTR}]`)?.getAttribute(MARKDOWN_SOURCE_ATTR)
  if (!file) return undefined
  const lines = block?.getAttribute(MARKDOWN_LINES_ATTR)
  if (!lines) return file
  const [start, end] = lines.split('-')
  return end && end !== start ? `${file}:${start}-${end}` : `${file}:${start}`
}
