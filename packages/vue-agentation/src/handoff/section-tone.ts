// =============================================================================
// Handoff — Section tone helpers
//
// Single source of truth for the section-type → accent color mapping and the
// "most frequent section type in a note" computation. Consumed by the marker,
// connector, panel, and section header so the visual language stays in lock-
// step across surfaces.
// =============================================================================

import type { HandoffNote, HandoffSectionType } from './types'

/**
 * Section tones reuse the live `--agentation-color-*` CSS tokens injected by
 * `use-toolbar-state.ts`. P3-aware browsers automatically get the wide-gamut
 * value via the same token. Consumers should pass these strings directly to
 * `style="background: ..."` or `:tone="..."` — never re-hardcode the hex.
 */
export const SECTION_TONE_COLORS: Record<HandoffSectionType, string> = {
  development:   'var(--agentation-color-green)',
  accessibility: 'var(--agentation-color-red)',
  writing:       'var(--agentation-color-indigo)',
  'edge-case':   'var(--agentation-color-orange)',
  question:      'var(--agentation-color-yellow)',
  asset:         'var(--agentation-color-cyan)',
}

/**
 * Most-frequent section type in a note. Falls back to the first section's
 * type when no clear winner; defaults to 'development' for empty notes.
 */
export function dominantSectionType(note: HandoffNote): HandoffSectionType {
  const counts = new Map<HandoffSectionType, number>()
  for (const s of note.sections) {
    counts.set(s.type, (counts.get(s.type) ?? 0) + 1)
  }
  let best: HandoffSectionType = note.sections[0]?.type ?? 'development'  // 'development' is always a valid type
  let bestCount = 0
  for (const [type, count] of counts) {
    if (count > bestCount) {
      best = type
      bestCount = count
    }
  }
  return best
}

/** Convenience: tone color for a note (dominant section type → color). */
export function dominantSectionTone(note: HandoffNote): string {
  return SECTION_TONE_COLORS[dominantSectionType(note)]
}
