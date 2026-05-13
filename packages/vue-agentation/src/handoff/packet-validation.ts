// =============================================================================
// Handoff — packet validation for browser-loaded sidecars
// =============================================================================

import {
  DEFAULT_HANDOFF_PREFERENCES,
  HANDOFF_SECTION_TYPES,
  type HandoffNote,
  type HandoffPacket,
  type HandoffPreferences,
  type HandoffSectionType,
} from './types'

type Dict = Record<string, unknown>

export function validateHandoffPacket(input: unknown): HandoffPacket | null {
  if (!isDict(input)) return null
  if (input.version !== 1 || input.kind !== 'agentation-handoff-packet') return null
  const page = validatePage(input.page)
  if (!page) return null
  const notes = validateNotes(input.notes)

  return {
    version: 1,
    kind: 'agentation-handoff-packet',
    id: stringOr(input.id, 'handoff-packet'),
    page,
    generatedAt: numberOr(input.generatedAt, Date.now()),
    preferences: validatePreferences(input.preferences),
    notes,
  }
}

function validatePage(input: unknown): HandoffPacket['page'] | null {
  if (!isDict(input)) return null
  const viewport = isDict(input.viewport)
    ? {
        width: numberOr(input.viewport.width, 0),
        height: numberOr(input.viewport.height, 0),
      }
    : { width: 0, height: 0 }
  return {
    pathname: stringOr(input.pathname, '/'),
    url: typeof input.url === 'string' ? input.url : undefined,
    viewport,
  }
}

function validatePreferences(input: unknown): HandoffPreferences {
  if (!isDict(input)) return { ...DEFAULT_HANDOFF_PREFERENCES }
  return {
    defaultSectionType: validateSectionType(input.defaultSectionType),
    showSpecCard: booleanOr(input.showSpecCard, DEFAULT_HANDOFF_PREFERENCES.showSpecCard),
    showConnectors: booleanOr(input.showConnectors, DEFAULT_HANDOFF_PREFERENCES.showConnectors),
    includeTextContent: booleanOr(input.includeTextContent, DEFAULT_HANDOFF_PREFERENCES.includeTextContent),
  }
}

function validateNotes(input: unknown): HandoffNote[] {
  if (!Array.isArray(input)) return []
  return input
    .map(validateNote)
    .filter((note): note is HandoffNote => note !== null)
}

function validateNote(input: unknown): HandoffNote | null {
  if (!isDict(input) || !isDict(input.element)) return null
  const id = stringOr(input.id, '')
  if (!id) return null
  const sections = Array.isArray(input.sections) ? input.sections : []
  return {
    id,
    x: numberOr(input.x, 0),
    y: numberOr(input.y, 0),
    element: input.element as HandoffNote['element'],
    additionalElements: Array.isArray(input.additionalElements)
      ? (input.additionalElements.filter(isDict) as HandoffNote['additionalElements'])
      : undefined,
    sections: sections.filter(isDict).map((section, index) => ({
      id: stringOr(section.id, `section-${index + 1}`),
      type: validateSectionType(section.type),
      body: stringOr(section.body, ''),
      properties: Array.isArray(section.properties)
        ? section.properties.filter(isDict).map((property) => ({
            key: stringOr(property.key, ''),
            value: stringOr(property.value, ''),
          }))
        : [],
    })),
    createdAt: numberOr(input.createdAt, Date.now()),
    updatedAt: typeof input.updatedAt === 'number' ? input.updatedAt : undefined,
  }
}

function validateSectionType(input: unknown): HandoffSectionType {
  return typeof input === 'string' && (HANDOFF_SECTION_TYPES as readonly string[]).includes(input)
    ? input as HandoffSectionType
    : DEFAULT_HANDOFF_PREFERENCES.defaultSectionType
}

function isDict(input: unknown): input is Dict {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
}

function stringOr(input: unknown, fallback: string): string {
  return typeof input === 'string' ? input : fallback
}

function numberOr(input: unknown, fallback: number): number {
  return typeof input === 'number' && Number.isFinite(input) ? input : fallback
}

function booleanOr(input: unknown, fallback: boolean): boolean {
  return typeof input === 'boolean' ? input : fallback
}
