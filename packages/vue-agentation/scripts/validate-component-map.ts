// =============================================================================
// Component-map validator
//
// Lints src/figma-export/hds-component-map.ts for structural issues that
// TypeScript can't catch — duplicate Vue names, missing figmaKey,
// wrong propMap shape for the declared mappingMode, malformed icon library.
//
// Invoked via the vitest spec in src/figma-export/hds-component-map-validator.spec.ts
// (CI fails on any returned error). The collectComponentMapErrors() helper
// returns an array of human-readable error strings — empty when clean.
// =============================================================================

import {
  HDS_COMPONENT_MAP,
  type ComponentMapEntry,
  type PropMapping,
} from '../src/figma-export/hds-component-map'
import { HDS_ICON_LIBRARY } from '../src/figma-export/hds-icon-library'

export function collectComponentMapErrors(): string[] {
  const errors: string[] = []
  const report = (msg: string): void => { errors.push(msg) }

  const entryLabel = (entry: ComponentMapEntry): string =>
    entry.figmaSubcomponent
      ? `${entry.vueName} (${entry.figmaSubcomponent})`
      : entry.vueName

  // ----- Duplicate (vueName, figmaSubcomponent) detection -------------------
  const seen = new Set<string>()
  for (const entry of HDS_COMPONENT_MAP) {
    const key = `${entry.vueName}::${entry.figmaSubcomponent ?? ''}`
    if (seen.has(key)) {
      report(`duplicate registry entry for ${entryLabel(entry)}`)
    }
    seen.add(key)
  }

  // ----- Per-entry structural checks ----------------------------------------
  for (const entry of HDS_COMPONENT_MAP) {
    const label = entryLabel(entry)

    if (entry.mappingMode === 'fallback-only') {
      if (entry.figmaKey !== '') {
        report(`${label}: fallback-only entries must have empty figmaKey, got '${entry.figmaKey}'`)
      }
    } else if (entry.figmaKey === '__icon_by_name__') {
      if (entry.vueName !== 'HIcon') {
        report(`${label}: '__icon_by_name__' sentinel is reserved for HIcon`)
      }
    } else if (entry.figmaKey.length === 0) {
      report(`${label}: figmaKey is required for ${entry.mappingMode} mode`)
    }

    if (entry.mappingMode !== 'full') {
      if (entry.propMap.length !== 0) {
        report(`${label}: propMap must be empty for ${entry.mappingMode} mode`)
      }
      if (entry.defaultVariant !== undefined) {
        report(`${label}: defaultVariant only applies to 'full' mode`)
      }
    }

    for (const m of entry.propMap) {
      if (!isValidMapping(m)) {
        report(`${label}: malformed PropMapping ${JSON.stringify(m)}`)
        continue
      }
      if (m.kind === 'presence') {
        if (!m.trueValue || !m.falseValue) {
          report(`${label}: presence mapping on '${m.vueProp}' requires non-empty trueValue and falseValue`)
        }
      }
      if (m.kind === 'icon-swap' || m.kind === 'nested-icon-swap') {
        if (Object.keys(m.iconLibraryKeyByName).length === 0) {
          report(`${label}: ${m.kind} mapping on '${m.vueProp}' has empty iconLibraryKeyByName`)
        }
      }
      if (m.kind === 'nested-variant' || m.kind === 'nested-text' || m.kind === 'nested-icon-swap' || m.kind === 'nested-boolean-presence' || m.kind === 'nested-presence') {
        if (typeof m.nestedLayerName !== 'string' || m.nestedLayerName.length === 0) {
          report(`${label}: ${m.kind} mapping on '${m.vueProp}' requires non-empty nestedLayerName`)
        }
      }
      if (m.kind === 'nested-presence') {
        if (!m.trueValue || !m.falseValue) {
          report(`${label}: nested-presence mapping on '${m.vueProp}' requires non-empty trueValue and falseValue`)
        }
      }
      if (m.kind === 'slot-content') {
        if (typeof m.slotIdentifier !== 'string' || m.slotIdentifier.length === 0) {
          report(`${label}: slot-content mapping on '${m.vueProp}' requires non-empty slotIdentifier`)
        }
      }
    }
  }

  // ----- Icon library sanity check ------------------------------------------
  const iconEntries = Object.entries(HDS_ICON_LIBRARY)
  if (iconEntries.length === 0) {
    report('HDS_ICON_LIBRARY is empty')
  }
  for (const [name, key] of iconEntries) {
    if (typeof key !== 'string' || !/^[0-9a-f]{40}$/i.test(key)) {
      report(`HDS_ICON_LIBRARY['${name}'] does not look like a Figma component key: '${key}'`)
    }
  }

  return errors
}

function isValidMapping(m: PropMapping): boolean {
  if (typeof (m as { vueProp?: unknown }).vueProp !== 'string') return false
  switch (m.kind) {
    case 'variant':
      return typeof m.figmaProperty === 'string' && m.figmaProperty.length > 0
    case 'text':
    case 'boolean':
    case 'boolean-presence':
      return typeof m.figmaSlot === 'string' && m.figmaSlot.length > 0
    case 'presence':
      return typeof m.figmaProperty === 'string' && m.figmaProperty.length > 0
    case 'icon-swap':
      return typeof m.figmaSlot === 'string' && m.figmaSlot.length > 0 && typeof m.iconLibraryKeyByName === 'object'
    case 'nested-variant':
      return typeof m.figmaProperty === 'string' && m.figmaProperty.length > 0
    case 'nested-text':
      return typeof m.figmaSlot === 'string' && m.figmaSlot.length > 0
    case 'nested-boolean-presence':
      return typeof m.figmaSlot === 'string' && m.figmaSlot.length > 0
    case 'nested-presence':
      return typeof m.figmaProperty === 'string' && m.figmaProperty.length > 0
    case 'nested-icon-swap':
      return typeof m.figmaSlot === 'string' && m.figmaSlot.length > 0 && typeof m.iconLibraryKeyByName === 'object'
    case 'slot-content':
      return typeof m.slotIdentifier === 'string' && m.slotIdentifier.length > 0
    default:
      return false
  }
}
