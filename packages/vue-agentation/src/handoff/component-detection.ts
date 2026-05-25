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
 *
 * Reads `instance.props` (the fully-resolved, defaults-merged view) — use
 * `extractUserDefinedProps` when you only want the props the parent
 * explicitly bound.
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

// -----------------------------------------------------------------------------
// User-defined props only — reads `instance.vnode.props`, which is what the
// parent template explicitly bound. Excludes anything coming from a `default`
// in the component's `props` declaration. This mirrors Figma's prop panel
// behaviour ("don't show a boolean prop whose default is false and is still
// false") and produces the picker list in the composer.
//
// Caveats:
//   - DOM attribute keys (`class`, `style`) and event keys (`onClick`,
//     `onUpdate:modelValue`) are filtered out — they're not "component props"
//     in the user-facing sense.
//   - Kebab-case keys are normalised to camelCase to match the declared prop
//     name (e.g. `:icon-left="..."` -> `iconLeft`).
//   - vnode props are reactive proxies; serializeValue unwraps refs already.
// -----------------------------------------------------------------------------

function camelize(str: string): string {
  return str.replace(/-(\w)/g, (_match: string, c: string) => c.toUpperCase())
}

const VNODE_BUILTIN_KEYS = new Set(['ref', 'key', 'class', 'style', 'is'])

function isEventKey(key: string): boolean {
  // Vue event prop convention: `onXxx` where the third char is uppercase.
  return key.length > 2 && key.startsWith('on') && key[2] >= 'A' && key[2] <= 'Z'
}

export function extractUserDefinedProps(element: HTMLElement): Record<string, unknown> {
  try {
    const instance = getInstance(element)
    if (!instance) return {}

    const vnodeProps = instance.vnode?.props
    if (!vnodeProps || typeof vnodeProps !== 'object') return {}

    const result: Record<string, unknown> = {}
    let count = 0

    for (const rawKey of Object.keys(vnodeProps)) {
      if (count >= MAX_PROPS) break
      if (isInternalKey(rawKey)) continue
      if (VNODE_BUILTIN_KEYS.has(rawKey)) continue
      if (isEventKey(rawKey)) continue

      const key = camelize(rawKey)
      const value = serializeValue((vnodeProps as any)[rawKey], 0)
      if (value !== undefined) {
        result[key] = value
        count++
      }
    }

    return result
  } catch {
    // Vue internals can throw if the vnode is being torn down mid-walk or if
    // a prop value contains a Proxy with a side-effectful getter. Failing
    // open with {} is preferable to bubbling the error up through the box
    // model snapshot — the composer should still open even without prop info.
    return {}
  }
}

// -----------------------------------------------------------------------------
// Default slot text — walks vnode children returned by slots.default() and
// collects direct text nodes only. Ignores nested component vnodes so we
// don't accidentally capture an icon label or sub-component text.
// -----------------------------------------------------------------------------

function extractDefaultSlotText(instance: any): string | undefined {
  try {
    const defaultSlot = instance.slots?.default
    if (typeof defaultSlot !== 'function') return undefined

    const vnodes: any[] = defaultSlot() ?? []
    const parts: string[] = []

    for (const vnode of vnodes) {
      // Text vnode: type is Symbol(v-txt) or the string type is null/undefined
      // with a string children value.
      if (typeof vnode.children === 'string') {
        const t = vnode.children.trim()
        if (t) parts.push(t)
      }
    }

    const result = parts.join(' ').trim()
    return result || undefined
  } catch {
    return undefined
  }
}

/**
 * Detect the nearest Vue component for an element and snapshot its props.
 * Returns undefined when no component can be detected.
 *
 * Uses `extractUserDefinedProps` so the captured prop set mirrors what the
 * parent template actually wrote — defaulted booleans, unset optionals, and
 * resolved-but-not-bound values are excluded.
 */
export function detectComponent(
  element: HTMLElement,
): { name: string; props: Record<string, unknown>; slotText?: string } | undefined {
  const instance = getInstance(element)
  if (!instance) return undefined

  // Prefer the chain's user-meaningful name (filtered) over the raw instance
  // name. Falls back to the instance's own name when filtering rejects it.
  const chain = getVueComponentChain(element)
  const name = chain.components[0] || getInstanceTypeName(instance)
  if (!name) return undefined

  return {
    name,
    props: extractUserDefinedProps(element),
    slotText: extractDefaultSlotText(instance),
  }
}

