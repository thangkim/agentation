// =============================================================================
// Handoff — production path helpers
// =============================================================================
//
// The design-handoff skill writes canonical docs to docs/handoff/ and mirrors
// runtime-readable files to public/handoff/. Browser code only ever fetches the
// public mirror.

const HANDOFF_PUBLIC_ROOT = '/handoff'
const HANDOFF_DOCS_ROUTE = '/handoff-docs'

export function pathnameToHandoffSlug(pathname: string): string {
  const clean = pathname.split(/[?#]/, 1)[0] || '/'
  const trimmed = clean.replace(/^\/+|\/+$/g, '')
  if (!trimmed) return 'index'

  return trimmed
    .split('/')
    .filter(Boolean)
    .map((part) => part
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'route')
    .join('__')
}

export function handoffPacketUrlForPathname(pathname: string): string {
  return `${HANDOFF_PUBLIC_ROOT}/.packets/${pathnameToHandoffSlug(pathname)}.json`
}

export function handoffMarkdownUrlForSlug(slug: string): string {
  return `${HANDOFF_PUBLIC_ROOT}/${encodeURIComponent(slug)}.md`
}

export function handoffDocsHrefForPathname(pathname: string): string {
  return `${HANDOFF_DOCS_ROUTE}/${pathnameToHandoffSlug(pathname)}`
}
