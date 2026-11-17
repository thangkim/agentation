// =============================================================================
// Figma export — Vue/HDS component enrichment (injectable)
//
// Everything in this module is the HDS/Vue "enrichment layer" the in-app
// pipeline injects into the DOM walker via the `enrichComponent` hook:
//   - Vue component-chain detection (`detectComponentChain`)
//   - HDS component-map resolution (`findRegisteredMapping`)
//   - synthetic-prop derivation (button payloads, tree nodes, tag themes, …)
//   - default-slot vnode capture + slot-content surgery
//
// The walker (`walk-dom.ts`) imports NONE of this — it calls the injected
// `ComponentEnricher` when present (in-app) and runs a pure DOM clone when it
// is absent (the browser extension). This file owns all coupling to
// `hds-component-map`, `hds-icon-*`, and `handoff/component-detection`.
// =============================================================================

import type { FigmaExportNode, MappingHint, TextSegment } from './types'
import type { ResolvedComponent, ComponentEnricher } from './walk-dom'
// Single source of truth — walk-dom owns this key (also in its POPPER set);
// imported here for the slot-content row-collection fallback so the two can't
// drift. (One-way dependency: walk-dom never imports this module.)
import { MENU_CONTAINER_FIGMA_KEY } from './walk-dom'
import {
  findRegisteredMapping,
  findSlotContentMappings,
  HDS_COMPONENT_MAP,
  BUTTON_TYPE_VALUES,
  TAG_THEME_VALUES,
} from './hds-component-map'
import { HDS_ICON_LIBRARY } from './hds-icon-library'
import { HDS_ICON_NAME_ALIASES } from './hds-icon-name-aliases'
import { detectComponentChain, type ComponentChainEntry } from '../handoff/component-detection'

type Walkable = HTMLElement | SVGElement

// Return the set of OUTERMOST DOM elements that the user's default slot
// content renders to, for a given HDS component instance (HModal, HDrawer,
// HCollapsibleSection, HPopover, …).
//
// Why we DON'T call `instance.slots.default()`:
//   Compiled slot functions create FRESH vnodes on every call. Those vnodes
//   have never been patched, so `vnode.el` is `undefined` — which is why an
//   earlier attempt at this fix produced an empty Figma slot in real
//   prototypes (the unit tests pre-set `.el` on mock vnodes and so passed
//   despite the live behaviour being broken).
//
// Why we walk `instance.subTree`:
//   `subTree` is the PATCHED render output. Every vnode in it has `.el` set
//   to the actual DOM node Vue mounted. Among those vnodes, the ones the
//   USER authored (slot content) are distinguished by `vnode.ctx` — Vue 3
//   sets `vnode.ctx` to the rendering instance that called `h()`. For HDS-
//   internal vnodes that's HModal/HModalImpl/etc. For slot content vnodes
//   that's the CONSUMER (the user's page component or whatever wrote
//   `<HModal>…</HModal>`).
//
// Algorithm:
//   1. Walk `instance.subTree` and gather every component instance reachable
//      via `vnode.component`. That's the HDS-internal chain.
//   2. Walk `instance.subTree` again. For each vnode whose `.el` is an
//      Element AND whose `ctx` is OUTSIDE the internal set, treat it as a
//      slot root — capture and stop descending (its subtree is part of the
//      slot payload, not a separate slot root).
//   3. For component vnodes whose `.el` is a Comment anchor (fragment-rooted
//      slot content like `<HCard>…</HCard>`), drill into `vnode.component
//      .subTree` to find the real root element.
function getDefaultSlotEls(instance: unknown): Set<Element> {
  const out = new Set<Element>()
  const inst = instance as { subTree?: unknown } | null
  if (!inst?.subTree) return out

  const internal = new Set<unknown>()
  internal.add(instance)
  collectInternalInstances(inst.subTree, internal)

  walkSubTreeForSlotEls(inst.subTree, instance, internal, out)
  return out
}

/** Collect every HDS-internal component instance (HModal → HModalImpl →
 *  HDismissibleLayer → …) reachable from this component's subTree. Vnodes
 *  authored by these instances are NOT slot content. */
function collectInternalInstances(vn: unknown, set: Set<unknown>): void {
  if (!vn || typeof vn !== 'object') return
  const node = vn as {
    component?: { subTree?: unknown } | null
    children?: unknown
    ssContent?: unknown
    ssFallback?: unknown
  }
  if (node.component) {
    set.add(node.component)
    if (node.component.subTree) collectInternalInstances(node.component.subTree, set)
  }
  // Suspense — both branches are part of the internal render output.
  if (node.ssContent) collectInternalInstances(node.ssContent, set)
  if (node.ssFallback) collectInternalInstances(node.ssFallback, set)
  if (Array.isArray(node.children)) {
    for (const c of node.children) collectInternalInstances(c, set)
  }
}

function walkSubTreeForSlotEls(
  vn: unknown,
  ownerInstance: unknown,
  internal: Set<unknown>,
  out: Set<Element>,
): void {
  if (!vn || typeof vn !== 'object') return
  const node = vn as {
    el?: unknown
    ctx?: unknown
    component?: { subTree?: unknown } | null
    children?: unknown
    ssContent?: unknown
    ssFallback?: unknown
  }

  // Slot content vnode? — `.ctx` is set to the rendering instance that called
  // `h()`. When that ctx is OUTSIDE the HDS-internal chain we just collected,
  // this vnode was authored by the consumer (user code), so it's slot content.
  // The ownerInstance check guards against the rootInstance.subTree's own
  // root vnode, which has ctx === ownerInstance.parent on Teleport-rooted
  // components and would otherwise match — but its DOM child IS the rendered
  // body wrapper, not slot content.
  if (
    node.ctx != null &&
    node.ctx !== ownerInstance &&
    !internal.has(node.ctx)
  ) {
    // Element vnode → capture directly.
    if (node.el instanceof Element) {
      out.add(node.el)
      return
    }
    // Component vnode whose `.el` is a Comment anchor (fragment-rooted) —
    // drill into its subTree to find the rendered root element.
    if (node.component?.subTree) {
      const drilled = findFirstEl(node.component.subTree)
      if (drilled) out.add(drilled)
      return
    }
    // Fragment vnode containing slot children — recurse into children but
    // keep treating them as potential slot roots (each child is its own root).
    if (Array.isArray(node.children)) {
      for (const c of node.children) {
        walkSubTreeForSlotEls(c, ownerInstance, internal, out)
      }
    }
    return
  }

  // Suspense / Teleport / component vnode — drill into its render output to
  // find slot content deeper inside.
  if (node.ssContent) {
    walkSubTreeForSlotEls(node.ssContent, ownerInstance, internal, out)
    return
  }
  if (node.component?.subTree) {
    walkSubTreeForSlotEls(node.component.subTree, ownerInstance, internal, out)
    return
  }
  // Element / Fragment with children — recurse.
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      walkSubTreeForSlotEls(c, ownerInstance, internal, out)
    }
  }
}

/** Drill an arbitrary vnode tree for the first `.el` that's a real Element
 *  (skips Comment anchors and Text nodes). Used when a slot vnode's own `.el`
 *  is a Comment because the slot rendered a fragment-rooted component. */
function findFirstEl(vn: unknown): Element | null {
  if (!vn || typeof vn !== 'object') return null
  const node = vn as {
    el?: unknown
    component?: { subTree?: unknown } | null
    children?: unknown
  }
  if (node.el instanceof Element) return node.el
  if (node.component?.subTree) return findFirstEl(node.component.subTree)
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      const found = findFirstEl(c)
      if (found) return found
    }
  }
  return null
}

/**
 * Plain text authored into a named slot, read straight off the slot vnodes'
 * string children. Mirrors `extractDefaultSlotText` (handoff/component-
 * detection) — it deliberately avoids `.el`, which is null on a freshly-
 * invoked slot function (see `getDefaultSlotEls`'s note), so this survives the
 * re-invocation we need at export time. Inline element children (e.g. a link
 * `<button>`) contribute no text here; the returned string is therefore a
 * stable *substring* of the rendered element's full textContent — enough to
 * locate that element in the already-walked subtree.
 */