// -----------------------------------------------------------------------------
// Component chain WITH per-level props — needed by the figma-export walker so
// when the leaf component isn't registered (e.g. HSelectTrigger), the walker
// can fall back to a registered ancestor (HSelect) using THAT ancestor's own
// Vue props instead of the leaf's. The leaf's render-time props (`underline`,
// `refreshable`) typically don't line up with the public wrapper's API
// (`theme`, `refreshFn`), so reusing leaf props at the wrapper level loses
// most of the mapping.
// -----------------------------------------------------------------------------

export type ComponentChainEntry = {
  name: string
  props: Record<string, unknown>
  slotText?: string
}

const MAX_CHAIN_DEPTH = 12

function extractPropsFromInstance(instance: any): Record<string, unknown> {
  try {
    const vnodeProps = instance?.vnode?.props
    if (!vnodeProps || typeof vnodeProps !== 'object') return {}
    const result: Record<string, unknown> = {}
    let count = 0
    for (const rawKey of Object.keys(vnodeProps)) {
      if (count >= MAX_PROPS) break
      if (isInternalKey(rawKey)) continue
      if (VNODE_BUILTIN_KEYS.has(rawKey)) continue
      if (isEventKey(rawKey)) continue
      const key = camelize(rawKey)
      const raw = unwrapRef(vnodeProps[rawKey])
      // Functions can't be serialized but their presence matters for
      // boolean-presence mappings (HSelect.refreshFn -> isRefreshable?,
      // HButton.onClick handlers, etc.). Preserve them as a `true` sentinel
      // so isPresent() flips the corresponding Figma BOOLEAN slot.
      const value = typeof raw === 'function'
        ? true
        : serializeValue(raw, 0)
      if (value !== undefined) {
        result[key] = value
        count++
      }
    }
    return result
  } catch {
    return {}
  }
}

/**
 * Return the Vue component chain from leaf to root for `element`, each entry
 * carrying its own props (extracted from that instance's vnode), not the
 * leaf's. Filters out unnamed/minified internal components.
 */
export function detectComponentChain(element: HTMLElement): ComponentChainEntry[] {
  const leaf = getInstance(element)
  if (!leaf) return []
  // Vue sets `__vueParentComponent` on EVERY element a component renders, not
  // just the component's root. Without this guard, every descendant <div>
  // inside HModal's template (header wrapper, body wrapper, footer wrapper,
  // etc.) resolves as HModal because the DOM-up walk in `getInstance` hits
  // the same instance pointer. The figma-export walker would then attach an
  // HModal mapping to those descendants and slot-fill recursively — verified
  // failure mode: nested-modal-in-slot rendering in Figma (Phase 4 smoke).
  //
  // Solution: only treat `element` as a component root when it actually is
  // the rendered root for the leaf instance. Descendants of a component's
  // template that aren't themselves Vue components return an empty chain.
  if (!isInstanceRootElement(leaf, element)) return []
  const out: ComponentChainEntry[] = []
  let current: any = leaf
  let depth = 0
  while (current && depth < MAX_CHAIN_DEPTH) {
    const name = getInstanceTypeName(current)
    if (name && !name.startsWith('_') && name !== 'index') {
      out.push({
        name,
        props: extractPropsFromInstance(current),
        slotText: extractDefaultSlotText(current),
      })
    }
    current = current.parent
    depth++
  }
  return out
}

/**
 * Returns true when `element` is the rendered root DOM node of `instance`.
 * Vue 3 exposes the root via `instance.vnode.el` (single-root templates) or
 * `instance.subTree.el` (fragment-rooted). Both are checked — falls back to
 * walking the subTree for the rare delegator-component case.
 */
function isInstanceRootElement(instance: any, element: HTMLElement): boolean {
  if (!instance) return false
  if (instance.vnode?.el === element) return true
  if (instance.subTree?.el === element) return true
  return false
}
