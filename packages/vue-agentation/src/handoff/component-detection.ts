// =============================================================================
// Handoff — Component detection (name + props)
//
// `getVueComponentChain` already returns the component path/list, but does NOT
// expose props (red team [C6]). This module walks `el.__vueParentComponent` to
// extract a JSON-safe snapshot of the nearest component's props, then composes
// it with the existing chain detection.
// =============================================================================

import { getVueComponentChain, isFrameworkInternalName } from '../utils/vue-detection'
import { isElementNode } from '../utils/frame-pierce'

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

  // Only claim an instance when `element` is one of its rendered roots — i.e.
  // not interior to the component's template. Without this, every clickable
  // descendant resolves to its owner component (Vue sets __vueParentComponent
  // on every rendered element), so the breadcrumb's "fall back to DOM
  // identity" branch is dead code and child-vs-parent clicks both show the
  // parent name.
  if (!isInstanceRenderedRootOf(instance, element)) return undefined

  // Prefer the chain's user-meaningful name (filtered via getVueComponentChain's
  // skip lists). Fall back to the instance's own name ONLY if it's not a
  // framework internal — otherwise we'd surface BaseTransition / Teleport /
  // KeepAlive when a wrapped component is the leaf with no named user ancestor.
  const chain = getVueComponentChain(element)
  let name: string | null = chain.components[0] ?? null
  if (!name) {
    const raw = getInstanceTypeName(instance)
    if (raw && !isFrameworkInternalName(raw)) name = raw
  }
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
  /**
   * The actual Vue instance behind this chain entry. Exposed so the
   * figma-export walker can dedupe nested mapping applications by INSTANCE
   * IDENTITY: when the overlay and the panel both surface the same HModal
   * instance, the walker skips the descendant's mapping (otherwise the
   * plugin would render HModal-inside-HModal). Recursive components like
   * HCard-inside-HCard remain unaffected because they're distinct
   * instances.
   *
   * Marked optional and not typed as `ComponentInternalInstance` to avoid
   * leaking Vue's internal types through the public package surface.
   */
  instance?: any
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
 * leaf's. Filters out framework internals (Transition, Teleport, KeepAlive,
 * Fragment, BaseTransition, NuxtPage, …) via the shared skip lists in
 * `vue-detection.ts`.
 *
 * Emission rule (applied at the leaf AND at every climb step):
 *
 *   Emit an instance iff `element` is one of that instance's rendered roots.
 *
 * An instance's "rendered roots" are the OUTERMOST DOM elements it produces.
 * The resolver (`resolveInstanceRenderedRoots` below) walks the subTree,
 * drilling through component vnodes / Teleport children / Fragment siblings,
 * and collects the first real DOM element on each branch. So:
 *
 *   - HSelect's template `<HSelectTrigger />` → roots = {button} ← shared with
 *     HSelectTrigger because both delegate to the same DOM root.
 *
 *   - HModal's template `<Teleport>(<Overlay /><Content />)</Teleport>` →
 *     roots = {overlay, panel} ← BOTH children of the Teleport count, which
 *     is what lets HModal surface for a panel click (the panel is the visible
 *     "modal" the designer perceives) without dropping the overlay case.
 *
 *   - HModal's own template-internal wrapper divs (header band, body
 *     wrapper, footer wrapper) → NOT in HModal's root set because they sit
 *     INSIDE the panel branch — the resolver stops at the panel and doesn't
 *     recurse into its children. Keeps HModal mapping from leaking onto
 *     those wrappers. Verified by walk-dom.spec.ts:366.
 *
 *   - Nested modal in slot / nested modal in template → outer HModal's
 *     root set still terminates at outer panel; inner panel sits BELOW
 *     outer panel, so it's not in outer HModal's roots. Stops the
 *     recursion the original test was guarding against.
 *
 * This is the same general predicate as before, just multi-root-aware so
 * components that legitimately render to more than one DOM rect (Teleport
 * with siblings, TransitionGroup, multi-portal composites) stop being
 * silently dropped from the chain.
 */
export function detectComponentChain(element: HTMLElement): ComponentChainEntry[] {
  const leaf = getInstance(element)
  if (!leaf) return []
  if (!isInstanceRenderedRootOf(leaf, element)) return []

  const out: ComponentChainEntry[] = []
  let current: any = leaf
  let depth = 0
  while (current && depth < MAX_CHAIN_DEPTH) {
    if (!isInstanceRenderedRootOf(current, element)) break
    const name = getInstanceTypeName(current)
    if (name && !isFrameworkInternalName(name)) {
      out.push({
        name,
        props: extractPropsFromInstance(current),
        slotText: extractDefaultSlotText(current),
        instance: current,
      })
    }
    current = current.parent
    depth++
  }
  return out
}