function extractNamedSlotPlainText(instance: unknown, slotName: string): string {
  const slots = (instance as { slots?: Record<string, unknown> } | null)?.slots
  const fn = slots?.[slotName]
  if (typeof fn !== 'function') return ''
  let vnodes: unknown
  try {
    vnodes = (fn as () => unknown)()
  } catch {
    return ''
  }
  const parts: string[] = []
  collectVNodeText(vnodes, parts)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

function collectVNodeText(vn: unknown, parts: string[]): void {
  if (Array.isArray(vn)) {
    for (const c of vn) collectVNodeText(c, parts)
    return
  }
  if (!vn || typeof vn !== 'object') return
  const node = vn as { children?: unknown }
  if (typeof node.children === 'string') {
    const t = node.children.trim()
    if (t) parts.push(t)
    return
  }
  if (Array.isArray(node.children)) collectVNodeText(node.children, parts)
}

/**
 * Find the captured node in `root`'s subtree whose OWN text content (direct
 * text or richText, not a descendant's) contains `needle`. Container nodes
 * (which carry element children, not own text) never match, so this resolves
 * to the leaf paragraph that rendered the slot — not an ancestor wrapper.
 */
function findOwnTextNode(root: FigmaExportNode, needle: string): FigmaExportNode | undefined {
  const segs = collectNodeTextSegments(root)
  if (segs) {
    const joined = segs.map(s => s.text).join('').replace(/\s+/g, ' ').trim()
    if (joined.includes(needle)) return root
  }
  for (const child of root.children) {
    const found = findOwnTextNode(child, needle)
    if (found) return found
  }
  return undefined
}

/**
 * Pull a flat TextSegment[] from a captured node so it can be threaded into a
 * TEXT cpd's bound TextNode with per-range styling. Prefers the node's
 * richText (path A `segments` directly; path B `lines` flattened to their
 * text runs, dropping inline non-text items which a TEXT node can't host).
 * Falls back to a single segment synthesised from the node's own text +
 * computed style when no richText is present.
 */
function collectNodeTextSegments(node: FigmaExportNode | undefined): TextSegment[] | undefined {
  if (!node) return undefined
  const rt = node.richText
  if (rt) {
    if (rt.kind === 'segments') return rt.segments
    if (rt.kind === 'lines') {
      const segs: TextSegment[] = []
      for (const line of rt.lines) {
        for (const item of line.items) {
          if (item.kind === 'text') segs.push(...item.segments)
        }
      }
      return segs.length > 0 ? segs : undefined
    }
  }
  if (typeof node.text === 'string' && node.text.length > 0) {
    return [{ text: node.text, computed: node.computed, tokens: node.tokens }]
  }
  return undefined
}

/**
 * Attach a rich-text slot override to the mapped node's nested Header instance.
 * Reuses an existing Header NestedOverride (e.g. the one carrying the title's
 * `↳ Label`) so a single setProperties batch + restyle covers the header.
 */
function attachHeaderRichTextOverride(
  node: FigmaExportNode,
  figmaSlot: string,
  segments: TextSegment[],
): void {
  const mapping = node.mapping
  if (!mapping) return
  const nested = (mapping.nestedOverrides = mapping.nestedOverrides ?? [])
  let header = nested.find(n => n.layerName === 'Header' && n.index === undefined)
  if (!header) {
    header = { layerName: 'Header' }
    nested.push(header)
  }
  header.slotOverrides = header.slotOverrides ?? {}
  header.slotOverrides[figmaSlot] = { type: 'rich-text', segments: structuredClone(segments) }
}
const MENU_ROW_VUE_NAMES = new Set([
  'HSelectOption',
  'HDropdownOptionDefault',
  'HDropdownOptionGroup',
  'HDropdownOptionDivider',
])

function collectMenuRowDescendants(
  parent: FigmaExportNode,
  out: FigmaExportNode[],
): void {
  for (const child of parent.children) {
    if (child.vueComponent && MENU_ROW_VUE_NAMES.has(child.vueComponent.name)) {
      out.push(child)
      continue
    }
    collectMenuRowDescendants(child, out)
  }
}

function enrichPropsWithSlotText(
  entry: ComponentChainEntry,
  el?: Walkable,
): Record<string, unknown> {
  const props: Record<string, unknown> = { ...entry.props }

  // Default-slot text fallback for components whose label is passed via slot
  // instead of a prop (e.g. `<HButton>Save</HButton>`).
  if (entry.slotText) {
    // Component-specific default-slot synthetics — capture before the generic
    // "first text mapping" fallback so the right registry row gets the value.
    // HShortcut emits _shortcutText for the outer Shortcut TEXT cpd.
    // HHeroBanner has NO `description` Vue prop; default-slot text drives
    // both hasDescription? gate and ↳ Description TEXT via _descriptionText.
    if (entry.name === 'HShortcut') {
      if (props._shortcutText === undefined) props._shortcutText = entry.slotText
    } else if (entry.name === 'HHeroBanner') {
      if (props._descriptionText === undefined) props._descriptionText = entry.slotText
    } else {
      const registryEntry = HDS_COMPONENT_MAP.find(
        e => e.vueName === entry.name && e.mappingMode === 'full',
      )
      if (registryEntry) {
        const textMapping = registryEntry.propMap.find(m => m.kind === 'text')
        if (textMapping && props[textMapping.vueProp] === undefined) {
          props[textMapping.vueProp] = entry.slotText
        }
      }
    }
  }

  // HSelect: derive the selected option's label so the Figma `Value` slot
  // shows the user-facing text (and `State` flips to `Selected`) instead of
  // sitting at the default placeholder. The registry consumes this via a
  // synthetic `_resolvedValue` prop.
  if (entry.name === 'HSelect') {
    const modelValue = props.modelValue
    const options = props.options
    if (modelValue !== undefined && Array.isArray(options)) {
      const match = options.find(
        (o): o is { value: unknown; label?: unknown } =>
          !!o && typeof o === 'object' && 'value' in (o as object) &&
          (o as { value: unknown }).value === modelValue,
      )
      if (match && typeof match.label === 'string') {
        props._resolvedValue = match.label
      }
    }
  }

  // TreeNode: unpack the `node` prop object into top-level synthetic props the
  // registry's variant/text/boolean-presence entries consume. Also reads the
  // row's DOM `data-state` attribute for the State variant. Without this hook
  // the registry resolves but emits empty overrides.
  if (entry.name === 'TreeNode') {
    enrichTreeNodeProps(props, el, entry.instance)
  }

  // HField: `necessityIndicator` is a tri-state enum (`'asterisk' | 'never' |
  // undefined`) but the Figma Form Field's nested Title Text instance only
  // exposes a BOOLEAN `Required?` toggle. `isPresent` would treat both
  // `'asterisk'` and `'never'` as truthy, flipping the asterisk on in both
  // cases. Synthesise `_hasAsterisk` so the registry's nested-boolean-presence
  // entry only flips when the user explicitly opted in.
  if (entry.name === 'HField') {
    props._hasAsterisk = props.necessityIndicator === 'asterisk'
  }

  // Phase 5 Task 5.2 — registry-declared synthetic compute. Each component's
  // `syntheticProps` map in hds-component-map.ts declares the `_<prop>` keys
  // it expects; the walker derives them here from `entry.props`, the captured
  // DOM, or the resolved slot vnodes. Pure prop-derivation lives in this
  // function; DOM/slot/parent-propagation synthetics live alongside.
  applyPropDerivedSynthetics(entry.name, props, entry.instance)
  applyDomDerivedSynthetics(entry.name, props, el)
  applySlotDerivedSynthetics(entry.name, props, entry.instance)
  applyParentPropagationSynthetics(entry.name, props, entry.instance, el)

  return props
}

/**
 * Walk Vue's `instance.parent` chain until we find an ancestor whose
 * component name matches one of `names`. Returns the matched ancestor's
 * instance, or undefined when none is reachable.
 */
function findParentInstance(
  instance: unknown,
  names: ReadonlySet<string>,
): { props?: Record<string, unknown>; vnode?: { props?: Record<string, unknown> } } | undefined {
  let current = (instance as { parent?: unknown } | null)?.parent
  let depth = 0
  while (current && depth < 24) {
    const type = (current as { type?: { __name?: string; name?: string } }).type
    const n = type?.__name ?? type?.name
    if (n && names.has(n)) {
      return current as { props?: Record<string, unknown>; vnode?: { props?: Record<string, unknown> } }
    }
    current = (current as { parent?: unknown }).parent
    depth++
  }
  return undefined
}

const HSELECT_PARENT_NAMES: ReadonlySet<string> = new Set(['HSelect'])
const HDROPDOWN_PARENT_NAMES: ReadonlySet<string> = new Set(['HDropdown', 'HDropdownOptions'])
const HTREE_PARENT_NAMES: ReadonlySet<string> = new Set(['HTree', 'Tree'])

/**
 * Phase 5 Task 5.2 — synthetic props that depend on a parent component's
 * Vue runtime state. Per-row options (HSelectOption / HDropdownOptionDefault /
 * TreeNode) live inside a wrapper that owns selection / checkable /
 * showLine state; the walker walks up the Vue parent chain to pull those
 * values onto each row's prop set.
 */
function applyParentPropagationSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance: unknown,
  el?: Walkable,
): void {
  if (name === 'HSelectOption') {
    // _state from DOM data-state (runtime hover/active/selected/focused).
    if (props._state === undefined && el && typeof (el as Element).getAttribute === 'function') {
      const ds = (el as Element).getAttribute('data-state')
      if (typeof ds === 'string' && ds.length > 0) props._state = ds
    }
    // Fallback: HSelectOption emits its visual state as class names
    // (`selected`, `focused`) and as Vue props (`selected`, `focused`), not
    // via data-state. `disabled` is owned by a separate registry row, so we
    // leave it alone here. SELECT_OPTION_STATE_VALUES maps:
    //   selected → 'Selected', focused (keyboard nav highlight) → 'Hovered'.
    if (props._state === undefined) {
      if (props.selected === true) props._state = 'selected'
      else if (props.focused === true) props._state = 'hovered'
    }
    const parent = findParentInstance(instance, HSELECT_PARENT_NAMES)
    if (!parent) return
    const parentProps = (parent.props ?? {}) as Record<string, unknown>
    const checkable = parentProps.checkable === true
    if (props._checkable === undefined) props._checkable = checkable
    if (props._isChecked === undefined) {
      const showCheckmark = parentProps.showCheckmark === true
      const multiple = parentProps.multiple === true
      const modelValue = parentProps.modelValue
      // Option value lives on the SelectTmNode wrapper. Read from the
      // pre-serialization vnode if available; fall back to props.value if
      // the consumer flattened the option.
      const vnodeProps = (instance as { vnode?: { props?: Record<string, unknown> } } | null)?.vnode?.props
      const node = vnodeProps?.node as { rawNode?: { value?: unknown } } | undefined
      const rawValue = node?.rawNode?.value ?? props.value
      const selected = multiple
        ? Array.isArray(modelValue) && (modelValue as unknown[]).some(m => m === rawValue)
        : modelValue !== undefined && modelValue === rawValue
      // hasCheck? only fires in checkmark-mode AND when option is selected.
      // checkable=true delegates the visual to the nested Checkbox instance.
      props._isChecked = Boolean(selected && showCheckmark && !checkable)
    }
    return
  }

  if (name === 'HDropdownOptionDefault') {
    // _state from DOM data-state (HDropdownOptionDefault rows expose a
    // `data-state` attribute on the row root for hover/active/disabled).
    if (props._state === undefined && el && typeof (el as Element).getAttribute === 'function') {
      const ds = (el as Element).getAttribute('data-state')
      if (typeof ds === 'string' && ds.length > 0) props._state = ds
    }
    return
  }

  if (name === 'TreeNode') {
    const parent = findParentInstance(instance, HTREE_PARENT_NAMES)
    // _isExpanded — derived from parent HTree.expandedKeys + this row's node
    // key. Figma cpd defaults `is Expanded` to True; without an explicit
    // override, ALL rows would render as expanded — the cause of the user-
    // reported "all expanded by default" regression.
    if (props._isExpanded === undefined) {
      const rowKey = readTreeNodeKey(instance, el)
      const expandedKeys = parent ? (parent.props ?? {}).expandedKeys : undefined
      const isExpanded = Array.isArray(expandedKeys) && rowKey !== undefined
        ? expandedKeys.some(k => k === rowKey)
        : false
      props._isExpanded = isExpanded
    }
    if (parent) {
      const parentProps = (parent.props ?? {}) as Record<string, unknown>
      if (props._showCheckbox === undefined) {
        props._showCheckbox = parentProps.checkable === true
      }
      if (props._showVerticalLine === undefined) {
        const nestLevelStr = props._nestLevel
        const nestLevel = typeof nestLevelStr === 'string' ? Number(nestLevelStr) : 0
        props._showVerticalLine = parentProps.showLine === true && nestLevel > 0
      }
    }
    // _hasEmptyGap: alignment row needs an empty 16px chevron slot when this
    // node has no children but at least one tree-manager sibling at the same
    // parent does. Read the live tmNode from vnode.props (the serialized
    // snapshot loses parent.children at MAX_DEPTH).
    if (props._hasEmptyGap === undefined) {
      props._hasEmptyGap = computeHasEmptyGap(props, instance, el)
    }
    return
  }

  // Silence unused-warning for HDROPDOWN_PARENT_NAMES until a future
  // synthetic consumes it (e.g. HDropdownOptionDefault _state propagation
  // from parent state machine — currently DOM-derived is enough).
  void HDROPDOWN_PARENT_NAMES
}

