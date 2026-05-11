// =============================================================================
// Handoff — localStorage adapter with strict schema validation
//
// Red team [C1]: parse() input is untrusted. Validate per-note, reject
// prototype-pollution keys, cap string lengths, coerce invalid enums.
// Red team [H13]: never persists screenshot data URLs — saveDraft signature
// does not accept them.
// =============================================================================

import {
  DEFAULT_HANDOFF_PREFERENCES,
  HANDOFF_LIMITS,
  HANDOFF_SECTION_TYPES,
  type HandoffBoxModel,
  type HandoffBoxSides,
  type HandoffComputedStyles,
  type HandoffElementContext,
  type HandoffMatchedClass,
  type HandoffMatchedToken,
  type HandoffNote,
  type HandoffPreferences,
  type HandoffSection,
  type HandoffSectionProperty,
  type HandoffSectionType,
} from './types'

const STORAGE_KEY_PREFIX = 'agentation-handoff-draft-'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export class HandoffStorageQuotaError extends Error {
  constructor(message = 'Handoff draft exceeds localStorage quota') {
    super(message)
    this.name = 'HandoffStorageQuotaError'
  }
}

export type HandoffDraft = {
  notes: HandoffNote[]
  preferences: HandoffPreferences
}

export function getStorageKey(pathname: string): string {
  return `${STORAGE_KEY_PREFIX}${pathname}`
}

export function loadDraft(pathname: string): HandoffDraft {
  if (typeof window === 'undefined') return emptyDraft()
  try {
    const raw = window.localStorage.getItem(getStorageKey(pathname))
    if (!raw) return emptyDraft()
    const parsed: unknown = JSON.parse(raw)
    if (!isPlainObject(parsed)) return emptyDraft()
    return {
      notes: validateNotes(parsed.notes),
      preferences: validatePreferences(parsed.preferences),
    }
  } catch {
    return emptyDraft()
  }
}

/**
 * Persist handoff draft.
 *
 * Does NOT accept screenshots — screenshot data URLs are not part of the
 * persisted draft schema. Callers must keep screenshots in memory only.
 *
 * Throws HandoffStorageQuotaError on QuotaExceededError so the composable can
 * surface a toast and pause further autosaves. Other errors are swallowed
 * (best-effort persistence).
 */
export function saveDraft(
  pathname: string,
  notes: HandoffNote[],
  preferences: HandoffPreferences,
): void {
  if (typeof window === 'undefined') return
  const payload = JSON.stringify({ notes, preferences })
  try {
    window.localStorage.setItem(getStorageKey(pathname), payload)
  } catch (err) {
    if (isQuotaExceeded(err)) {
      throw new HandoffStorageQuotaError()
    }
    // Swallow other errors (e.g. private mode storage denied) — autosave is best-effort.
  }
}

export function clearDraft(pathname: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(getStorageKey(pathname))
  } catch {
    // ignore
  }
}

// =============================================================================
// Internals
// =============================================================================

function emptyDraft(): HandoffDraft {
  return { notes: [], preferences: { ...DEFAULT_HANDOFF_PREFERENCES } }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isQuotaExceeded(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: number }
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22
}

function safeAssign<T extends object>(target: T, source: Record<string, unknown>): T {
  for (const [key, value] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) continue
    ;(target as Record<string, unknown>)[key] = value
  }
  return target
}

function capString(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.length > max ? value.slice(0, max) : value
}

function validatePreferences(input: unknown): HandoffPreferences {
  const defaults = { ...DEFAULT_HANDOFF_PREFERENCES }
  if (!isPlainObject(input)) return defaults
  const out = safeAssign(defaults, input)
  out.defaultSectionType = validateSectionType(out.defaultSectionType)
  out.showSpecCard = typeof out.showSpecCard === 'boolean' ? out.showSpecCard : DEFAULT_HANDOFF_PREFERENCES.showSpecCard
  out.showConnectors = typeof out.showConnectors === 'boolean' ? out.showConnectors : DEFAULT_HANDOFF_PREFERENCES.showConnectors
  out.includeTextContent = typeof out.includeTextContent === 'boolean' ? out.includeTextContent : DEFAULT_HANDOFF_PREFERENCES.includeTextContent
  return out
}

