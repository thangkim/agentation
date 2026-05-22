// =============================================================================
// Figma export — Clipboard writer
//
// Pure JSON on the clipboard. The Holistics Design Figma plugin runs
// JSON.parse on whatever it reads — no envelope, no markdown fence, no human
// text. The clipboard is machine-to-machine.
// =============================================================================

import type { FigmaExportPacket } from './types'

/** Serialize a packet to a JSON string. Pretty-printed for the rare debug-by-eye case. */
export function formatFigmaExportClipboard(packet: FigmaExportPacket): string {
  return JSON.stringify(packet, null, 2)
}

/**
 * Write a serialized packet to the system clipboard.
 * Returns true on success, false if both Clipboard API and the execCommand
 * fallback fail (e.g. insecure context or permission denied).
 */
export async function writeFigmaExportToClipboard(packet: FigmaExportPacket): Promise<boolean> {
  const text = formatFigmaExportClipboard(packet)
  return writeClipboardText(text)
}

async function writeClipboardText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const el = document.createElement('textarea')
      el.value = text
      el.style.position = 'fixed'
      el.style.opacity = '0'
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      return true
    } catch {
      return false
    }
  }
}