/**
 * Read the per-row TreeNode `node.key` for parent-expanded-keys matching.
 * Tries the row instance's own vnode.props first, then drills the
 * `.hui-tree-node-content` descendant where the real HDS shape parks the
 * node prop (TreeNode receives only `index` from <Tree>'s v-for).
 */
function readTreeNodeKey(instance: unknown, el?: Walkable): unknown {
  const ownProps = (instance as { vnode?: { props?: { node?: { key?: unknown } } } } | null)?.vnode?.props
  const ownNode = ownProps?.node
  if (ownNode && typeof ownNode === 'object' && 'key' in ownNode) {
    return (ownNode as { key?: unknown }).key
  }
  if (el && typeof (el as Element).querySelector === 'function') {
    const contentEl = (el as Element).querySelector('.hui-tree-node-content') as Element | null
    if (contentEl) {
      const inst = (contentEl as unknown as {
        __vueParentComponent?: { vnode?: { props?: { node?: { key?: unknown } } } }
      }).__vueParentComponent
      const node = inst?.vnode?.props?.node
      if (node && typeof node === 'object' && 'key' in node) {
        return (node as { key?: unknown }).key
      }
    }
  }
  return undefined
}

/**
 * TreeNode `_hasEmptyGap`: emit `true` for any LEAF row (no children).
 * The chevron column is 16px wide; reserving it on leaves keeps label
 * alignment consistent across trees on the same page — including
 * standalone single-row trees and trees where every visible row is a leaf.
 *
 * Parent rows return `false` because their chevron already occupies the
 * column. Original logic gated on "at least one sibling has children",
 * but the user-reported semantic is: every leaf reserves the slot.
 */
function computeHasEmptyGap(
  props: Record<string, unknown>,
  _instance: unknown,
  _el?: Walkable,
): boolean {
  return props._hasChild !== true
}

/**
 * Phase 5 Task 5.2 — synthetic props read from named-slot presence on the
 * resolved Vue instance. Slot content packets (kind: 'slot-content' propMap
 * rows) are filled by the slot-content flow in walkNode; this helper only
 * emits presence booleans that downstream BOOLEAN cpd rows consume.
 */
function applySlotDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance: unknown,
): void {
  const slots = (instance as { slots?: Record<string, unknown> } | null)?.slots
  if (!slots || typeof slots !== 'object') return

  function namedSlotIsPresent(slotName: string): boolean {
    const slot = (slots as Record<string, unknown>)[slotName]
    if (typeof slot !== 'function') return false
    try {
      const vnodes = (slot as () => unknown)()
      return Array.isArray(vnodes) && vnodes.length > 0
    } catch {
      return false
    }
  }

  if (name === 'HDrawer') {
    // _hasActions gates the outer `hasActions?` BOOLEAN (registry row pending
    // Task 5.5.B). Named slot is `actions` per HDrawer's Vue API.
    if (props._hasActions === undefined) {
      props._hasActions = namedSlotIsPresent('actions')
    }
    return
  }

  if (name === 'HCopyBox') {
    // _hasAdditionalButtons gates the outer `2nd button?` BOOLEAN. Named slot
    // is `additionalButtons` per HCopyBox's Vue API.
    if (props._hasAdditionalButtons === undefined) {
      props._hasAdditionalButtons = namedSlotIsPresent('additionalButtons')
    }
    return
  }

  if (name === 'HModal') {
    // The Header `↳ Description` TEXT cpd is normally fed by the `description`
    // prop (a plain string). HModal also exposes a `#description` slot for
    // rich content (inline links/bold) — when used, there's no prop, so the
    // prop-derived `_hasDescription` is false and the header description would
    // be hidden. Flip it on from slot presence; the rich content itself is
    // threaded post-walk (rich-text override on the Header), since the slot's
    // rendered element isn't available until its subtree is walked.
    if (props._hasDescription !== true && namedSlotIsPresent('description')) {
      props._hasDescription = true
    }
    return
  }
}

/**
 * Phase 5 Task 5.2 — synthetic props read from the rendered DOM. Used for
 * runtime state that isn't on the Vue prop surface (input.indeterminate,
 * aria-checked, image.src). The element is the component's resolved root.
 */
function applyDomDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  el?: Walkable,
): void {
  if (!el || typeof (el as Element).querySelector !== 'function') return

  if (name === 'HCheckbox') {
    // Indeterminate state lives on the DOM input, not on Vue props. Walker
    // reads input.indeterminate (or [aria-checked=mixed] for non-native a11y).
    if (props._isIndeterminate === undefined) {
      const input = (el as Element).querySelector('input[type="checkbox"]')
      if (input && (input as HTMLInputElement).indeterminate === true) {
        props._isIndeterminate = true
      } else {
        const aria = (el as Element).getAttribute?.('aria-checked')
        const innerAria = (el as Element).querySelector('[aria-checked="mixed"]')
        if (aria === 'mixed' || innerAria) props._isIndeterminate = true
        else props._isIndeterminate = false
      }
    }
    return
  }

  if (name === 'HRadio') {
    // Radio "checked" lives on the parent HRadioGroup (modelValue ===
    // this.value), not on HRadio. Read the runtime DOM signal — Reka-UI
    // exposes data-state="checked" on the visible button; bare native inputs
    // expose aria-checked="true".
    if (props._isChecked === undefined) {
      const root = el as Element
      const ds = root.getAttribute?.('data-state')
      const inner = root.querySelector('[data-state="checked"], [aria-checked="true"]')
      const input = root.querySelector('input[type="radio"]') as HTMLInputElement | null
      const checked =
        ds === 'checked' ||
        root.getAttribute?.('aria-checked') === 'true' ||
        Boolean(inner) ||
        Boolean(input?.checked)
      props._isChecked = checked
    }
    return
  }

  if (name === 'HAvatar') {
    // HAvatar's Image variant ships a placeholder fill in Figma; the prototype's
    // actual photo URL is on the <img> element rendered when the consumer
    // passed an `image` prop. Capture currentSrc/src so the applier can write
    // it as an ImagePaint after setProperties resolves Type=Image (applier
    // hook lands in 5.2.G).
    if (props._imageFill === undefined) {
      const img = (el as Element).querySelector('img') as HTMLImageElement | null
      const src = img?.currentSrc || img?.getAttribute('src') || undefined
      if (src) props._imageFill = src
    }
    return
  }
}

/**
 * Resolve a ButtonProps-shaped Vue object into a Figma-cpd payload for the
 * `nested-array-payload` mapping kind. Shared by HCollapsibleSection's
 * `_headerButtonSlots` (Task 5.8.D) and HFloatingToolbar's
 * `_toolbarActionSlots` (Task 5.8.C) — both render baked HButton INSTANCEs
 * whose cpd surface is the same Button componentSet.
 *
 * Returns a payload with pre-resolved Figma variant strings (Type via
 * BUTTON_TYPE_VALUES, Theme via Light/Dark casing, State via
 * active/disabled, Icon Only when label absent + icon present) and slot
 * overrides with icon keys pre-resolved through HDS_ICON_LIBRARY (with
 * HDS_ICON_NAME_ALIASES bridging).
 */
function resolveButtonPropsToFigmaPayload(
  b: Record<string, unknown>,
): { variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> } {
  const variantOverrides: Record<string, string> = {}
  const slotOverrides: Record<string, unknown> = {}

  const labelStr = typeof b.label === 'string' ? (b.label as string) : ''
  if (labelStr.length > 0) {
    slotOverrides['Label'] = { type: 'text', value: labelStr }
  }

  const iconName = typeof b.icon === 'string' ? (b.icon as string) : ''
  if (iconName.length > 0) {
    slotOverrides['Icon Left'] = { type: 'boolean', value: true }
    const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
    const iconKey = HDS_ICON_LIBRARY[resolved]
    if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
  }

  const iconRightName = typeof b.iconRight === 'string' ? (b.iconRight as string) : ''
  if (iconRightName.length > 0) {
    slotOverrides['Icon Right'] = { type: 'boolean', value: true }
    const resolved = HDS_ICON_NAME_ALIASES[iconRightName] ?? iconRightName
    const iconKey = HDS_ICON_LIBRARY[resolved]
    if (iconKey) slotOverrides['↳ Icon Right'] = { type: 'instance-swap', figmaKey: iconKey }
  }

  if (typeof b.shortcut === 'string' && (b.shortcut as string).length > 0) {
    slotOverrides['hasShortcut?'] = { type: 'boolean', value: true }
  }

  const typeStr = typeof b.type === 'string' ? (b.type as string) : null
  if (typeStr) {
    variantOverrides['Type'] = BUTTON_TYPE_VALUES[typeStr] ?? typeStr
  }
  if (typeof b.size === 'string') variantOverrides['Size'] = b.size as string
  if (typeof b.theme === 'string') {
    variantOverrides['Theme'] = b.theme === 'dark' ? 'Dark' : 'Light'
  }
  if (b.disabled === true) variantOverrides['State'] = 'Disabled'
  else if (b.active === true) variantOverrides['State'] = 'Active'
  if (labelStr.length === 0 && iconName.length > 0) {
    variantOverrides['Icon Only'] = 'True'
  }

  return { variantOverrides, slotOverrides }
}

/**
 * Phase 5 Task 5.2 — synthetic props computed purely from `entry.props`.
 * Mutates `props` in place; emits `_<prop>` keys consumed by the registry.
 * Side-effect free re. DOM/parent/slot context (those live in their own
 * helpers).
 */