function validateSectionType(input: unknown): HandoffSectionType {
  return typeof input === 'string' && (HANDOFF_SECTION_TYPES as string[]).includes(input)
    ? (input as HandoffSectionType)
    : DEFAULT_HANDOFF_PREFERENCES.defaultSectionType
}

function validateNotes(input: unknown): HandoffNote[] {
  if (!Array.isArray(input)) return []
  const out: HandoffNote[] = []
  for (const candidate of input) {
    const note = validateNote(candidate)
    if (note) out.push(note)
    if (out.length >= HANDOFF_LIMITS.notesMax) break
  }
  return out
}

function validateNote(input: unknown): HandoffNote | null {
  if (!isPlainObject(input)) return null
  const id = typeof input.id === 'string' && input.id ? input.id : null
  if (!id) return null
  const element = validateElement(input.element)
  if (!element) return null
  const x = typeof input.x === 'number' && Number.isFinite(input.x) ? input.x : 0
  const y = typeof input.y === 'number' && Number.isFinite(input.y) ? input.y : 0
  const createdAt = typeof input.createdAt === 'number' && Number.isFinite(input.createdAt) ? input.createdAt : Date.now()
  const updatedAt = typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) ? input.updatedAt : undefined
  const sections = validateSections(input.sections)
  const additionalElements = validateAdditionalElements(input.additionalElements)
  const note: HandoffNote = { id, x, y, element, sections, createdAt }
  if (updatedAt !== undefined) note.updatedAt = updatedAt
  if (additionalElements.length) note.additionalElements = additionalElements
  return note
}

function validateAdditionalElements(input: unknown): HandoffElementContext[] {
  if (!Array.isArray(input)) return []
  const out: HandoffElementContext[] = []
  for (const candidate of input) {
    const el = validateElement(candidate)
    if (el) out.push(el)
    if (out.length >= HANDOFF_LIMITS.additionalElementsMax) break
  }
  return out
}

function validateSections(input: unknown): HandoffSection[] {
  if (!Array.isArray(input)) return []
  const out: HandoffSection[] = []
  for (const candidate of input) {
    const section = validateSection(candidate)
    if (section) out.push(section)
    if (out.length >= HANDOFF_LIMITS.sectionsPerNoteMax) break
  }
  return out
}

function validateSection(input: unknown): HandoffSection | null {
  if (!isPlainObject(input)) return null
  const id = typeof input.id === 'string' && input.id ? input.id : null
  if (!id) return null
  return {
    id,
    type: validateSectionType(input.type),
    body: capString(input.body, HANDOFF_LIMITS.bodyMax),
    properties: validateProperties(input.properties),
  }
}

function validateProperties(input: unknown): HandoffSectionProperty[] {
  if (!Array.isArray(input)) return []
  const out: HandoffSectionProperty[] = []
  for (const candidate of input) {
    if (!isPlainObject(candidate)) continue
    out.push({
      key: capString(candidate.key, HANDOFF_LIMITS.propertyKeyMax),
      value: capString(candidate.value, HANDOFF_LIMITS.propertyValueMax),
    })
    if (out.length >= HANDOFF_LIMITS.propertiesPerSectionMax) break
  }
  return out
}

function validateElement(input: unknown): HandoffElementContext | null {
  if (!isPlainObject(input)) return null
  const elementName = capString(input.elementName, HANDOFF_LIMITS.classNameMax)
  const elementPath = capString(input.elementPath, HANDOFF_LIMITS.sourceFileMax)
  const cssSelector = capString(input.cssSelector, HANDOFF_LIMITS.sourceFileMax)
  if (!elementName && !elementPath && !cssSelector) return null
  const tagName = capString(input.tagName, HANDOFF_LIMITS.classNameMax)
  const out: HandoffElementContext = {
    elementName,
    tagName,
    elementPath,
    cssSelector,
    boxModel: validateBoxModel(input.boxModel),
  }
  const sourceFile = capString(input.sourceFile, HANDOFF_LIMITS.sourceFileMax)
  if (sourceFile) out.sourceFile = sourceFile
  const role = capString(input.role, HANDOFF_LIMITS.classNameMax)
  if (role) out.role = role
  const textContent = capString(input.textContent, HANDOFF_LIMITS.textContentMax)
  if (textContent) out.textContent = textContent
  return out
}

