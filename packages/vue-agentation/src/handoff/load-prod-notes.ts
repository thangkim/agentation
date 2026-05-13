// =============================================================================
// Handoff — production sidecar loader
// =============================================================================

import type { HandoffNote, HandoffPacket } from './types'
import { handoffPacketUrlForPathname } from './prod-paths'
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

function emptyResult(): LoadProdNotesResult {
  return { packet: null, notes: [] }
}