function applyPropDerivedSynthetics(
  name: string,
  props: Record<string, unknown>,
  instance?: unknown,
): void {
  if (name === 'HTag') {
    // borderStyle='dashed' → _isDashed=true. Other styles (solid/dotted/double/
    // hidden/none) → false. Drives the future `Dashed border?` VARIANT row.
    if (props.borderStyle !== undefined) {
      props._isDashed = props.borderStyle === 'dashed'
    }
    return
  }

  if (name === 'HTextInput' || name === 'HTextArea') {
    // _isInputted: true iff modelValue is a non-empty scalar. Empty string —
    // the natural "no input yet" state — must NOT trigger Inputted. We can't
    // use the registry's `presence` mapping alone because its `isPresent`
    // treats empty string as present (Vue bare-boolean idiom). Numbers /
    // booleans coerce through String() so a numeric input with `modelValue: 0`
    // also reads as inputted.
    const v = props.modelValue
    if (v !== undefined && v !== null && String(v).length > 0) {
      props._isInputted = true
    }
    return
  }

  if (name === 'HModal') {
    // Figma's outer Modal cpd exposes Footer as a BOOLEAN slot
    // (Footer#23449:23, defaultValue=true). Vue inverts the sense via
    // `noFooter`. `noFooter` is a boolean attribute, so Vue serializes a bare
    // `<HModal noFooter>` as the empty string '' (meaning true) — treat both
    // `true` and `''` as "no footer". A strict `!== true` check would read the
    // bare-attribute '' as "footer shown" and render Figma's footer chrome on
    // top of a footerless modal. Undefined → footer shown (Vue default).
    const noFooter = props.noFooter === true || props.noFooter === ''
    props._hasFooter = !noFooter
    // Nested Header has Description#23449:18 BOOLEAN with defaultValue=true.
    // When Vue omits the description prop, we must explicitly override the
    // slot to false — otherwise the Figma placeholder leaks through.
    const desc = props.description
    props._hasDescription = typeof desc === 'string' ? desc.length > 0 : desc != null
    // dismissButton / resolveButton accept either a bare label string or a
    // ButtonProps object ({ label, type, disabled, ... }). The footer's
    // Secondary Action / Primary Action button instances expose a `Label`
    // TEXT cpd — unwrap the label so nested-text rows can thread it. Without
    // this the Figma footer keeps its baked default labels (Cancel / Save).
    props._dismissLabel = unwrapButtonLabel(props.dismissButton)
    props._resolveLabel = unwrapButtonLabel(props.resolveButton)
    return
  }

  if (name === 'HSelect') {
    // _hasTag: multi-select trigger flips to tag-chip layout once ≥2 options
    // resolve from modelValue. Single-select or fewer matches → false.
    const multiple = props.multiple === true
    if (multiple) {
      const modelValue = props.modelValue
      const options = props.options
      if (Array.isArray(modelValue) && Array.isArray(options)) {
        let matched = 0
        for (const opt of options) {
          if (opt && typeof opt === 'object' && 'value' in (opt as object)) {
            const v = (opt as { value: unknown }).value
            if (modelValue.some(m => m === v)) matched++
          }
        }
        props._hasTag = matched >= 2
      } else {
        props._hasTag = false
      }
    } else {
      props._hasTag = false
    }
    return
  }

  if (name === 'HFloatingToolbar') {
    // First button group has 6 baked Button INSTANCEs named 'Button 1' …
    // 'Button 6'. Button 1 is always visible; Buttons 2–6 are gated by
    // BOOLEAN cpd on the inner '_Floating toolbar / Button group'
    // instance (Button 2#28339:58 … Button 6#28339:25). Verified 2026-05-26
    // via use_figma on COMPONENT_SET 27358:75831 + group set
    // cc1754f8dd5cd695601140d4d7e786648c50624a.
    //
    // The 2nd group (2nd: Button 1, 2nd: Button 2 + Separator) is not
    // threaded here — out of scope for 5.8.C; future overflow handler.
    const actions = props.actions
    props._hasText = Array.isArray(actions) && actions.some(
      a => a && typeof a === 'object' && Boolean((a as { label?: unknown }).label),
    )
    if (Array.isArray(actions)) {
      const occupied = actions.filter(
        (a) => a != null && typeof a === 'object',
      ) as Array<Record<string, unknown>>
      const MAX_TOOLBAR_ACTIONS = 6
      // Visibility gates for Buttons 2–6 (Button 1 always shows).
      props._hasButton2 = occupied.length >= 2
      props._hasButton3 = occupied.length >= 3
      props._hasButton4 = occupied.length >= 4
      props._hasButton5 = occupied.length >= 5
      props._hasButton6 = occupied.length >= 6

      const slots: Array<ReturnType<typeof resolveButtonPropsToFigmaPayload>> = []
      const limit = Math.min(occupied.length, MAX_TOOLBAR_ACTIONS)
      for (let i = 0; i < limit; i++) {
        slots.push(resolveButtonPropsToFigmaPayload(occupied[i]))
      }
      props._toolbarActionSlots = slots
    }
    return
  }

  if (name === 'HSegmentedControl') {
    // Segmented Control master (COMPONENT_SET 26725:183604) bakes N nested
    // segment INSTANCEs named `#1 Item` … `#6 Item` (position-from-start,
    // verified consistent via use_figma 2026-05-27). Each item exposes
    // `Label` (TEXT), `hasLeftIcon?` (BOOLEAN), `↳ Icon` (INSTANCE_SWAP),
    // `State` (VARIANT: Default / Selected). The outer cpd is only the
    // `No. Segments` count — per-segment content threads through these
    // nested instances.
    const items = props.items
    if (Array.isArray(items)) {
      const MAX_SEGMENTS = 6
      props._segmentCount = Math.max(2, Math.min(MAX_SEGMENTS, items.length)).toString()

      const modelValue = props.modelValue
      // Vue `size` is parent-level ("sm" | "md") but Figma exposes Size on each
      // nested segment instance — apply it uniformly across every segment.
      const size = props.size === 'sm' || props.size === 'md' ? (props.size as string) : undefined
      const slots: Array<Record<string, unknown>> = []
      for (let i = 0; i < Math.min(items.length, MAX_SEGMENTS); i++) {
        const item = items[i] as Record<string, unknown> | undefined
        if (!item || typeof item !== 'object') {
          slots.push({})
          continue
        }
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}

        const label = typeof item.label === 'string' ? (item.label as string) : ''
        if (label.length > 0) slotOverrides['Label'] = { type: 'text', value: label }

        const iconName = typeof item.icon === 'string' ? (item.icon as string) : ''
        if (iconName.length > 0) {
          slotOverrides['hasLeftIcon?'] = { type: 'boolean', value: true }
          const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
          const iconKey = HDS_ICON_LIBRARY[resolved]
          if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
        }

        // Active segment: items[i].value === modelValue → Selected, else Default.
        variantOverrides['State'] =
          modelValue !== undefined && item.value === modelValue ? 'Selected' : 'Default'

        // Parent size propagates to every segment's own Size variant.
        if (size) variantOverrides['Size'] = size

        slots.push({ variantOverrides, slotOverrides })
      }
      props._segmentItems = slots
    }
    return
  }

  if (name === 'HTabs') {
    // Tab COMPONENT_SET cpd (MCP-verified 2026-05-28 against 20589:262772):
    //   Label#... TEXT, hasIcon?#... BOOLEAN, ↳ Icon#... INSTANCE_SWAP,
    //   State VARIANT (Default/Hover/Selected/Selected Hover),
    //   isDisabled? VARIANT (False/True). Orientation/Size variants are
    //   already correct in the baked nested instances per parent variant,
    //   so we don't override them.
    const tabs = props.tabs
    if (Array.isArray(tabs)) {
      const isVertical = props.orientation === 'vertical'
      const min = isVertical ? 1 : 2
      const max = isVertical ? 15 : 10
      const n = Math.max(min, Math.min(max, tabs.length))
      props._tabCount = n.toString()

      const selected = props.selected
      const items: Array<Record<string, unknown>> = []
      for (let i = 0; i < n; i++) {
        const tab = tabs[i] as Record<string, unknown> | undefined
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}
        if (tab && typeof tab === 'object') {
          const label = typeof tab.label === 'string' ? (tab.label as string) : ''
          if (label.length > 0) slotOverrides['Label'] = { type: 'text', value: label }

          const iconName = typeof tab.icon === 'string' ? (tab.icon as string) : ''
          if (iconName.length > 0) {
            slotOverrides['hasIcon?'] = { type: 'boolean', value: true }
            const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
            const iconKey = HDS_ICON_LIBRARY[resolved]
            if (iconKey) slotOverrides['↳ Icon'] = { type: 'instance-swap', figmaKey: iconKey }
          }

          // Active tab: tabs[i].id === selected → State=Selected.
          if (selected !== undefined && tab.id === selected) {
            variantOverrides['State'] = 'Selected'
          }
          if (tab.disabled === true) variantOverrides['isDisabled?'] = 'True'
        }
        items.push({ variantOverrides, slotOverrides })
      }
      props._tabItems = items
    }

    // fillWidth: only meaningful for Horizontal (Vertical Tabs already lay
    // tabs out at uniform counter-axis width). Signal to the registry +
    // plugin via `_tabsFillHorizontal` — the registry maps it to
    // `nestedChildFill` so the plugin distributes the N tabs across the
    // Tabs width after creation.
    //
    // Bare boolean coercion: Vue serializes `<HTabs fillWidth>` as the empty
    // string (vnode.props.fillWidth === ''), NOT `true`. Same idiom the
    // registry's `resolveVariantValue` already handles for VARIANT-typed
    // boolean props. Accept both forms here so `<HTabs fillWidth>` and
    // `<HTabs :fillWidth="true">` produce the same result.
    const fillWidth = props.fillWidth
    if (props.orientation !== 'vertical' && (fillWidth === true || fillWidth === '')) {
      props._tabsFillHorizontal = true
    }
    return
  }

  if (name === 'HAvatarGroup') {
    // _avatarSlots: per-position payload for the 5 baked nested Avatar
    // INSTANCEs (Task 5.8.F). Each occupied position resolves Type from
    // AvatarInfo.image / .initials presence and Badge from AvatarInfo.badge
    // ('sm' → Small, 'lg' → Large). Empty positions emit an empty payload
    // so the registry resolver can keep array indices aligned with the
    // nested-array-payload mapping. Surplus avatars beyond 5 are dropped to
    // match the master variant layout (Avatar Group COMPONENT_SET has
    // exactly 5 baked Avatar instances per variant, verified via use_figma
    // on 19991:263008 — 2026-05-26).
    if (props._avatarSlots === undefined) {
      const avatars = props.avatars
      if (Array.isArray(avatars)) {
        const MAX_AVATAR_SLOTS = 5
        const slots: Array<{ variantOverrides: Record<string, string> }> = []
        const limit = Math.min(avatars.length, MAX_AVATAR_SLOTS)
        for (let i = 0; i < limit; i++) {
          const a = avatars[i] as { image?: unknown; initials?: unknown; badge?: unknown } | null | undefined
          const variantOverrides: Record<string, string> = {}
          if (a && typeof a === 'object') {
            const hasImage = typeof a.image === 'string' && (a.image as string).length > 0
            const hasInitials = typeof a.initials === 'string' && (a.initials as string).length > 0
            if (hasImage) variantOverrides.Type = 'Image'
            else if (hasInitials) variantOverrides.Type = 'Text'
            if (a.badge === 'sm') variantOverrides.Badge = 'Small'
            else if (a.badge === 'lg') variantOverrides.Badge = 'Large'
          }
          slots.push({ variantOverrides })
        }
        props._avatarSlots = slots
      }
    }
    return
  }

  if (name === 'HBreadcrumb') {
    // Breadcrumb master (COMPONENT_SET 17878:304048) has cpd:
    //   - `No. items` VARIANT: 1..4 (visible crumb count)
    // Each variant bakes N Breadcrumb/Item INSTANCEs + (N-1) Separator
    // INSTANCEs. Item layer naming depends on position-from-end:
    //   No. items=4 → `Up 3 Level Item`, `Up 2 Level Item`, `Up 1 Level Item`, `Current Level Item`
    //   No. items=3 → `Up 2 Level Item`, `Up 1 Level Item`, `Current Level Item`
    //   No. items=2 → `Up 1 Level Item`, `Current Level Item`
    //   No. items=1 → `Current Level Item`
    // Each Item INSTANCE exposes `Label` (TEXT), `State` (VARIANT:
    // Default/Hovered/Selected/Disabled), `Icon Only?` (VARIANT), `Icon Left?`
    // (BOOLEAN), `↳ Icon Left` (INSTANCE_SWAP). Verified via use_figma on
    // 17878:304048 (2026-05-27).
    //
    // Strategy: emit a length-4 `_breadcrumbSlots` array with leading empty
    // entries so item[i] lands in the right "position-from-end" slot. The
    // engine's nested-array-payload skips empty payloads, so left-padding
    // works against the fixed `['Up 3', 'Up 2', 'Up 1', 'Current']` name list.
    const items = props.items
    if (Array.isArray(items)) {
      const MAX_CRUMBS = 4
      const showRoot = props.showRoot !== false
      const effective = showRoot ? items : items.slice(1)
      const visibleCount = Math.max(1, Math.min(MAX_CRUMBS, effective.length))
      props._itemCount = visibleCount.toString()

      // Build slot array left-padded so items occupy the last `visibleCount`
      // positions (matching the master's position-from-end convention).
      const slots: Array<Record<string, unknown>> = []
      const offset = MAX_CRUMBS - visibleCount
      for (let i = 0; i < offset; i++) slots.push({})
      for (let i = 0; i < visibleCount; i++) {
        const item = effective[i] as Record<string, unknown> | undefined
        if (!item || typeof item !== 'object') {
          slots.push({})
          continue
        }
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}

        const label = typeof item.label === 'string' ? (item.label as string) : ''
        if (label.length > 0) {
          slotOverrides['Label'] = { type: 'text', value: label }
        }

        const iconName = typeof item.icon === 'string' ? (item.icon as string) : ''
        if (iconName.length > 0) {
          slotOverrides['Icon Left?'] = { type: 'boolean', value: true }
          const resolved = HDS_ICON_NAME_ALIASES[iconName] ?? iconName
          const iconKey = HDS_ICON_LIBRARY[resolved]
          if (iconKey) slotOverrides['↳ Icon Left'] = { type: 'instance-swap', figmaKey: iconKey }
        }

        // State: Disabled wins, else last crumb is Selected, else Default.
        const isLast = i === visibleCount - 1
        if (item.disabled === true) variantOverrides['State'] = 'Disabled'
        else if (isLast) variantOverrides['State'] = 'Selected'
        else variantOverrides['State'] = 'Default'

        slots.push({ variantOverrides, slotOverrides })
      }
      props._breadcrumbSlots = slots
    }
    return
  }

  if (name === 'HTagList') {
    // Tag List master (COMPONENT_SET 26575:227633) has cpd:
    //   - `No. Tags` VARIANT: 1..5 (visible chip slot count)
    //   - `showRemainingCount?` BOOLEAN: gates the trailing "+N" counter chip
    // Each variant bakes N nested Tag INSTANCEs with unique layer names
    // `#1 Tag`..`#N Tag` (verified via use_figma 2026-05-27). Each baked Tag
    // exposes `Text`, `Closable?`, `Theme` cpd so per-position label/theme/
    // closeable propagate via nested-array-payload (5.8.A index primitive).
    // Counter chip text ("+N") is baked per-variant — no TEXT cpd; deferred
    // HDS follow-up.
    const modelValue = props.modelValue
    if (Array.isArray(modelValue)) {
      const MAX_TAG_SLOTS = 5
      const total = modelValue.length
      const visible = Math.min(total, MAX_TAG_SLOTS)
      // Clamp visible to [1,5] for the variant. Empty arrays fall through to
      // master default '1' rather than emitting an invalid '0'.
      if (visible >= 1) props._noTags = visible.toString()
      props._showRemainingCount = total > visible

      const closeable = props.closeable === true
      const themeKey = typeof props.theme === 'string' ? (props.theme as string) : undefined
      const themeResolved = themeKey ? TAG_THEME_VALUES[themeKey] : undefined

      const slots: Array<{ variantOverrides: Record<string, string>; slotOverrides: Record<string, unknown> }> = []
      for (let i = 0; i < visible; i++) {
        const item = modelValue[i]
        const variantOverrides: Record<string, string> = {}
        const slotOverrides: Record<string, unknown> = {}
        // Per-chip label: only string items are threadable. Object items
        // (custom T with `getLabel`) leak the master default until a future
        // synthesizer can safely invoke user functions.
        if (typeof item === 'string' && item.length > 0) {
          slotOverrides['Text'] = { type: 'text', value: item }
        }
        // Closable? master default across variants is true; always emit so
        // the slot reflects the Vue prop (default Vue HTagList → false).
        slotOverrides['Closable?'] = { type: 'boolean', value: closeable }
        if (themeResolved) variantOverrides['Theme'] = themeResolved
        slots.push({ variantOverrides, slotOverrides })
      }
      props._tagSlots = slots
    }
    return
  }

  if (name === 'HCollapsibleSection') {
    // Header has 2 baked Button INSTANCEs gated by BOOLEAN cpd
    // (Left button?#31439:5 + Right button?#31439:8) on the nested
    // `_Collapsible section: header` instance. Vue ships a tuple of up to 3
    // ButtonPropsWithOnClick but only the first 2 occupied positions render;
    // the third is silently dropped to match the master variant layout
    // (verified 2026-05-26 via use_figma against COMPONENT_SET 33131:11480).
    const buttons = props.buttons
    if (Array.isArray(buttons)) {
      const occupied = buttons.filter(
        (b) => b != null && typeof b === 'object',
      ) as Array<Record<string, unknown>>
      props._hasLeftButton = occupied.length >= 1
      props._hasRightButton = occupied.length >= 2

      const MAX_HEADER_BUTTONS = 2
      const slots: Array<ReturnType<typeof resolveButtonPropsToFigmaPayload>> = []
      const limit = Math.min(occupied.length, MAX_HEADER_BUTTONS)
      for (let i = 0; i < limit; i++) {
        slots.push(resolveButtonPropsToFigmaPayload(occupied[i]))
      }
      props._headerButtonSlots = slots
    }
    return
  }

  if (name === 'HDropdownOptionGroup') {
    // HDropdownOptionGroup receives the group definition as a single `option`
    // prop. Surface `option.label` as `_groupLabel` for the nested-text row.
    const option = props.option
    if (option && typeof option === 'object') {
      const label = (option as { label?: unknown }).label
      if (typeof label === 'string') props._groupLabel = label
    }
    return
  }

  if (name === 'HDropdownOptionDefault') {
    // HDropdownOptionDefault receives the option as a single `option` prop.
    // Promote option fields to top-level so the registry's `vueProp: 'label'`
    // / `'description'` / `'icons'` / `'shortcut'` / `'disabled'` rows fire.
    // Then derive _hasChildren / _icon2 / _icon3 from the same source.
    const option = props.option
    if (option && typeof option === 'object') {
      const opt = option as Record<string, unknown>
      if (props.label === undefined && typeof opt.label === 'string') props.label = opt.label
      if (props.description === undefined && typeof opt.description === 'string') props.description = opt.description
      if (props.shortcut === undefined && typeof opt.shortcut === 'string') props.shortcut = opt.shortcut
      if (props.disabled === undefined && typeof opt.disabled === 'boolean') props.disabled = opt.disabled
      if (props.icons === undefined && opt.icons !== undefined) props.icons = opt.icons
      // Array.isArray as the parent signal — see HSelectOption comment;
      // props serializer caps at MAX_DEPTH and may truncate child items.
      props._hasChildren = Array.isArray(opt.children)
      const icons = opt.icons
      if (Array.isArray(icons)) {
        if (typeof icons[1] === 'string') props._icon2 = icons[1]
        if (typeof icons[2] === 'string') props._icon3 = icons[2]
      }
    }
    return
  }

  if (name === 'HSelectOption') {
    // HSelectOption receives a SelectTmNode wrapper (`node`); the consumer-
    // passed option lives in `node.rawNode`. Promote rawNode fields to top-
    // level for the registry's label/description/icon/shortcut/disabled rows,
    // and derive parent/submenu indicators.
    //
    // The prop serializer in component-detection.ts strips class instances
    // (proto !== Object.prototype), so `props.node` is undefined here for the
    // common case where HSelect renders rows from its options[] (each option
    // arrives wrapped in a SelectTmNode class instance). Read live from
    // `instance.vnode.props.node` as a fallback — that's the same channel
    // applyParentPropagationSynthetics already uses for `_isChecked`.
    const vnodeNode = (instance as { vnode?: { props?: Record<string, unknown> } } | null)
      ?.vnode?.props?.node
    const node = props.node ?? vnodeNode
    const rawOption = (() => {
      if (!node || typeof node !== 'object') return undefined
      const raw = (node as { rawNode?: unknown }).rawNode
      return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined
    })()
    if (rawOption) {
      if (props.label === undefined && typeof rawOption.label === 'string') props.label = rawOption.label
      if (props.description === undefined && typeof rawOption.description === 'string') props.description = rawOption.description
      if (props.icon === undefined && typeof rawOption.icon === 'string') props.icon = rawOption.icon
      if (props.shortcut === undefined && typeof rawOption.shortcut === 'string') props.shortcut = rawOption.shortcut
      // disabled may live on HSelectOption's own props (selected/disabled are
      // SelectSlotOptionProps) OR on the rawNode itself. Prefer the prop.
      if (props.disabled === undefined && typeof rawOption.disabled === 'boolean') props.disabled = rawOption.disabled
      // Treat `Array.isArray(children)` as the parent signal — the props
      // serializer caps at MAX_DEPTH=3 and may truncate children items to []
      // for deeply-nested SelectTmNode shapes. Leaf options omit the field
      // entirely (undefined → Array.isArray=false).
      const hasChildren = Array.isArray(rawOption.children)
      const asSubmenu = rawOption.childrenAsSubmenu === true
      props._isAccordionParent = hasChildren && !asSubmenu
      props._hasSubmenu = hasChildren && asSubmenu
    } else {
      props._isAccordionParent = false
      props._hasSubmenu = false
    }
    return
  }

  if (name === 'HHeroBanner') {
    // button / secondaryButton: Vue accepts string | ButtonPropsPreTyped.
    // Unwrap to a label string for the nested-text rows targeting the inner
    // Primary Button / Secondary Button HButton instances.
    props._buttonLabel = unwrapButtonLabel(props.button)
    props._secondaryButtonLabel = unwrapButtonLabel(props.secondaryButton)
    return
  }

  if (name === 'HAccordion') {
    // `button` is string | ButtonPropsPreTyped — unwrap to the label for the
    // nested right-Button instance (layerName 'Button').
    props._buttonLabel = unwrapButtonLabel(props.button)
    return
  }

  if (name === 'HPopoverOnboarding') {
    props._leftButtonLabel = unwrapButtonLabel(props.leftButton)
    props._rightButtonLabel = unwrapButtonLabel(props.rightButton)
    return
  }
}

