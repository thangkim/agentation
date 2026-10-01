// =============================================================================
// CSS Inspection — Read computed styles and group by category
// =============================================================================

import { ref } from 'vue'
import type { CssPropertyGroup, CssProperty, ElementCategory } from '../types'

// Inspect panel tab the user picked last — shared across editor instances
const rememberedTab = ref<string | null>(null)

// CSS property groups (from Phase 3 plan)
const CSS_PROPERTY_GROUPS: { name: string; label: string; properties: string[] }[] = [
  {
    name: 'layout',
    label: 'Layout',
    properties: [
      'display', 'position', 'top', 'right', 'bottom', 'left',
      'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap',
      'grid-template-columns', 'grid-template-rows',
      'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
      'overflow', 'overflow-x', 'overflow-y',
    ],
  },
  {
    name: 'typography',
    label: 'Typography',
    properties: [
      'font-size', 'font-weight', 'font-family', 'line-height',
      'text-align', 'text-decoration', 'text-transform',
      'letter-spacing', 'word-spacing', 'color',
    ],
  },
  {
    name: 'spacing',
    label: 'Spacing',
    properties: [
      'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
      'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    ],
  },
  {
    name: 'background',
    label: 'Background',
    properties: [
      'background', // Unified background control (handled specially)
      'opacity',
    ],
  },
  {
    name: 'border',
    label: 'Border',
    properties: [
      'border-width', 'border-style', 'border-color', 'border-radius',
      'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
      'border-top-left-radius', 'border-top-right-radius',
      'border-bottom-left-radius', 'border-bottom-right-radius',
    ],
  },
  {
    name: 'effects',
    label: 'Effects',
    properties: [
      'box-shadow', 'text-shadow', 'transform', 'transition',
      'filter', 'backdrop-filter', 'cursor', 'z-index',
    ],
  },
]

// Smart defaults for sliders (from Phase 3 plan - Dialkit skill)
const SLIDER_DEFAULTS: Record<string, { min: number; max: number; step: number; unit?: string }> = {
  'opacity': { min: 0, max: 1, step: 0.01 },
  'font-size': { min: 8, max: 72, step: 1, unit: 'px' },
  'font-weight': { min: 100, max: 900, step: 100 },
  'line-height': { min: 0.5, max: 3, step: 0.1 },
  'letter-spacing': { min: -5, max: 20, step: 0.5, unit: 'px' },
  'border-radius': { min: 0, max: 50, step: 1, unit: 'px' },
  'border-width': { min: 0, max: 20, step: 1, unit: 'px' },
  'gap': { min: 0, max: 48, step: 1, unit: 'px' },
  'padding': { min: 0, max: 48, step: 1, unit: 'px' },
  'padding-top': { min: 0, max: 48, step: 1, unit: 'px' },
  'padding-right': { min: 0, max: 48, step: 1, unit: 'px' },
  'padding-bottom': { min: 0, max: 48, step: 1, unit: 'px' },
  'padding-left': { min: 0, max: 48, step: 1, unit: 'px' },
  'margin': { min: -48, max: 48, step: 1, unit: 'px' },
  'margin-top': { min: -48, max: 48, step: 1, unit: 'px' },
  'margin-right': { min: -48, max: 48, step: 1, unit: 'px' },
  'margin-bottom': { min: -48, max: 48, step: 1, unit: 'px' },
  'margin-left': { min: -48, max: 48, step: 1, unit: 'px' },
  'width': { min: 0, max: 1000, step: 1, unit: 'px' },
  'height': { min: 0, max: 1000, step: 1, unit: 'px' },
  'min-width': { min: 0, max: 1000, step: 1, unit: 'px' },
  'min-height': { min: 0, max: 1000, step: 1, unit: 'px' },
  'max-width': { min: 0, max: 2000, step: 1, unit: 'px' },
  'max-height': { min: 0, max: 2000, step: 1, unit: 'px' },
  'top': { min: -500, max: 500, step: 1, unit: 'px' },
  'right': { min: -500, max: 500, step: 1, unit: 'px' },
  'bottom': { min: -500, max: 500, step: 1, unit: 'px' },
  'left': { min: -500, max: 500, step: 1, unit: 'px' },
  'z-index': { min: -100, max: 9999, step: 1 },
}

// Select options for certain properties
const SELECT_OPTIONS: Record<string, string[]> = {
  'display': ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'none'],
  'position': ['static', 'relative', 'absolute', 'fixed', 'sticky'],
  'flex-direction': ['row', 'row-reverse', 'column', 'column-reverse'],
  'flex-wrap': ['nowrap', 'wrap', 'wrap-reverse'],
  'justify-content': ['flex-start', 'flex-end', 'center', 'space-between', 'space-around', 'space-evenly'],
  'align-items': ['stretch', 'flex-start', 'flex-end', 'center', 'baseline'],
  'text-align': ['left', 'center', 'right', 'justify'],
  'text-decoration': ['none', 'underline', 'line-through', 'overline'],
  'text-transform': ['none', 'uppercase', 'lowercase', 'capitalize'],
  'overflow': ['visible', 'hidden', 'scroll', 'auto'],
  'overflow-x': ['visible', 'hidden', 'scroll', 'auto'],
  'overflow-y': ['visible', 'hidden', 'scroll', 'auto'],
  'cursor': ['auto', 'default', 'pointer', 'text', 'move', 'not-allowed', 'grab', 'grabbing'],
  'border-style': ['none', 'solid', 'dashed', 'dotted', 'double'],
}

