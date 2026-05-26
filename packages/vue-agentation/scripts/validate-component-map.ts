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
      if (m.kind === 'nested-array-payload') {
        // nestedLayerName accepts string OR string[] (per-position unique names).
        const n = m.nestedLayerName as unknown
        if (typeof n === 'string') {
          if (n.length === 0) {
            report(`${label}: nested-array-payload mapping on '${m.vueProp}' requires non-empty nestedLayerName`)
          }
        } else if (Array.isArray(n)) {
          if (n.length === 0) {
            report(`${label}: nested-array-payload mapping on '${m.vueProp}' nestedLayerName[] must be non-empty`)
          }
          for (let i = 0; i < n.length; i++) {
            if (typeof n[i] !== 'string' || (n[i] as string).length === 0) {
              report(`${label}: nested-array-payload mapping on '${m.vueProp}' nestedLayerName[${i}] must be a non-empty string`)
            }
          }
        } else {
          report(`${label}: nested-array-payload mapping on '${m.vueProp}' nestedLayerName must be string or string[]`)
        }
        if (typeof m.maxIndex !== 'number' || m.maxIndex <= 0 || !Number.isInteger(m.maxIndex)) {
          report(`${label}: nested-array-payload mapping on '${m.vueProp}' requires positive integer maxIndex`)
        }
        if (!m.vueProp.startsWith('_')) {
          report(`${label}: nested-array-payload mapping on '${m.vueProp}' must consume a walker synthetic (vueProp starts with '_')`)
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

    // ----- Classification fields (Phase 5 / Task 5.1) ----------------------
    const silentList = entry.silentProps ?? []
    const deferredKeys = Object.keys(entry.deferredProps ?? {})
    const syntheticKeys = Object.keys(entry.syntheticProps ?? {})

    if (entry.mappingMode === 'fallback-only') {
      // silentProps is allowed on fallback-only entries as documentation
      // (e.g. HForm — the wrapper has props with no visual signal even
      // though the walker DOM-clones rather than instancing). The filter
      // never runs for fallback-only (findRegisteredMapping returns null
      // early), so the declarations are documentation-only.
      // syntheticProps and deferredProps are rejected — synthetics imply
      // walker compute for a Figma instance; deferred implies a missing
      // Figma cpd to add later. Neither applies when there's no instance.
      if (deferredKeys.length > 0 || syntheticKeys.length > 0) {
        report(`${label}: fallback-only entries cannot declare syntheticProps/deferredProps (no Figma instance)`)
      }
    }

    // silentProps: non-empty strings, no duplicates.
    const silentSeen = new Set<string>()
    for (const p of silentList) {
      if (typeof p !== 'string' || p.length === 0) {
        report(`${label}: silentProps entry must be a non-empty string, got ${JSON.stringify(p)}`)
        continue
      }
      if (silentSeen.has(p)) {
        report(`${label}: duplicate silentProps entry '${p}'`)
      }
      silentSeen.add(p)
    }

    // syntheticProps: keys start with `_` (convention enforcement).
    for (const k of syntheticKeys) {
      if (!k.startsWith('_')) {
        report(`${label}: syntheticProps key '${k}' must start with '_' (walker convention)`)
      }
    }

    // Cross-bucket overlap: each Vue prop has at most one classification.
    // - silentProps ∩ deferredProps
    // - silentProps ∩ any syntheticProps.sourceProps
    // - deferredProps ∩ any syntheticProps.sourceProps
    const syntheticSources = new Set<string>()
    for (const synth of Object.values(entry.syntheticProps ?? {})) {
      for (const p of synth.sourceProps ?? []) syntheticSources.add(p)
    }
    for (const p of silentList) {
      if (deferredKeys.includes(p)) {
        report(`${label}: prop '${p}' appears in both silentProps and deferredProps`)
      }
      if (syntheticSources.has(p)) {
        report(`${label}: prop '${p}' is both silentProps and a syntheticProps sourceProp`)
      }
    }
    for (const p of deferredKeys) {
      if (syntheticSources.has(p)) {
        report(`${label}: prop '${p}' is both deferredProps and a syntheticProps sourceProp`)
      }
    }

    // propMap.vueProp ↔ silent/deferred overlap. A mapped prop cannot also
    // be classified silent or deferred. syntheticProps DOES overlap with
    // propMap by design — the synthetic feeds the PropMapping consumer.
    const mappedProps = new Set(entry.propMap.map((m) => m.vueProp))
    for (const p of silentList) {
      if (mappedProps.has(p)) {
        report(`${label}: prop '${p}' is both mapped (propMap) and silentProps`)
      }
    }
    for (const p of deferredKeys) {
      if (mappedProps.has(p)) {
        report(`${label}: prop '${p}' is both mapped (propMap) and deferredProps`)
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
    case 'nested-array-payload': {
      const n = (m as { nestedLayerName?: unknown }).nestedLayerName
      const nameOk = (typeof n === 'string' && n.length > 0) || (Array.isArray(n) && n.length > 0)
      return nameOk && typeof m.maxIndex === 'number'
    }
    case 'slot-content':
      return typeof m.slotIdentifier === 'string' && m.slotIdentifier.length > 0
    default:
      return false
  }
}