/**
 * Vue's `button` / `leftButton` / `rightButton` / `secondaryButton` props
 * accept either a string label or a `ButtonPropsPreTyped` object. Walker
 * synthetics targeting nested HButton instances need just the label, so
 * unwrap object form and return the `.label` string. Returns `undefined`
 * when the value is missing or has no usable label — the consumer can then
 * fall through to defaults / boolean-presence gating elsewhere.
 */
function unwrapButtonLabel(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const label = (value as { label?: unknown }).label
    if (typeof label === 'string') return label
  }
  return undefined
}

function enrichTreeNodeProps(
  props: Record<string, unknown>,
  el?: Walkable,
  instance?: unknown,
): void {
  // HDS shape (per node_modules/.../Tree/TreeNode.vue.d.ts):
  //   - TreeNode receives `node: TmNode<N>` — the treemate wrapper with
  //     `.level`, `.key`, `.rawNode`, parent/siblings, etc.
  //   - TreeNodeContent receives `node: N` (the RAW node) — NO `.level`.
  //
  // The prop serializer can lose TmNode internals (depth limit + function
  // values). Read the LIVE TmNode directly off the entry's own instance —
  // NOT `el.__vueParentComponent`, which for descendant elements may
  // resolve to a child component (e.g., TreeNodeContent) and lose the
  // wrapper. Falls back to drilling .hui-tree-node-content for test
  // fixtures where the instance is shape-only.
  const ownTmNode = (instance as { vnode?: { props?: { node?: unknown } } } | undefined)?.vnode?.props?.node
  let nodeProp: unknown = (ownTmNode && typeof ownTmNode === 'object') ? ownTmNode : props.node
  if ((!nodeProp || typeof nodeProp !== 'object') && el && typeof (el as Element).querySelector === 'function') {
    const contentEl = (el as Element).querySelector('.hui-tree-node-content') as Element | null
    if (contentEl) {
      const inst = (contentEl as unknown as { __vueParentComponent?: { vnode?: { props?: Record<string, unknown> } } }).__vueParentComponent
      const contentNode = inst?.vnode?.props?.node
      if (contentNode && typeof contentNode === 'object') nodeProp = contentNode
    }
  }
  if (nodeProp && typeof nodeProp === 'object') {
    const n = nodeProp as Record<string, unknown>
    // HDS shape variance: `node` may be the TmNode wrapper (label/icon/etc.
    // live on `.rawNode`) OR the rawNode directly. Read both.
    const raw = (n.rawNode && typeof n.rawNode === 'object'
      ? (n.rawNode as Record<string, unknown>)
      : n) as Record<string, unknown>
    if (props._label === undefined && typeof raw.label === 'string') {
      props._label = raw.label
    }
    if (props._icon === undefined && typeof raw.icon === 'string') {
      props._icon = raw.icon
    }
    if (props._description === undefined && typeof raw.description === 'string') {
      props._description = raw.description
    }
    if (props._hasChild === undefined) {
      const isLeaf = raw.isLeaf === true
      const childCount = Array.isArray(raw.children) ? (raw.children as unknown[]).length : 0
      props._hasChild = !isLeaf && childCount > 0
    }
    if (props._nestLevel === undefined) {
      // HDS shape variance: `.hui-tree-node-content` may receive the TmNode
      // wrapper directly (`n.level`) OR a rawNode-shaped object whose
      // `.tmNode.level` carries the depth. Read both — without the dual
      // path, child rows beyond root all collapse to level 0 and the
      // vertical line cpd (gated on nestLevel > 0) never fires.
      const directLevel = typeof n.level === 'number' ? n.level : undefined
      const tmNode = n.tmNode as { level?: number } | undefined
      const wrappedLevel = typeof tmNode?.level === 'number' ? tmNode.level : undefined
      const rawLevel = directLevel ?? wrappedLevel ?? 0
      const clamped = Math.max(0, Math.min(3, rawLevel))
      props._nestLevel = clamped.toString()
    }
  }
  if (props._state === undefined && el && typeof el.getAttribute === 'function') {
    const ds = el.getAttribute('data-state')
    if (typeof ds === 'string' && ds.length > 0) props._state = ds
  }
}

