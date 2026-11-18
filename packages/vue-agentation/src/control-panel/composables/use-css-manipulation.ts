// =============================================================================
// CSS Manipulation — Apply inline styles with original tracking
// [RT-18] Stores selector path, not element reference (handles re-renders)
// [RT-24] Merges transform/filter instead of overwriting
// =============================================================================

import { ref, computed } from 'vue'
import { getControlPanelStore } from './use-control-panel-store'
import { findEditableTextNode } from '../inspectors/find-editable-text-node'
import { isVariableToken, resolveToken, tokenWrites, type TokenSpec } from '../inspectors/design-tokens'
import type { TokenChange } from '../types'
import { isInPage, isRemoteElement, querySelectorDeep } from '../../utils/frame-pierce'
import { setRemoteStyle } from '../../utils/remote-frame'

// Escape special CSS selector characters in class names (e.g. Tailwind's `max-w-[800px]`)
function escapeCssSelector(className: string): string {
  return className.replace(/([[\](){}.:!@#$%^&*+/\\,])/g, '\\$1')
}

// Generate unique selector path for an element
function getElementPath(element: HTMLElement): string {
  const path: string[] = []
  let current: HTMLElement | null = element

  while (current && current !== document.body) {
    let selector = current.tagName.toLowerCase()

    // Add ID if present
    if (current.id) {
      selector += `#${escapeCssSelector(current.id)}`
      path.unshift(selector)
      break // ID is unique enough
    }

    // Add classes
    if (current.className && typeof current.className === 'string') {
      const classes = current.className.trim().split(/\s+/).slice(0, 2)
      if (classes.length > 0) {
        selector += `.${classes.map(escapeCssSelector).join('.')}`
      }
    }

    // Add nth-child for uniqueness
    const parent = current.parentElement
    if (parent) {
      const siblings = Array.from(parent.children)
      const index = siblings.indexOf(current)
      if (siblings.filter((s) => s.tagName === current!.tagName).length > 1) {
        selector += `:nth-child(${index + 1})`
      }
    }

    path.unshift(selector)
    current = current.parentElement
  }

  return path.join(' > ')
}

// Inline writes go through these so an element inside a frame the page cannot
// read (mirrored by the extension's frame agent) changes in the real frame too.
function writeStyle(el: HTMLElement, prop: string, value: string) {
  el.style.setProperty(prop, value, 'important')
  if (isRemoteElement(el)) setRemoteStyle(el, prop, value)
}

function clearStyle(el: HTMLElement, prop: string) {
  el.style.removeProperty(prop)
  if (isRemoteElement(el)) setRemoteStyle(el, prop, '')
}

// [RT-24] Merge transforms intelligently
function mergeTransforms(existing: string, newTransform: string): string {
  if (!existing || existing === 'none') return newTransform
  if (!newTransform || newTransform === 'none') return existing

  // Parse transforms into function map
  const parseTransforms = (str: string): Map<string, string> => {
    const map = new Map<string, string>()
    const regex = /(\w+)\(([^)]+)\)/g
    let match
    while ((match = regex.exec(str)) !== null) {
      map.set(match[1], match[2])
    }
    return map
  }

  const existingMap = parseTransforms(existing)
  const newMap = parseTransforms(newTransform)

  // Merge (new values override existing)
  for (const [key, value] of newMap) {
    existingMap.set(key, value)
  }

  // Reconstruct
  return Array.from(existingMap.entries())
    .map(([fn, args]) => `${fn}(${args})`)
    .join(' ')
}

// [RT-24] Merge filters intelligently
function mergeFilters(existing: string, newFilter: string): string {
  if (!existing || existing === 'none') return newFilter
  if (!newFilter || newFilter === 'none') return existing

  const parseFilters = (str: string): Map<string, string> => {
    const map = new Map<string, string>()
    const regex = /(\w+)\(([^)]+)\)/g
    let match
    while ((match = regex.exec(str)) !== null) {
      map.set(match[1], match[2])
    }
    return map
  }

  const existingMap = parseFilters(existing)
  const newMap = parseFilters(newFilter)

  for (const [key, value] of newMap) {
    existingMap.set(key, value)
  }

  return Array.from(existingMap.entries())
    .map(([fn, args]) => `${fn}(${args})`)
    .join(' ')
}

// =============================================================================
// Singleton state for manipulation (shared across all component instances)
// =============================================================================
const sharedSelectedPath = ref<string | null>(null)
const sharedOriginalStyles = ref<Map<string, Map<string, string>>>(new Map())
const sharedOriginalTextContent = ref<Map<string, string>>(new Map())
const sharedOriginalClassName = ref<Map<string, string>>(new Map())
// The selected element itself. The path below is built from class names, so it
// stops matching once a token swap changes those classes; the path stays the
// key for change tracking and the fallback after a re-render.
let selectedElementRef: WeakRef<HTMLElement> | null = null

export function useCssManipulation() {
  // [RT-18] Use shared singleton refs so all components see same state
  const selectedPath = sharedSelectedPath
  const originalStyles = sharedOriginalStyles
  const originalTextContent = sharedOriginalTextContent
  const originalClassName = sharedOriginalClassName

  const store = getControlPanelStore()

  // [RT-18] Re-resolve element before each operation
  function getElement(): HTMLElement | null {
    if (!selectedPath.value) return null
    const held = selectedElementRef?.deref()
    if (held && held.isConnected) return held
    const el = querySelectorDeep(selectedPath.value)
    if (!el || !isInPage(el)) {
      // Element gone — clear selection
      selectedPath.value = null
      return null
    }
    return el
  }

  // Select an element for manipulation
  function selectElement(element: HTMLElement) {
    // Re-selecting the held element keeps its original path (its classes may have changed since)
    const held = selectedElementRef?.deref()
    const path = held === element && selectedPath.value ? selectedPath.value : getElementPath(element)
    selectedPath.value = path
    selectedElementRef = new WeakRef(element)

    // Store original inline styles
    if (!originalStyles.value.has(path)) {
      const styleMap = new Map<string, string>()
      for (let i = 0; i < element.style.length; i++) {
        const prop = element.style[i]
        styleMap.set(prop, element.style.getPropertyValue(prop))
      }
      originalStyles.value.set(path, styleMap)
    }

    if (!originalClassName.value.has(path)) {
      originalClassName.value.set(path, element.getAttribute('class') ?? '')
    }

    if (!originalTextContent.value.has(path)) {
      const textNode = findEditableTextNode(element)
      originalTextContent.value.set(path, textNode?.nodeValue ?? '')
    }
  }

  // Deselect current element
  function deselectElement() {
    selectedPath.value = null
    selectedElementRef = null
  }

  // Apply a style change
  function applyStyle(prop: string, value: string): boolean {
    const el = getElement()
    if (!el) return false

    const path = selectedPath.value!
    const originals = originalStyles.value.get(path) || new Map()
    const oldValue = el.style.getPropertyValue(prop) || originals.get(prop) || ''

    // [RT-24] Handle transform/filter merging
    // Use 'important' priority to override Tailwind's important mode
    if (prop === 'transform') {
      const merged = mergeTransforms(el.style.transform, value)
      writeStyle(el, 'transform', merged)
    } else if (prop === 'filter') {
      const merged = mergeFilters(el.style.filter, value)
      writeStyle(el, 'filter', merged)
    } else {
      writeStyle(el, prop, value)
    }

    // Track change
    store.trackChange({
      elementPath: path,
      property: prop,
      oldValue,
      newValue: value,
      timestamp: Date.now(),
    })

    return true
  }

  // Swap in a design-system token class. The same-family classes it replaces are removed,
  // and the token's values are pinned inline so it wins over classes it can't
  // remove (p-4 can't beat a leftover py-2 by class order alone). A CSS-variable
  // token touches no class: it is written inline as the reference itself
  // (`color: var(--ink)`), so the element keeps following the variable. A
  // value token (a text style such as `title`) touches no class either: its
  // declarations are written inline as the design system gives them.
  function applyToken(prop: string, className: string, spec: TokenSpec, oldLabel: string): Record<string, string> | null {
    const el = getElement()
    if (!el) return null

    const path = selectedPath.value!
    const writes = tokenWrites(className, spec)
    const isVariable = isVariableToken(className)
    const byClass = !writes && !isVariable
    const removed = byClass ? Array.from(el.classList).filter(cls => cls !== className && spec.family.test(cls)) : []
    const inline = writes
      ? { ...writes }
      : isVariable
        ? Object.fromEntries(spec.cssProps.map(cssProp => [cssProp, className]))
        : resolveToken(className, spec.cssProps, el.ownerDocument)
    const previousInline: Record<string, string> = {}
    for (const cssProp of spec.cssProps) previousInline[cssProp] = el.style.getPropertyValue(cssProp)

    const token: TokenChange = { added: className, removed, inline, previousInline, ...(byClass ? {} : { inlineOnly: true }) }
    applyTokenChange(el, token, 'forward')

    store.trackChange({
      elementPath: path,
      property: prop,
      oldValue: oldLabel,
      newValue: className,
      timestamp: Date.now(),
      token,
    })

    return inline
  }

  function setInline(el: HTMLElement, values: Record<string, string>) {
    for (const [cssProp, value] of Object.entries(values)) {
      if (value) writeStyle(el, cssProp, value)
      else clearStyle(el, cssProp)
    }
  }

  function applyTokenChange(el: HTMLElement, token: TokenChange, direction: 'forward' | 'back') {
    const byClass = !token.inlineOnly && !isVariableToken(token.added)
    if (direction === 'forward') {
      if (byClass) {
        el.classList.remove(...token.removed)
        el.classList.add(token.added)
      }
      setInline(el, token.inline)
    } else {
      if (byClass) {
        el.classList.remove(token.added)
        el.classList.add(...token.removed)
      }
      setInline(el, token.previousInline)
    }
  }

  function applyTextContent(value: string): boolean {
    const el = getElement()
    if (!el) return false

    const textNode = findEditableTextNode(el)
    if (!textNode) return false

    const path = selectedPath.value!
    const oldValue = textNode.nodeValue ?? originalTextContent.value.get(path) ?? ''
    textNode.nodeValue = value

    store.trackChange({
      elementPath: path,
      property: 'textContent',
      oldValue,
      newValue: value,
      timestamp: Date.now(),
    })

    return true
  }

  // Reset a property to original value
  function resetProperty(prop: string): boolean {
    const el = getElement()
    if (!el) return false

    const path = selectedPath.value!
    if (prop === 'textContent') {
      const textNode = findEditableTextNode(el)
      if (!textNode) return false
      textNode.nodeValue = originalTextContent.value.get(path) ?? ''
      return true
    }

    const originals = originalStyles.value.get(path)
    const originalValue = originals?.get(prop)

    if (originalValue !== undefined) {
      writeStyle(el, prop, originalValue)
    } else {
      clearStyle(el, prop)
    }

    return true
  }

  // Reset all properties for current element
  function resetAllProperties(): boolean {
    const el = getElement()
    if (!el) return false

    const path = selectedPath.value!
    const originals = originalStyles.value.get(path)

    // Clear current inline styles
    for (const prop of Array.from(el.style)) clearStyle(el, prop)

    // Restore token classes swapped by applyToken
    const className = originalClassName.value.get(path)
    if (className !== undefined) el.setAttribute('class', className)

    // Restore originals
    if (originals) {
      for (const [prop, value] of originals) {
        writeStyle(el, prop, value)
      }
    }

    const textNode = findEditableTextNode(el)
    if (textNode) {
      textNode.nodeValue = originalTextContent.value.get(path) ?? ''
    }

    store.clearChanges(path)
    return true
  }

  // Get current inline styles
  function getCurrentStyles(): Record<string, string> {
    const el = getElement()
    if (!el) return {}

    const styles: Record<string, string> = {}
    for (let i = 0; i < el.style.length; i++) {
      const prop = el.style[i]
      styles[prop] = el.style.getPropertyValue(prop)
    }
    return styles
  }

  // Apply undo entry
  function applyUndo(changes: { property: string; oldValue: string; token?: TokenChange }[]): boolean {
    const el = getElement()
    if (!el) return false

    for (const change of [...changes].reverse()) {
      if (change.token) {
        applyTokenChange(el, change.token, 'back')
      } else if (change.property === 'textContent') {
        const textNode = findEditableTextNode(el)
        if (textNode) textNode.nodeValue = change.oldValue
      } else if (change.oldValue) {
        writeStyle(el, change.property, change.oldValue)
      } else {
        clearStyle(el, change.property)
      }
    }
    return true
  }

  // Apply redo entry
  function applyRedo(changes: { property: string; newValue: string; token?: TokenChange }[]): boolean {
    const el = getElement()
    if (!el) return false

    for (const change of changes) {
      if (change.token) {
        applyTokenChange(el, change.token, 'forward')
      } else if (change.property === 'textContent') {
        const textNode = findEditableTextNode(el)
        if (textNode) textNode.nodeValue = change.newValue
      } else {
        writeStyle(el, change.property, change.newValue)
      }
    }
    return true
  }

  const hasSelection = computed(() => selectedPath.value !== null)

  return {
    selectedPath,
    selectElement,
    deselectElement,
    getElement,
    applyStyle,
    applyToken,
    applyTextContent,
    resetProperty,
    resetAllProperties,
    getCurrentStyles,
    applyUndo,
    applyRedo,
    hasSelection,
  }
}