// Normalize computed values to user-friendly equivalents
const VALUE_NORMALIZATIONS: Record<string, Record<string, string>> = {
  'text-align': { 'start': 'left', 'end': 'right' },
}

// Which property groups are most relevant for each element category
const GROUP_RELEVANCE: Record<ElementCategory, { primary: string[]; secondary: string[] }> = {
  text:        { primary: ['typography', 'spacing', 'effects'], secondary: ['layout', 'background', 'border'] },
  layout:      { primary: ['layout', 'spacing', 'background', 'border'], secondary: ['typography', 'effects'] },
  media:       { primary: ['layout', 'background', 'border', 'effects'], secondary: ['typography', 'spacing'] },
  interactive: { primary: ['typography', 'spacing', 'background', 'border'], secondary: ['layout', 'effects'] },
  unknown:     { primary: ['layout', 'typography', 'spacing', 'background', 'border', 'effects'], secondary: [] },
}

function normalizeValue(propName: string, value: string): string {
  const normMap = VALUE_NORMALIZATIONS[propName]
  return normMap?.[value] ?? value
}

// Detect background type from computed styles
function detectBackgroundType(computedStyle: CSSStyleDeclaration): {
  type: 'solid' | 'gradient' | 'image' | 'none'
  value: string
  colorValue?: string
} {
  const bgImage = computedStyle.getPropertyValue('background-image')
  const bgColor = computedStyle.getPropertyValue('background-color')

  if (bgImage && bgImage !== 'none') {
    if (bgImage.includes('gradient')) {
      return { type: 'gradient', value: bgImage }
    }
    if (bgImage.includes('url(')) {
      return { type: 'image', value: bgImage }
    }
  }

  if (bgColor && bgColor !== 'rgba(0, 0, 0, 0)') {
    return { type: 'solid', value: bgColor, colorValue: bgColor }
  }

  return { type: 'none', value: 'transparent' }
}

// Determine control type for a CSS property
function getControlType(propName: string, value: string): CssProperty['type'] {
  // Color properties
  if (propName.includes('color') || propName === 'background-color') {
    return 'color'
  }

  // Select properties
  if (SELECT_OPTIONS[propName]) {
    return 'select'
  }

  // Numeric properties (slider)
  if (SLIDER_DEFAULTS[propName]) {
    return 'slider'
  }

  // Check if value looks numeric
  const numericMatch = value.match(/^-?[\d.]+(?:px|em|rem|%|vh|vw)?$/)
  if (numericMatch) {
    return 'slider'
  }

  // Default to text
  return 'text'
}

