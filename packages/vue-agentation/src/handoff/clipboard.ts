// =============================================================================
// Handoff — Clipboard writers
//
// Pure formatting functions + clipboard helpers for the handoff packet and
// per-note spec copy. UI calls these from event handlers and shows toast on
// success/failure.
// =============================================================================

import type { HandoffNote, HandoffPacket } from './types'
import { buildHandoffPacket, serializeHandoffPacket, type BuildHandoffPacketInput } from './packet'

const PRELUDE = 'Holistics Agentation handoff packet · v1'
const HINT = 'Run /design-handoff in Claude to generate the durable doc.'

// ---------------------------------------------------------------------------
// Packet clipboard (all notes)
// ---------------------------------------------------------------------------

export function formatPacketClipboard(packet: HandoffPacket): string {
  const json = serializeHandoffPacket(packet)
  return `${PRELUDE}\n${HINT}\n\n\`\`\`json\n${json}\n\`\`\`\n`
}

/**
 * Build + format + write the full handoff packet to clipboard.
 * Returns true on success, false on failure.
 */
export async function writePacketToClipboard(input: BuildHandoffPacketInput): Promise<boolean> {
  const packet = buildHandoffPacket(input)
  const text = formatPacketClipboard(packet)
  return writeClipboardText(text)
}

// ---------------------------------------------------------------------------
// PII check — scan for textContent in notes
// ---------------------------------------------------------------------------

export function packetContainsTextContent(notes: HandoffNote[]): boolean {
  return notes.some(n => {
    if (n.element.textContent) return true
    return n.additionalElements?.some(el => el.textContent) ?? false
  })
}

// ---------------------------------------------------------------------------
// Shared clipboard helper
// ---------------------------------------------------------------------------

async function writeClipboardText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fallback for insecure contexts or denied permission
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      return true
    } catch {
      return false
    }
  }
}
