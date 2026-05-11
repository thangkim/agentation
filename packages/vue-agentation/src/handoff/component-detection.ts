// =============================================================================
// Handoff — Component detection (name + props)
//
// `getVueComponentChain` already returns the component path/list, but does NOT
// expose props (red team [C6]). This module walks `el.__vueParentComponent` to
// extract a JSON-safe snapshot of the nearest component's props, then composes
// it with the existing chain detection.
// =============================================================================

import { getVueComponentChain } from '../utils/vue-detection'

const MAX_PROPS = 20
const MAX_STRING_LEN = 200
const MAX_DEPTH = 3

// -----------------------------------------------------------------------------
// Instance lookup — mirrors the private helper in vue-detection.ts. Walks up
// the DOM until it finds an element with __vueParentComponent set.
// -----------------------------------------------------------------------------

function getInstance(element: HTMLElement): any | null {
  let current: HTMLElement | null = element
  while (current && current !== document.body) {
    const inst = (current as any).__vueParentComponent
    if (inst) return inst
    current = current.parentElement
  }
  return null
}

function getInstanceTypeName(instance: any): string | null {
  const type = instance?.type
  if (!type || typeof type === 'string') return null
  const name = type.displayName || type.name || type.__name || type._componentTag
  if (name && name !== 'index') return name
  if (typeof type.__file === 'string') {
    const match = type.__file.match(/([^/\\]+)\.vue$/)
    if (match) {
      return match[1].replace(/(?:^|[-_])(\w)/g, (_m: string, c: string) => (c ? c.toUpperCase() : ''))
    }
  }
  return null
}

// -----------------------------------------------------------------------------
// Prop value serialization — deref Vue refs, strip internal keys, keep only
// JSON-safe primitives + shallow arrays/objects. Caps everything.
// -----------------------------------------------------------------------------

function isInternalKey(key: string | symbol): boolean {
  if (typeof key === 'symbol') return true
  return key.startsWith('_') || key.startsWith('__')
}

function unwrapRef(value: any): any {
  if (value && typeof value === 'object' && '__v_isRef' in value) {
    return (value as any).value
  }
  return value
}

function serializeValue(value: any, depth: number): unknown {
  const v = unwrapRef(value)
  if (v === null || v === undefined) return v
  const t = typeof v
  if (t === 'string') {
    return v.length > MAX_STRING_LEN ? v.slice(0, MAX_STRING_LEN) + '…' : v
  }
  if (t === 'number' || t === 'boolean') return v
  if (t === 'function' || t === 'symbol' || t === 'bigint') return undefined

  if (depth >= MAX_DEPTH) return undefined

  if (Array.isArray(v)) {
    const out: unknown[] = []
    for (let i = 0; i < Math.min(v.length, 10); i++) {
      const item = serializeValue(v[i], depth + 1)
      if (item !== undefined) out.push(item)
    }
    return out
  }

  if (t === 'object') {
    // DOM nodes / Vue VNodes / class instances — skip
    if (v instanceof Node) return undefined
    if ((v as any).__v_isVNode) return undefined
    const proto = Object.getPrototypeOf(v)
    if (proto && proto !== Object.prototype) return undefined

    const out: Record<string, unknown> = {}
    let count = 0
    for (const key of Object.keys(v)) {
      if (count >= 10) break
      if (isInternalKey(key)) continue
      const serialized = serializeValue((v as any)[key], depth + 1)
      if (serialized !== undefined) {
        out[key] = serialized
        count++
      }
    }
    return out
  }

  return undefined
}

/**
 * Extract a JSON-safe snapshot of the nearest Vue component's props.
 * Returns `{}` if no component or no props are found.
 *
 * Filters:
 * - Internal Vue keys (`_`, `__`, Symbol-keyed)
 * - Functions, symbols, DOM nodes, VNodes, class instances
 * - Caps at 20 props, 200 char strings, depth 3
 */
export function extractComponentProps(element: HTMLElement): Record<string, unknown> {
  const instance = getInstance(element)
  if (!instance) return {}

  const props = instance.props
  if (!props || typeof props !== 'object') return {}

  const result: Record<string, unknown> = {}
  let count = 0

  for (const key of Object.keys(props)) {
    if (count >= MAX_PROPS) break
    if (isInternalKey(key)) continue
    const value = serializeValue((props as any)[key], 0)
    if (value !== undefined) {
      result[key] = value
      count++
    }
  }

  return result
}

/**
 * Detect the nearest Vue component for an element and snapshot its props.
 * Returns undefined when no component can be detected.
 */
export function detectComponent(
  element: HTMLElement,
): { name: string; props: Record<string, unknown> } | undefined {
  const instance = getInstance(element)
  if (!instance) return undefined

  // Prefer the chain's user-meaningful name (filtered) over the raw instance
  // name. Falls back to the instance's own name when filtering rejects it.
  const chain = getVueComponentChain(element)
  const name = chain.components[0] || getInstanceTypeName(instance)
  if (!name) return undefined

  return { name, props: extractComponentProps(element) }
}