function validateBoxModel(input: unknown): HandoffBoxModel {
  if (!isPlainObject(input)) return emptyBoxModel()
  return {
    computed: validateComputed(input.computed),
    tailwind: validateMatchedClasses(input.tailwind),
    tokens: validateMatchedTokens(input.tokens),
    component: validateComponent(input.component),
    allClasses: validateClassNames(input.allClasses),
  }
}

function emptyBoxModel(): HandoffBoxModel {
  return {
    computed: emptyComputed(),
    tailwind: [],
    tokens: [],
    allClasses: [],
  }
}

function emptyComputed(): HandoffComputedStyles {
  return {
    width: 0,
    height: 0,
    padding: zeroSides(),
    margin: zeroSides(),
    border: zeroSides(),
    borderRadius: '0px',
  }
}

function zeroSides(): HandoffBoxSides {
  return { top: 0, right: 0, bottom: 0, left: 0 }
}

function validateComputed(input: unknown): HandoffComputedStyles {
  if (!isPlainObject(input)) return emptyComputed()
  const out: HandoffComputedStyles = {
    width: numberOr(input.width, 0),
    height: numberOr(input.height, 0),
    padding: validateSides(input.padding),
    margin: validateSides(input.margin),
    border: validateSides(input.border),
    borderRadius: capString(input.borderRadius, HANDOFF_LIMITS.classNameMax) || '0px',
  }
  const optionalStrings = ['display', 'gap', 'flexDirection', 'justifyContent', 'alignItems', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor'] as const
  for (const key of optionalStrings) {
    const value = capString(input[key], HANDOFF_LIMITS.classNameMax)
    if (value) out[key] = value
  }
  return out
}

function validateSides(input: unknown): HandoffBoxSides {
  if (!isPlainObject(input)) return zeroSides()
  return {
    top: numberOr(input.top, 0),
    right: numberOr(input.right, 0),
    bottom: numberOr(input.bottom, 0),
    left: numberOr(input.left, 0),
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function validateMatchedClasses(input: unknown): HandoffMatchedClass[] {
  if (!Array.isArray(input)) return []
  const out: HandoffMatchedClass[] = []
  for (const candidate of input) {
    if (!isPlainObject(candidate)) continue
    out.push({
      class: capString(candidate.class, HANDOFF_LIMITS.classNameMax),
      cssProperty: capString(candidate.cssProperty, HANDOFF_LIMITS.classNameMax),
      value: capString(candidate.value, HANDOFF_LIMITS.classNameMax),
    })
  }
  return out
}

function validateMatchedTokens(input: unknown): HandoffMatchedToken[] {
  if (!Array.isArray(input)) return []
  const out: HandoffMatchedToken[] = []
  for (const candidate of input) {
    if (!isPlainObject(candidate)) continue
    out.push({
      class: capString(candidate.class, HANDOFF_LIMITS.classNameMax),
      tokenName: capString(candidate.tokenName, HANDOFF_LIMITS.classNameMax),
      cssProperty: capString(candidate.cssProperty, HANDOFF_LIMITS.classNameMax),
    })
  }
  return out
}

function validateComponent(input: unknown): HandoffBoxModel['component'] {
  if (!isPlainObject(input)) return undefined
  const name = capString(input.name, HANDOFF_LIMITS.classNameMax)
  if (!name) return undefined
  const propsInput = isPlainObject(input.props) ? input.props : {}
  const props: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(propsInput)) {
    if (FORBIDDEN_KEYS.has(key)) continue
    props[key] = value
  }
  return { name, props }
}

function validateClassNames(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const value of input) {
    if (typeof value !== 'string') continue
    out.push(value.length > HANDOFF_LIMITS.classNameMax ? value.slice(0, HANDOFF_LIMITS.classNameMax) : value)
  }
  return out
}
