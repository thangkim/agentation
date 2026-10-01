// =============================================================================
// Code Generator — Vue code + AI instruction generation
// [RT-19] CSS value sanitization for security
// [RT-25] AI instruction escaping for quotes/newlines
// [RT-13] Slot content disclaimer
// =============================================================================

import type { Change, GeneratedCode } from '../types'
import { getControlPanelStore } from './use-control-panel-store'

// [RT-19] Unsafe CSS patterns
const UNSAFE_PATTERNS = [
  /url\s*\(/i,           // url() can contain javascript:
  /expression\s*\(/i,    // IE expression()
  /<\/?script/i,         // Script tags
  /javascript:/i,        // JS protocol
  /data:/i,              // Data URLs (can be used for attacks)
]

// [RT-19] Sanitize CSS value
function sanitizeCssValue(value: string): string {
  for (const pattern of UNSAFE_PATTERNS) {
    if (pattern.test(value)) {
      return `/* unsafe: ${value.slice(0, 20)}... */`
    }
  }
  return value
}

// [RT-25] Escape for AI instruction
function escapeForInstruction(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
}

// Format property name for Vue template (kebab-case)
function toKebabCase(str: string): string {
  return str.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
}

// Format property name for style object (camelCase)
function toCamelCase(str: string): string {
  return str.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
}

export function useCodeGenerator() {
  const store = getControlPanelStore()

  // Generate Vue template code for CSS changes
  function generateVueCode(elementPath: string): string {
    const changes = store.getChangesForElement(elementPath)
    if (changes.length === 0) return ''

    // Dedupe: keep only latest value per property
    const latestChanges = new Map<string, Change>()
    for (const change of changes) {
      latestChanges.set(change.property, change)
    }

    // Build style string
    const styleEntries: string[] = []
    for (const [prop, change] of latestChanges) {
      const safeValue = sanitizeCssValue(change.newValue)
      styleEntries.push(`${prop}: ${safeValue}`)
    }

    if (styleEntries.length === 0) return ''

    // Extract tag from path
    const tagMatch = elementPath.match(/^(\w+)/)
    const tag = tagMatch ? tagMatch[1] : 'div'

    return `<${tag} style="${styleEntries.join('; ')}">\n  <!-- content -->\n</${tag}>`
  }

  // Generate Vue style object code
  function generateVueStyleObject(elementPath: string): string {
    const changes = store.getChangesForElement(elementPath)
    if (changes.length === 0) return '{}'

    const latestChanges = new Map<string, Change>()
    for (const change of changes) {
      latestChanges.set(change.property, change)
    }

    const styleEntries: string[] = []
    for (const [prop, change] of latestChanges) {
      const camelProp = toCamelCase(prop)
      const safeValue = sanitizeCssValue(change.newValue)
      styleEntries.push(`  ${camelProp}: '${safeValue}'`)
    }

    return `{\n${styleEntries.join(',\n')}\n}`
  }

  // [RT-13] Generate AI instruction with disclaimer
  function generateAiInstruction(elementPath: string): string {
    const changes = store.getChangesForElement(elementPath)
    if (changes.length === 0) return ''

    // Dedupe: keep only latest value per property
    const latestChanges = new Map<string, Change>()
    for (const change of changes) {
      latestChanges.set(change.property, change)
    }

    const lines: string[] = [
      `Change the element at "${escapeForInstruction(elementPath)}":`,
    ]

    for (const [prop, change] of latestChanges) {
      const oldVal = escapeForInstruction(change.oldValue || 'unset')
      const newVal = escapeForInstruction(change.newValue)
      lines.push(`- Change ${prop} from '${oldVal}' to '${newVal}'`)
    }

    // [RT-13] Add disclaimer
    lines.push('')
    lines.push('Other styles and content remain unchanged.')

    return lines.join('\n')
  }

  // Generate code for HDS component prop changes
  function generateHdsCode(
    componentName: string,
    propChanges: Record<string, { old: unknown; new: unknown }>,
  ): string {
    const propEntries: string[] = []

    for (const [prop, change] of Object.entries(propChanges)) {
      const value = change.new
      if (typeof value === 'string') {
        propEntries.push(`${prop}="${value}"`)
      } else if (typeof value === 'boolean') {
        if (value) {
          propEntries.push(prop)
        }
      } else if (typeof value === 'number') {
        propEntries.push(`:${prop}="${value}"`)
      }
    }

    const propsStr = propEntries.length > 0 ? ` ${propEntries.join(' ')}` : ''
    return `<H${componentName}${propsStr}>\n  <!-- slot content -->\n</H${componentName}>`
  }

  // Generate AI instruction for HDS component
  function generateHdsAiInstruction(
    componentName: string,
    elementPath: string,
    propChanges: Record<string, { old: unknown; new: unknown }>,
  ): string {
    const lines: string[] = [
      `Change the H${componentName} at "${escapeForInstruction(elementPath)}":`,
    ]

    for (const [prop, change] of Object.entries(propChanges)) {
      const oldVal = escapeForInstruction(String(change.old ?? 'unset'))
      const newVal = escapeForInstruction(String(change.new))
      lines.push(`- Change ${prop} from '${oldVal}' to '${newVal}'`)
    }

    // [RT-13] Add disclaimer
    lines.push('')
    lines.push('Other props and slot content remain unchanged.')

    return lines.join('\n')
  }

  // Generate both Vue code and AI instruction
  function generateCode(elementPath: string): GeneratedCode {
    return {
      vue: generateVueCode(elementPath),
      aiInstruction: generateAiInstruction(elementPath),
    }
  }

  // Copy to clipboard helper
  async function copyToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      try {
        document.execCommand('copy')
        return true
      } catch {
        return false
      } finally {
        document.body.removeChild(textarea)
      }
    }
  }

  return {
    generateVueCode,
    generateVueStyleObject,
    generateAiInstruction,
    generateHdsCode,
    generateHdsAiInstruction,
    generateCode,
    copyToClipboard,
    sanitizeCssValue,
    escapeForInstruction,
  }
}
