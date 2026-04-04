// =============================================================================
// useInspectPanel — Programmatic API for registering custom CSS properties
// in the control panel for specific element selectors.
//
// Usage example:
//   const inspect = useInspectPanel()
//   inspect.registerCustomProperties('.my-card', [
//     { name: 'blur', label: 'Blur', type: 'slider', value: '24', min: 0, max: 100, step: 1, unit: 'px' },
//     { name: 'theme-color', label: 'Theme', type: 'color', value: '#ff5500' },
//   ])
// =============================================================================

import { ref, type Ref } from 'vue'

// ─── Types ───────────────────────────────────────────────────────────────────

export type CustomPropertyType = 'slider' | 'color' | 'text' | 'select' | 'toggle' | 'segmented'

export interface CustomCssProperty {
  /** CSS property name (e.g. 'font-size', 'blur') */
  name: string
  /** Display label in the panel */
  label: string
  /** Control type */
  type: CustomPropertyType
  /** Initial/default value */
  value: string
  /** Slider: min value */
  min?: number
  /** Slider: max value */
  max?: number
  /** Slider: step size */
  step?: number
  /** Slider: CSS unit appended to value (e.g. 'px', 'em', '%') */
  unit?: string
  /** Select/segmented: available options */
  options?: { label: string; value: string }[]
}

export interface RegisteredEntry {
  selector: string
  properties: CustomCssProperty[]
}

// ─── Module-level singleton (shared across composable calls) ─────────────────

const registrations: Ref<RegisteredEntry[]> = ref([])

// ─── Composable ──────────────────────────────────────────────────────────────

export function useInspectPanel() {
  /**
   * Register custom CSS properties for elements matching `selector`.
   * Called multiple times for the same selector will merge/replace.
   */
  function registerCustomProperties(selector: string, properties: CustomCssProperty[]) {
    const idx = registrations.value.findIndex(r => r.selector === selector)
    if (idx >= 0) {
      // Merge: add new properties, replace existing ones by name
      const existing = registrations.value[idx].properties
      const merged = [...existing]
      for (const prop of properties) {
        const existIdx = merged.findIndex(p => p.name === prop.name)
        if (existIdx >= 0) {
          merged[existIdx] = prop
        } else {
          merged.push(prop)
        }
      }
      registrations.value = registrations.value.map((r, i) =>
        i === idx ? { selector, properties: merged } : r,
      )
    } else {
      registrations.value = [...registrations.value, { selector, properties }]
    }
  }

  /**
   * Remove all custom properties for a selector.
   */
  function unregisterCustomProperties(selector: string) {
    registrations.value = registrations.value.filter(r => r.selector !== selector)
  }

  /**
   * Get custom properties for a given element (matches by selector).
   * Returns empty array if no custom registrations match.
   */
  function getCustomProperties(element: HTMLElement): CustomCssProperty[] {
    const all: CustomCssProperty[] = []
    for (const entry of registrations.value) {
      try {
        if (element.matches(entry.selector)) {
          all.push(...entry.properties)
        }
      } catch {
        // Invalid selector — skip silently
      }
    }
    return all
  }

  return {
    registrations,
    registerCustomProperties,
    unregisterCustomProperties,
    getCustomProperties,
  }
}
