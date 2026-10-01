// =============================================================================
// CSS Inspector — AgentationInspector plugin for generic DOM elements
// =============================================================================

import type { AgentationInspector, InspectorResult, InspectorProperty } from '../../extension-api'
import { useCssInspection } from '../composables/use-css-inspection'
import { useCssManipulation } from '../composables/use-css-manipulation'
import { classifyElement } from './element-classifier'
import { findEditableTextNode } from './find-editable-text-node'

// Create the CSS inspector plugin
export function createCssInspector(): AgentationInspector {
  const inspection = useCssInspection()
  const manipulation = useCssManipulation()

  return {
    id: 'css-inspector',
    label: 'CSS',

    // Fallback inspector - can inspect any element
    canInspect: (_element: HTMLElement) => true,

    inspect: (element: HTMLElement): InspectorResult => {
      // Select element for manipulation tracking
      manipulation.selectElement(element)

      // Classify element and get relevance-filtered groups
      const category = classifyElement(element)
      const groups = inspection.inspectElement(element, category)

      // Convert to inspector properties
      const properties: InspectorProperty[] = []

      for (const group of groups) {
        for (const prop of group.properties) {
          const inspectorProp: InspectorProperty = {
            key: prop.name,
            label: prop.label,
            value: prop.value,
            type: prop.type === 'slider' ? 'number' : prop.type === 'text' ? 'string' : prop.type,
          }

          if (prop.options) {
            inspectorProp.options = prop.options.map((opt) => ({
              label: opt,
              value: opt,
            }))
          }

          // Add onChange handler
          inspectorProp.onChange = (newValue: unknown) => {
            manipulation.applyStyle(prop.name, String(newValue))
          }

          properties.push(inspectorProp)
        }
      }

      // Build element name
      let name = element.tagName.toLowerCase()
      if (element.id) {
        name += `#${element.id}`
      } else if (element.className && typeof element.className === 'string') {
        const firstClass = element.className.trim().split(/\s+/)[0]
        if (firstClass) {
          name += `.${firstClass}`
        }
      }

      // Inject editable text content for any element with a discoverable text node.
      // Uses deep walk so design system components (buttons, badges, etc.) work too.
      const editableTextNode = findEditableTextNode(element)
      if (editableTextNode?.nodeValue?.trim()) {
        properties.unshift({
          key: 'textContent',
          label: 'Text content',
          value: editableTextNode.nodeValue.trim(),
          type: 'string',
          onChange: (newValue: unknown) => {
            editableTextNode.nodeValue = String(newValue)
          },
        })
      }

      return {
        name,
        properties,
        metadata: {
          'Tag': element.tagName.toLowerCase(),
          'Classes': element.className || '(none)',
          'ID': element.id || '(none)',
          'Category': category,
        },
      }
    },
  }
}

// Singleton instance
let cssInspectorInstance: AgentationInspector | null = null

export function getCssInspector(): AgentationInspector {
  if (!cssInspectorInstance) {
    cssInspectorInstance = createCssInspector()
  }
  return cssInspectorInstance
}
