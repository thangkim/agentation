// =============================================================================
// Handoff — production sidecar loader
// =============================================================================

import type { HandoffNote, HandoffPacket } from './types'
import { handoffMarkdownUrlForSlug, handoffPacketUrlForPathname, pathnameToHandoffSlug } from './prod-paths'
import { validateHandoffPacket } from './packet-validation'

export type LoadProdNotesResult = {
  packet: HandoffPacket | null
  notes: HandoffNote[]
}

export async function loadProdHandoffForPathname(pathname: string): Promise<LoadProdNotesResult> {
  if (typeof fetch !== 'function') return emptyResult()
  try {
    const response = await fetch(handoffPacketUrlForPathname(pathname), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) return emptyResult()
    const packet = validateHandoffPacket(await response.json())
    if (!packet) return emptyResult()
    return { packet, notes: packet.notes }
  } catch {
    return emptyResult()
  }
}

export async function loadProdNotesForPathname(pathname: string): Promise<HandoffNote[]> {
  const result = await loadProdHandoffForPathname(pathname)
  return result.notes
}

export async function hasProdHandoffDocForPathname(pathname: string): Promise<boolean> {
  if (typeof fetch !== 'function') return false
  try {
    const response = await fetch(handoffMarkdownUrlForSlug(pathnameToHandoffSlug(pathname)), {
      cache: 'no-store',
      headers: { Accept: 'text/markdown,text/plain,*/*' },
    })
    if (!response.ok) return false
    const text = await response.text()
    return !isHtmlFallback(text, response.headers.get('content-type'))
  } catch {
    return false
  }
}

function emptyResult(): LoadProdNotesResult {
  return { packet: null, notes: [] }
}

function isHtmlFallback(text: string, contentType: string | null): boolean {
  const trimmed = text.trimStart().toLowerCase()
  return contentType?.includes('text/html') === true
    || trimmed.startsWith('<!doctype html')
    || trimmed.startsWith('<html')
}