function resolveComponent(
  el: Walkable,
  ancestorMappedInstances?: ReadonlySet<unknown>,
): ResolvedComponent | undefined {
  // Vue stores its component metadata on the rendered host node via
  // `__vueParentComponent`, which lives on both HTML and SVG elements.
  // detectComponentChain only walks parentElement + that field, so casting
  // here is safe — and SVG nodes (e.g. inline icons) typically aren't Vue
  // components themselves, in which case the chain comes back empty.
  const chain = detectComponentChain(el as HTMLElement)
  if (chain.length === 0) return undefined

  // Try each level from leaf to root. Each level uses its OWN extracted Vue
  // props — HSelectTrigger's `underline: false` is different from HSelect's
  // `theme: 'underline'`, so reusing leaf props at the wrapper level would
  // produce mostly-empty mappings.
  //
  // Dedup against ancestors: when a chain entry's Vue instance was already
  // mapped on an ANCESTOR node of this element, skip it here. This is the
  // overlay→panel case for HModal — overlay and panel both surface the
  // SAME HModal instance (the overlay div wraps the panel in HDS HModal's
  // template), so without dedup the walker would apply HModal mapping at
  // both levels and the plugin would render HModal-inside-HModal. Dedup is
  // by instance identity, so recursive components like HCard-inside-HCard
  // (distinct instances) still get mapped at every level.
  for (const entry of chain) {
    if (ancestorMappedInstances && entry.instance && ancestorMappedInstances.has(entry.instance)) {
      continue
    }
    const enriched = enrichPropsWithSlotText(entry, el)
    const mapping = findRegisteredMapping(entry.name, enriched)
    if (mapping) {
      return { name: entry.name, props: enriched, mapping, instance: entry.instance }
    }
  }

  // Nothing in the chain matched a registered component — keep the leaf's
  // identity so the packet still carries the Vue name (helpful for debugging).
  const leaf = chain[0]
  return {
    name: leaf.name,
    props: enrichPropsWithSlotText(leaf, el),
    mapping: undefined,
    instance: leaf.instance,
  }
}

