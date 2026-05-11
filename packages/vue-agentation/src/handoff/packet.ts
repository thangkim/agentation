// =============================================================================
// Handoff — Packet builders
//
// Pure functions that assemble a HandoffPacket from the in-memory draft and
// serialize it to JSON for clipboard transport.
// =============================================================================

import type { HandoffNote, HandoffPacket, HandoffPreferences } from './types'

export type BuildHandoffPacketInput = {
  pathname: string
  notes: HandoffNote[]
  preferences: HandoffPreferences
}

export function buildHandoffPacket(input: BuildHandoffPacketInput): HandoffPacket {
  const hasWindow = typeof window !== 'undefined'
  return {
    version: 1,
    kind: 'agentation-handoff-packet',
    id: `handoff-${Date.now()}`,
    page: {
      pathname: input.pathname,
      url: hasWindow ? window.location.href : undefined,
      viewport: hasWindow
        ? { width: window.innerWidth, height: window.innerHeight }
        : { width: 0, height: 0 },
    },
    generatedAt: Date.now(),
    preferences: input.preferences,
    notes: input.notes,
  }
}

export function serializeHandoffPacket(packet: HandoffPacket): string {
  return JSON.stringify(packet, null, 2)
}