// -----------------------------------------------------------------------------
// Rendered-roots resolution — the systematic answer to "is `element` one of
// the outermost DOM elements this Vue instance produces?"
//
// Vue parks `vnode.el` / `subTree.el` on whatever the renderer touched first,
// but that misses every multi-rooted component:
//
//   - Teleport with sibling children (e.g. <Teleport>(<Overlay /><Panel />)),
//     where overlay AND panel are both "primary" rendered elements.
//   - Fragment-rooted templates returning multiple top-level vnodes.
//   - Component templates whose root is another component that itself
//     resolves to multiple elements (HModal → reka-ui Dialog → both
//     overlay and content land at the Teleport target).
//
// The resolver walks the instance's subTree and collects the FIRST real DOM
// Element on each branch, drilling through component vnodes into their
// subTrees and past Teleport / Fragment children but stopping the moment a
// branch lands on a real element. So HModal's roots come back as both the
// overlay and the panel, but neither set recurses into the panel's
// descendants (header band, body wrapper, footer band stay outside the
// root set and don't get HModal mapping bled onto them).
// -----------------------------------------------------------------------------

function isInstanceRenderedRootOf(instance: any, element: Element): boolean {
  if (!instance || !element) return false
  const roots = resolveInstanceRenderedRoots(instance)
  return roots.has(element)
}

function resolveInstanceRenderedRoots(instance: any): Set<Element> {
  const out = new Set<Element>()
  if (!instance) return out
  // Primary: drill through subTree (Teleport, Transition, KeepAlive, Suspense,
  // nested components, Fragments). Collects every outer DOM element produced.
  if (instance.subTree) collectVnodeRoots(instance.subTree, out)
  // Fallback for synthetic test instances where subTree isn't populated.
  // Real Vue always sets subTree on mount, so this only matters under puppets.
  if (out.size === 0) {
    const vnodeEl = instance.vnode?.el
    if (isElementNode(vnodeEl)) out.add(vnodeEl)
  }
  return out
}

function collectVnodeRoots(vnode: any, out: Set<Element>): void {
  if (!vnode) return
  // Component vnode → drill into its mounted subTree. Covers Transition /
  // KeepAlive / Suspense (all expose `vnode.component`) and any userland
  // wrapper whose template is `<InnerComponent />`.
  if (vnode.component) {
    if (vnode.component.subTree) collectVnodeRoots(vnode.component.subTree, out)
    return
  }
  // A real DOM element terminates this branch as far as RAW DOM descent goes —
  // we add it to the root set. We do NOT add raw element CHILDREN to the set
  // (template-internal divs like HModal's header band / body wrapper / footer
  // band; recursing into them would re-attach the parent component to every
  // descendant, the failure mode the walk-dom.spec.ts:366 test guards
  // against). But we DO drill THROUGH raw element children looking for
  // nested component vnodes — without that, HDS templates that wrap their
  // main content in plain DOM before nesting a child component (TreeNode →
  // div → div → TreeNodeContent; HSelect → div → trigger; many more) stop
  // discovering the inner component's rendered root, which breaks the chain
  // walk and reverts to fallback-clone rendering in Figma.
  if (isElementNode(vnode.el)) {
    out.add(vnode.el)
    if (Array.isArray(vnode.children)) {
      for (const c of vnode.children) {
        collectNestedComponentRoots(c, out)
      }
    }
    return
  }
  // Teleport: rendered children live at the target, not at the source anchor
  // (which is a Comment, hence we fell through the Element check). Collect
  // EVERY child — overlay and panel are sibling children of the same
  // Teleport and both count as HModal's rendered roots.
  if (vnode.type && (vnode.type as any).__isTeleport === true) {
    const kids = Array.isArray(vnode.children) ? vnode.children : []
    for (const c of kids) collectVnodeRoots(c, out)
    return
  }
  // Fragment / array children: every child can produce a root. Same multi-
  // root semantics as Teleport — pick them all up, don't stop at the first.
  if (Array.isArray(vnode.children)) {
    for (const c of vnode.children) collectVnodeRoots(c, out)
  }
}

// Walks vnode descendants looking for COMPONENT-rooted DOM elements only.
// Intermediate plain-DOM children are traversed but NOT added to `out`, so
// the parent's rendered-roots set stays {own outer DOM ∪ nested-component
// roots} — template-internal wrapper divs do NOT enter the set, preserving
// the HModal-bleed guard. Stops a branch at the first component root added,
// so deeply-nested grandchildren inside a child component's own subtree are
// not re-claimed by the outer parent.
function collectNestedComponentRoots(vnode: any, out: Set<Element>): void {
  if (!vnode) return
  // Found a component — capture its rendered root(s) via the same predicate
  // and STOP this branch (do not recurse into its template-internal DOM).
  if (vnode.component) {
    if (vnode.component.subTree) {
      collectVnodeRoots(vnode.component.subTree, out)
    }
    return
  }
  // Teleport — its children render at the target; descend looking for
  // components without claiming the source anchor.
  if (vnode.type && (vnode.type as any).__isTeleport === true) {
    const kids = Array.isArray(vnode.children) ? vnode.children : []
    for (const c of kids) collectNestedComponentRoots(c, out)
    return
  }
  // Plain DOM element — DO NOT add to `out`; traverse its children only.
  if (isElementNode(vnode.el)) {
    if (Array.isArray(vnode.children)) {
      for (const c of vnode.children) collectNestedComponentRoots(c, out)
    }
    return
  }
  // Fragment / array children.
  if (Array.isArray(vnode.children)) {
    for (const c of vnode.children) collectNestedComponentRoots(c, out)
  }
}