// ---------------------------------------------------------------------------
// Slot-content capture (post-children)
//
// Called after a mapped node's children are walked. Threads the HModal
// `#description` slot into the Header rich-text override, then fills the node's
// slot-override placeholders with the user-authored default-slot subtree.
// Mirrors the logic that previously lived inline in walk-dom's walkNode.
// ---------------------------------------------------------------------------
function captureSlotContentForNode(
  node: FigmaExportNode,
  resolved: ResolvedComponent,
  mapping: MappingHint,
  elNodeMap?: WeakMap<Element, FigmaExportNode>,
): void {
  // HModal `#description` slot → Header `↳ Description` rich-text override.
  // The Header description TEXT cpd is normally fed by the `description` prop;
  // when rich content is passed via the slot instead, thread its captured
  // richText (segments) onto the Header. Computed before the default-slot
  // capture so the same node is excluded from the body.
  let descriptionNode: FigmaExportNode | undefined
  if (resolved.name === 'HModal') {
    const descText = extractNamedSlotPlainText(resolved.instance, 'description')
    if (descText) {
      descriptionNode = findOwnTextNode(node, descText)
      if (descriptionNode) {
        const segments = collectNodeTextSegments(descriptionNode)
        if (segments && segments.length > 0) {
          attachHeaderRichTextOverride(node, '↳ Description', segments)
        }
      }
    }
  }

  if (!mapping.slotOverrides) return
  const slotContentMappings = findSlotContentMappings(resolved.name)
  if (slotContentMappings.length === 0) return

  const slotEls = getDefaultSlotEls(resolved.instance)
  const slotChildren: FigmaExportNode[] = []
  // Iterate `slotEls` to preserve vnode order (Set keeps insertion order, and
  // `default()` returns vnodes in template order).
  for (const slotEl of slotEls) {
    const slotNode = elNodeMap?.get(slotEl)
    if (!slotNode) continue
    // The `#description` slot is routed to the Header above — keep it out of
    // the body Slot to avoid rendering it twice.
    if (slotNode === descriptionNode) continue
    slotChildren.push(slotNode)
  }
  // Menu Container renders its rows internally from `options[]` (a prop, not a
  // user-authored slot), so the ctx-filtered slot walk returns empty. The
  // per-option components are still present in the walked subtree — collect
  // them as the slot content.
  if (slotChildren.length === 0 && mapping.figmaKey === MENU_CONTAINER_FIGMA_KEY) {
    collectMenuRowDescendants(node, slotChildren)
  }
  // structuredClone so the slot-fill path and the clone fallback don't share
  // child node identities.
  for (const sc of slotContentMappings) {
    const existing = mapping.slotOverrides[sc.slotIdentifier]
    if (existing && existing.type === 'slot-content') {
      existing.nodes = structuredClone(slotChildren)
    }
  }
}

// The HDS/Vue enricher the in-app pipeline injects into the walker.
export const hdsComponentEnricher: ComponentEnricher = {
  resolve: resolveComponent,
  captureSlotContent: captureSlotContentForNode,
}