// Parse numeric value from CSS string
function parseNumericValue(value: string): { num: number; unit: string } | null {
  const match = value.match(/^(-?[\d.]+)(px|em|rem|%|vh|vw)?$/)
  if (!match) return null
  return {
    num: parseFloat(match[1]),
    unit: match[2] || '',
  }
}

// Convert property name to label, with optional prefix removal
function propToLabel(prop: string, groupName?: string): string {
  let cleanProp = prop

  // Remove redundant group prefix from property name
  // e.g., "background-color" in "background" group → "Color"
  if (groupName && cleanProp.startsWith(groupName + '-')) {
    cleanProp = cleanProp.slice(groupName.length + 1)
  }

  // Sentence case: "border-top-left-radius" → "Top left radius"
  const label = cleanProp.split('-').join(' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function useCssInspection() {
  // Get computed styles for an element grouped by category.
  // When category is provided, tags groups as primary/secondary and sorts primary first.
  function inspectElement(element: HTMLElement, category?: ElementCategory): CssPropertyGroup[] {
    const computedStyle = window.getComputedStyle(element)
    const groups: CssPropertyGroup[] = []

    for (const group of CSS_PROPERTY_GROUPS) {
      const properties: CssProperty[] = []

      for (const propName of group.properties) {
        // Special handling for unified 'background' property
        if (propName === 'background') {
          const bg = detectBackgroundType(computedStyle)

          // Add type selector
          properties.push({
            name: 'background-type',
            label: 'Type',
            value: bg.type,
            type: 'select',
            options: ['none', 'solid', 'gradient', 'image'],
          })

          // Add appropriate control based on type
          if (bg.type === 'solid' && bg.colorValue) {
            properties.push({
              name: 'background-color',
              label: 'Color',
              value: bg.colorValue,
              type: 'color',
            })
          } else if (bg.type === 'gradient' || bg.type === 'image') {
            properties.push({
              name: 'background-image',
              label: bg.type === 'gradient' ? 'Gradient' : 'Image',
              value: bg.value,
              type: 'text',
            })
          }
          continue
        }

        const rawValue = computedStyle.getPropertyValue(propName)
        if (!rawValue) {
          continue
        }

        // Normalize values like 'start' → 'left' for better UX
        const value = normalizeValue(propName, rawValue)
        const type = getControlType(propName, value)
        const prop: CssProperty = {
          name: propName,
          label: propToLabel(propName, group.name),
          value,
          type,
        }

        // Add slider-specific properties
        if (type === 'slider') {
          const defaults = SLIDER_DEFAULTS[propName]
          if (defaults) {
            prop.min = defaults.min
            prop.max = defaults.max
            prop.step = defaults.step
            prop.unit = defaults.unit
          } else {
            // Infer from value
            const parsed = parseNumericValue(value)
            if (parsed) {
              prop.min = Math.min(0, parsed.num - 100)
              prop.max = Math.max(parsed.num + 100, 100)
              prop.step = parsed.unit === '%' ? 1 : (parsed.num % 1 === 0 ? 1 : 0.1)
              prop.unit = parsed.unit
            }
          }
        }

        // Add select options
        if (type === 'select') {
          prop.options = SELECT_OPTIONS[propName]
        }

        properties.push(prop)
      }

      if (properties.length > 0) {
        groups.push({
          name: group.name,
          label: group.label,
          properties,
        })
      }
    }

    // Tag groups by relevance and sort primary first
    if (category) {
      const rel = GROUP_RELEVANCE[category]
      for (const group of groups) {
        group.relevance = rel.primary.includes(group.name) ? 'primary' : 'secondary'
      }
      groups.sort((a, b) => {
        if (a.relevance === 'primary' && b.relevance === 'secondary') return -1
        if (a.relevance === 'secondary' && b.relevance === 'primary') return 1
        return 0
      })
    }

    return groups
  }

  // Get a single property value
  function getPropertyValue(element: HTMLElement, propName: string): string {
    return window.getComputedStyle(element).getPropertyValue(propName)
  }

  return {
    inspectElement,
    getPropertyValue,
    CSS_PROPERTY_GROUPS,
    SLIDER_DEFAULTS,
    SELECT_OPTIONS,
    GROUP_RELEVANCE,
    rememberedTab,
  }
}
