// =============================================================================
// Handoff — Shared contracts
//
// Pure types consumed by phases 2-11. No DOM reads, no Vue. The packet shape is
// the public export contract — keep it stable across the handoff plan.
// =============================================================================

export type HandoffSectionType =
  | 'development'   // green
  | 'accessibility' // red
  | 'writing'       // indigo — UX writing (was 'design')
  | 'edge-case'     // orange — edge cases (new)
  | 'question'      // yellow
  | 'asset'         // cyan

export const HANDOFF_SECTION_TYPES: HandoffSectionType[] = [
  'development', 'accessibility', 'writing', 'edge-case', 'question', 'asset',
]

export type HandoffSectionProperty = { key: string; value: string }

export type HandoffSection = {
  id: string
  type: HandoffSectionType
  body: string
  properties: HandoffSectionProperty[]
}

export type HandoffMatchedClass = { class: string; cssProperty: string; value: string }
export type HandoffMatchedToken = { class: string; tokenName: string; cssProperty: string }

export type HandoffBoxSides = {
  top: number
  right: number
  bottom: number
  left: number
}

export type HandoffComputedStyles = {
  width: number
  height: number
  padding: HandoffBoxSides
  margin: HandoffBoxSides
  border: HandoffBoxSides
  borderRadius: string
  display?: string
  gap?: string
  flexDirection?: string
  justifyContent?: string
  alignItems?: string
  fontFamily?: string
  fontSize?: string
  fontWeight?: string
  lineHeight?: string
  color?: string
  backgroundColor?: string
}

export type HandoffBoxModel = {
  computed: HandoffComputedStyles
  tailwind: HandoffMatchedClass[]
  tokens: HandoffMatchedToken[]
  component?: { name: string; props: Record<string, unknown>; slotText?: string }
  allClasses: string[]
}

export type HandoffElementContext = {
  /** Human-readable identifier ("button \"Save\"", "paragraph: \"Welcome…\""). */
  elementName: string
  /** Raw lowercase HTML tag (`button`, `div`, …) — used by the Spec card's
   *  fallback Element header when no HDS component is detected. */
  tagName: string
  elementPath: string
  cssSelector: string
  sourceFile?: string
  role?: string
  /**
   * Opt-in only. Populated when HandoffPreferences.includeTextContent is true.
   * Capped at 200 chars to avoid baking customer PII into clipboard/screenshots.
   */
  textContent?: string
  boxModel: HandoffBoxModel
}

export type HandoffNote = {
  id: string
  /** Marker position — matches existing Annotation pattern (x as % of viewport width, y as px). */
  x: number
  y: number
  element: HandoffElementContext
  /** Multi-select can target N elements; element is the primary, additionalElements holds the rest. */
  additionalElements?: HandoffElementContext[]
  sections: HandoffSection[]
  createdAt: number
  updatedAt?: number
}

export type HandoffPreferences = {
  defaultSectionType: HandoffSectionType
  showSpecCard: boolean
  showConnectors: boolean
  /**
   * Designer must explicitly opt in before HandoffElementContext.textContent is
   * captured. PII safety per red team [C2].
   */
  includeTextContent: boolean
}

export const DEFAULT_HANDOFF_PREFERENCES: HandoffPreferences = {
  defaultSectionType: 'development',
  showSpecCard: true,
  showConnectors: true,
  includeTextContent: false,
}

export type HandoffPacketViewport = { width: number; height: number }

export type HandoffPacket = {
  version: 1
  kind: 'agentation-handoff-packet'
  id: string
  page: { pathname: string; url?: string; viewport: HandoffPacketViewport }
  generatedAt: number
  preferences: HandoffPreferences
  notes: HandoffNote[]
}

// =============================================================================
// Bands overlay (phase 7b) — re-exported from bands-geometry for public API.
// =============================================================================

export type {
  BandSet,
  BandTreeNode,
  BandSides,
  BuildBandTreeOpts,
} from './bands-geometry'

// =============================================================================
// Validation limits (consumed by storage.ts schema validator)
// =============================================================================

export const HANDOFF_LIMITS = {
  bodyMax: 5000,
  propertyKeyMax: 200,
  propertyValueMax: 200,
  textContentMax: 200,
  sourceFileMax: 500,
  classNameMax: 200,
  notesMax: 500,
  sectionsPerNoteMax: 20,
  propertiesPerSectionMax: 50,
  additionalElementsMax: 20,
} as const
