import { isHtmlElement } from './frame-pierce'
// =============================================================================
// Vue Component Detection — mirrors Vue DevTools approach
// =============================================================================
//
// Uses the exact same mechanism as Vue DevTools (vuejs/devtools):
//   1. Read `el.__vueParentComponent` from DOM element (set by Vue 3 renderer
//      in both mount and hydration paths when __DEV__ is true)
//   2. Get component name via getInstanceName() — same fallback chain as DevTools
//   3. Walk up via instance.parent
//
// References:
//   - vuejs/core renderer.ts: def(el, '__vueParentComponent', parentComponent, true)
//   - vuejs/core hydration.ts: same def() call during SSR hydration
//   - vuejs/devtools component-highlighter: e.target.__vueParentComponent
//   - vuejs/devtools component/utils: getInstanceName(), getComponentTypeName()
// =============================================================================

/**
 * Default exact names to always skip (Vue/Nuxt internals)
 * Mirrors React's DEFAULT_SKIP_EXACT but for Vue ecosystem
 */
const DEFAULT_SKIP_EXACT = new Set([
  // Vue core internals
  'Fragment',
  'Suspense',
  'Transition',
  'TransitionGroup',
  'KeepAlive',
  'Teleport',
  'BaseTransition',
  'App',
  'Root',
  // Vue Router
  'Router',
  'RouterView',
  'RouterLink',
  // Nuxt core - exact component names
  'NuxtPage',
  'NuxtLayout',
  'NuxtLoadingIndicator',
  'NuxtRouteAnnouncer',
  'NuxtRoot',
  'NuxtWelcome',
  'NuxtErrorBoundary',
  'NuxtIsland',
  'NuxtLink',
  'ClientOnly',
  'ServerPlaceholder',
  'DevOnly',
  // Nuxt layout internals
  'LayoutLoader',
  'LayoutProvider',
  'Default',        // Nuxt default layout wrapper
  'default',        // lowercase variant
  // Framework internals
  'Component',
  'PureComponent',
  'Profiler',
  'StrictMode',
  'ErrorBoundaryHandler',
  'HotReload',
  'Hot',
  'Anonymous',
])

/**
 * Default patterns for Vue/Nuxt framework internals
 * These filter out components that are infrastructure, not user-defined
 */
const DEFAULT_SKIP_PATTERNS: RegExp[] = [
  // Vue internals
  /^(Inner|Outer)/,           // InnerLayoutRouter, OuterWrapper
  /^Base[A-Z]/,               // BaseTransition, BaseComponent
  /Provider$/,                // ThemeProvider, ConfigProvider
  /Context$/,                 // LayoutContext, AppContext
  /^Hot(Reload)?$/,           // HotReload
  /Wrapper$/,                 // Generic wrappers
  /^Root$/,                   // Root component

  // Nuxt internals
  /^Nuxt/i,                   // NuxtPage, NuxtLayout, nuxt-root, etc. (case-insensitive)
  /^Lazy[A-Z]/,               // LazyComponent, LazyImage (Nuxt lazy loading)
  /^__nuxt/i,                 // __nuxt_component_*
  /^Island/,                  // IslandRenderer, IslandFallback
  /^ServerOnly/,              // ServerOnly wrapper
  /^ClientOnly/,              // ClientOnly wrapper (also in exact)
  /^DevOnly/,                 // DevOnly wrapper
  /^Error(Boundary|Handler)/, // ErrorBoundary, ErrorHandler
  /Boundary$/,                // NuxtErrorBoundary, etc.
  /BoundaryHandler$/,         // ErrorBoundaryHandler
  /Loader$/,                  // LayoutLoader, AsyncLoader, etc.
  /^Layout[A-Z]/,             // LayoutLoader, LayoutProvider, LayoutWrapper

  // Vue Router internals
  /Router$/,                  // AppRouter, VueRouter
  /^Router[A-Z]/,             // RouterView, RouterLink (also in exact)

  // Vue DevTools
  /^(Dev|Vue)(Overlay|Tools|Root)/, // DevTools, VueDevOverlay
  /Overlay$/,                 // ErrorOverlay, DevOverlay

  // Common patterns
  /Handler$/,                 // ScrollHandler, FocusHandler
  /^With[A-Z]/,               // withAuth, WithLayout (HOCs)
  /^Async[A-Z]/,              // AsyncComponent, AsyncWrapper
  /^Suspense/,                // SuspenseWrapper, SuspenseBoundary
  /^Teleport/,                // TeleportWrapper
  /^Keep[A-Z]/,               // KeepAlive wrapper variations
  /^Transition[A-Z]/,         // TransitionGroup, TransitionRoot
  /^Anonymous/,               // Anonymous components
  /^_/,                       // Internal components starting with _
]

/**
 * Single source of truth for "is this name a framework/internal component
 * that should never surface to a user-facing chain". Mirrors the filter the
 * chain walker applies in `filtered` mode (skip lists + minified-name guard
 * + `index`-from-index.vue + `_`-prefixed internals). Exported so peers like
 * `handoff/component-detection.ts` keep their own walks in sync without
 * duplicating these lists.
 */
export function isFrameworkInternalName(name: string | null | undefined): boolean {
  if (!name) return true
  if (name === 'index') return true
  if (name.startsWith('_')) return true
  if (isMinifiedName(name)) return true
  if (DEFAULT_SKIP_EXACT.has(name)) return true
  if (DEFAULT_SKIP_PATTERNS.some((re) => re.test(name))) return true
  return false
}

const DEFAULT_USER_PATTERNS: RegExp[] = [
  /Page$/,
  /View$/,
  /Screen$/,
  /Section$/,
  /Card$/,
  /List$/,
  /Item$/,
  /Form$/,
  /Modal$/,
  /Dialog$/,
  /Button$/,
  /Nav$/,
  /Header$/,
  /Footer$/,
  /Layout$/,
  /Panel$/,
  /Tab$/,
  /Menu$/,
]

export interface VueComponentInfo {
  path: string | null
  components: string[]
}

export interface VueDetectionConfig {
  maxComponents?: number
  maxDepth?: number
  mode?: VueDetectionMode | 'off'
  skipExact?: Set<string> | string[]
  skipPatterns?: RegExp[]
  userPatterns?: RegExp[]
  filter?: (name: string, depth: number) => boolean
}

export type VueDetectionMode = 'all' | 'filtered' | 'smart'

interface ResolvedConfig {
  maxComponents: number
  maxDepth: number
  mode: VueDetectionMode
  skipExact: Set<string>
  skipPatterns: RegExp[]
  userPatterns: RegExp[]
  filter?: (name: string, depth: number) => boolean
}

type DetectionMethod = 'vueParentComponent' | 'devtoolsHook' | 'none'

let _detectionMethod: DetectionMethod | null = null

// -----------------------------------------------------------------------------
// Detection method probe — matches Vue DevTools' approach
// -----------------------------------------------------------------------------

export function detectAvailableMethod(): DetectionMethod {
  if (_detectionMethod !== null) return _detectionMethod

  if (typeof window === 'undefined') {
    _detectionMethod = 'none'
    return _detectionMethod
  }

  // Probe: check if __vueParentComponent exists on any DOM element.
  // Vue 3 sets this via Object.defineProperty (non-enumerable) on every
  // DOM element it renders, both in mount and hydration paths.
  // Direct property access works — no need for getOwnPropertyNames.
  const testEl = document.querySelector('#__nuxt') || document.querySelector('#app') || document.body.firstElementChild
  if (testEl && (testEl as any).__vueParentComponent) {
    _detectionMethod = 'vueParentComponent'
    console.debug('[agentation] Vue detection: __vueParentComponent available')
    return _detectionMethod
  }

  // Broader scan — some elements may not be component roots
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
  let scanned = 0
  let current = walker.currentNode as HTMLElement | null
  while (current && scanned < 400) {
    if ((current as any).__vueParentComponent) {
      _detectionMethod = 'vueParentComponent'
      console.debug('[agentation] Vue detection: __vueParentComponent available (found by DOM scan)')
      return _detectionMethod
    }
    current = walker.nextNode() as HTMLElement | null
    scanned++
  }

  // Fallback: check for DevTools global hook with registered apps
  const hook = (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__
  if (hook?.appRecords?.length > 0) {
    _detectionMethod = 'devtoolsHook'
    console.debug('[agentation] Vue detection: using DevTools hook')
    return _detectionMethod
  }

  _detectionMethod = 'none'
  console.debug('[agentation] Vue detection: no method available')
  return _detectionMethod
}

/** Reset cached detection method (useful after app mounts) */
export function resetDetectionCache(): void {
  _detectionMethod = null
}

function resolveConfig(config?: VueDetectionConfig): ResolvedConfig {
  const mode = config?.mode === 'all' || config?.mode === 'smart' ? config.mode : 'filtered'

  let skipExact = DEFAULT_SKIP_EXACT
  if (config?.skipExact) {
    const additional =
      config.skipExact instanceof Set
        ? config.skipExact
        : new Set(config.skipExact)
    skipExact = new Set([...DEFAULT_SKIP_EXACT, ...additional])
  }

  return {
    maxComponents: config?.maxComponents ?? 6,
    maxDepth: config?.maxDepth ?? 30,
    mode,
    skipExact,
    skipPatterns: config?.skipPatterns
      ? [...DEFAULT_SKIP_PATTERNS, ...config.skipPatterns]
      : DEFAULT_SKIP_PATTERNS,
    userPatterns: config?.userPatterns ?? DEFAULT_USER_PATTERNS,
    filter: config?.filter,
  }
}

// -----------------------------------------------------------------------------
// Instance access — exactly how Vue DevTools does it
// -----------------------------------------------------------------------------

/**
 * Get Vue ComponentInternalInstance from a DOM element.
 * Vue DevTools reads e.target.__vueParentComponent directly.
 * We also walk up the DOM since child text/inline elements may not
 * be the component's root element.
 */
function getVueInstance(element: HTMLElement): any | null {
  // Direct read — same as Vue DevTools component-highlighter/index.ts:
  //   const instance = target.__vueParentComponent
  let instance = (element as any).__vueParentComponent
  if (instance) return instance

  // Walk up DOM to find nearest element with __vueParentComponent.
  // This handles clicking on elements inside a component template
  // where the property may only be on the component's root element.
  let current: HTMLElement | null = element.parentElement
  while (current && current !== document.body) {
    instance = (current as any).__vueParentComponent
    if (instance) return instance
    current = current.parentElement
  }

  return null
}

// -----------------------------------------------------------------------------
// Name extraction — mirrors Vue DevTools' getInstanceName() chain
// -----------------------------------------------------------------------------

/**
 * Extract component name from a Vue internal instance.
 * Mirrors vuejs/devtools getInstanceName() + getComponentTypeName():
 *
 *   1. type.displayName (functional components)
 *   2. type.name (explicit name option)
 *   3. type.__name (set by Vue SFC compiler for <script setup>)
 *   4. type.__VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__ (guessed by DevTools)
 *   5. Parent's components registry lookup
 *   6. appContext components registry lookup
 *   7. Filename from type.__file
 *   8. 'Anonymous Component'
 */
function getInstanceName(instance: any): string | null {
  if (!instance) return null

  const type = instance.type
  if (!type || typeof type === 'string') return null

  // Step 1-4: getComponentTypeName()
  let name: string | undefined
  if (typeof type === 'function') {
    name = type.displayName || type.name || type.__VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__
  } else {
    name = type.name || type._componentTag || type.__VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__ || type.__name
  }

  // Skip 'index' from index.vue files (same as DevTools)
  if (name === 'index' && type.__file?.endsWith('index.vue')) {
    name = undefined
  }

  if (name) return name

  // Step 5: Check if this instance is root
  if (instance.root === instance) return 'Root'

  // Step 6: Lookup in parent's components registry
  if (instance.parent?.type?.components) {
    for (const key in instance.parent.type.components) {
      if (instance.parent.type.components[key] === type) {
        return key
      }
    }
  }

  // Step 7: Lookup in appContext's global components
  if (instance.appContext?.components) {
    for (const key in instance.appContext.components) {
      if (instance.appContext.components[key] === type) {
        return key
      }
    }
  }

  // Step 8: Derive from __file (same as DevTools' getComponentFileName)
  if (type.__file) {
    const match = type.__file.match(/([^/\\]+)\.vue$/)
    if (match) {
      // Classify: kebab-case → PascalCase (same as DevTools' classify)
      return classify(match[1])
    }
  }

  return null
}

/** Convert kebab-case or filename to PascalCase (mirrors DevTools' classify) */
function classify(str: string): string {
  return str
    .replace(/(?:^|[-_/])(\w)/g, (_, c) => (c ? c.toUpperCase() : ''))
    .replace(/\.\w+$/, '') // strip extension
}

function normalizeComponentName(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
}

function getAncestorClasses(element: HTMLElement, maxDepth = 10): Set<string> {
  const classes = new Set<string>()
  let current: HTMLElement | null = element
  let depth = 0

  while (current && depth < maxDepth) {
    if (current.className && typeof current.className === 'string') {
      current.className.split(/\s+/).forEach((cls) => {
        if (cls.length > 1) {
          const normalized = cls
            .replace(/[_][a-zA-Z0-9]{5,}.*$/, '')
            .toLowerCase()
          if (normalized.length > 1) {
            classes.add(normalized)
          }
        }
      })
    }
    current = current.parentElement
    depth++
  }

  return classes
}

function componentCorrelatesWithDOM(
  componentName: string,
  domClasses: Set<string>,
): boolean {
  const normalized = normalizeComponentName(componentName)

  for (const cls of domClasses) {
    if (cls === normalized) return true

    const componentWords = normalized.split('-').filter((word) => word.length > 2)
    const classWords = cls.split('-').filter((word) => word.length > 2)

    for (const componentWord of componentWords) {
      for (const classWord of classWords) {
        if (
          componentWord === classWord ||
          componentWord.includes(classWord) ||
          classWord.includes(componentWord)
        ) {
          return true
        }
      }
    }
  }

  return false
}

function shouldIncludeComponent(
  name: string,
  depth: number,
  config: ResolvedConfig,
  domClasses?: Set<string>,
): boolean {
  if (config.filter) {
    return config.filter(name, depth)
  }

  switch (config.mode) {
    case 'all':
      return true

    case 'filtered':
      if (config.skipExact.has(name)) return false
      if (config.skipPatterns.some((pattern) => pattern.test(name))) return false
      return true

    case 'smart':
      if (config.skipExact.has(name)) return false
      if (config.skipPatterns.some((pattern) => pattern.test(name))) return false
      if (domClasses && componentCorrelatesWithDOM(name, domClasses)) return true
      if (config.userPatterns.some((pattern) => pattern.test(name))) return true
      return false
  }
}

function isMinifiedName(name: string): boolean {
  if (name.length <= 2) return true
  if (name.length <= 3 && name === name.toLowerCase()) return true
  return false
}

function walkInstanceChain(
  instance: any,
  config: ResolvedConfig,
  domClasses?: Set<string>,
): string[] {
  const names: string[] = []
  let current = instance
  let depth = 0

  while (
    current &&
    depth < config.maxDepth &&
    names.length < config.maxComponents
  ) {
    const name = getInstanceName(current)
    if (
      name &&
      !isMinifiedName(name) &&
      shouldIncludeComponent(name, depth, config, domClasses)
    ) {
      names.push(name)
    }
    current = current.parent
    depth++
  }

  return names
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

/**
 * Get Vue component chain for a DOM element.
 * Main entry point — mirrors Vue DevTools' inspector flow.
 */
export function getVueComponentChain(
  element: HTMLElement,
  config?: VueDetectionConfig,
): VueComponentInfo {
  if (config?.mode === 'off') {
    return { path: null, components: [] }
  }

  const resolved = resolveConfig(config)
  const domClasses =
    resolved.mode === 'smart' ? getAncestorClasses(element) : undefined

  const instance = getVueInstance(element)
  if (!instance) {
    return { path: null, components: [] }
  }

  const components = walkInstanceChain(instance, resolved, domClasses)
  const path = components.length > 0
    ? components.slice().reverse().map((component) => `<${component}>`).join(' ')
    : null

  return { path, components }
}

/**
 * Check if prop editing is available for the current detection method.
 * Requires instance access — attribute fallback won't work.
 */
export function isPropEditingAvailable(): boolean {
  const method = detectAvailableMethod()
  return method === 'vueParentComponent' || method === 'devtoolsHook'
}

/**
 * Resolve a usable root DOM element for a component instance.
 * Single-root templates set `vnode.el` to the root element; fragment-rooted
 * templates set it to a comment anchor instead. Falls back through
 * `subTree.el` → first DOM child of subTree before giving up.
 */
/**
 * Resolve a DOM element associated with `instance`. Preferred strategy:
 * walk DOM **up** from `hintEl` looking for the first element whose
 * `__vueParentComponent === instance`. Vue sets that property on every
 * element it renders, so this is the most precise way to find the
 * instance's actual rendered DOM. Falls back through vnode.el, subTree.el,
 * and a recursive VNode walk for components with no own DOM.
 */
function getInstanceRootEl(
  instance: any,
  hintEl?: HTMLElement | null,
): HTMLElement | null {
  if (!instance) return null
  // 1. DOM walk — most reliable. Vue sets `__vueParentComponent` on EVERY
  //    element a component renders, all pointing to the same instance. So
  //    walking up from a click target inside HCollapsibleSection's template
  //    finds matches at the click target, its parents, … all the way up to
  //    the section's rendered root. We want the OUTERMOST match — the
  //    actual component root — not the innermost (the click target itself,
  //    which would re-lock on the button instead of the section).
  //
  //    Walk up until either (a) we leave the body, or (b) we hit an element
  //    whose `__vueParentComponent` is a DIFFERENT instance (the parent
  //    component's territory). The last matching element on the way is the
  //    outermost.
  if (hintEl) {
    let current: HTMLElement | null = hintEl
    let lastMatch: HTMLElement | null = null
    while (current && current !== document.body) {
      const owner = (current as any).__vueParentComponent
      if (owner === instance) {
        lastMatch = current
      } else if (owner && lastMatch) {
        // Crossed into another component's territory — lastMatch is the
        // outermost element owned by `instance`.
        return lastMatch
      }
      current = current.parentElement
    }
    if (lastMatch) return lastMatch
  }
  // 2. Single-root template: vnode.el IS the rendered root.
  const vnodeEl = instance.vnode?.el
  if (isHtmlElement(vnodeEl)) return vnodeEl
  // 3. Fragment-rooted: subTree.el is the first rendered DOM node.
  const subEl = instance.subTree?.el
  if (isHtmlElement(subEl)) return subEl
  // 4. Last resort — walk the VNode tree for any HTMLElement.
  return walkVNodeForFirstEl(instance.subTree)
}

function walkVNodeForFirstEl(vnode: any): HTMLElement | null {
  if (!vnode) return null
  if (isHtmlElement(vnode.el)) return vnode.el
  if (Array.isArray(vnode.children)) {
    for (const child of vnode.children) {
      const found = walkVNodeForFirstEl(child)
      if (found) return found
    }
  }
  if (vnode.component?.subTree) {
    return walkVNodeForFirstEl(vnode.component.subTree)
  }
  return null
}

/**
 * Walk the `instance.parent` chain starting from `element` and return a list
 * of `{ el, name }` pairs for each named (filtered) ancestor. Outer
 * (root-most) component comes last.
 *
 * Uses the same chain `getVueComponentChain` produces for the hover tooltip
 * — that's known to yield the full `Tree > TreeNode > SlotVNodes`-style
 * chain. The only addition here is resolving a DOM element for each
 * instance so the chip can re-target on click. The resolver is permissive:
 * when a component has no reliable own-root (fragment-rooted delegators,
 * etc.) we reuse the originally-clicked element as the chip target. That
 * means re-targeting may land on the same el for multiple consecutive
 * fragment wrappers — acceptable, since the user can keep navigating.
 */
export function walkComponentAncestors(
  element: HTMLElement,
  config?: VueDetectionConfig,
): Array<{ el: HTMLElement; name: string }> {
  if (config?.mode === 'off') return []
  const resolved = resolveConfig(config)
  const domClasses =
    resolved.mode === 'smart' ? getAncestorClasses(element) : undefined

  const instance = getVueInstance(element)
  if (!instance) return []

  const out: Array<{ el: HTMLElement; name: string }> = []
  let current = instance
  let depth = 0

  while (
    current &&
    depth < resolved.maxDepth &&
    out.length < resolved.maxComponents
  ) {
    const name = getInstanceName(current)
    if (
      name &&
      !isMinifiedName(name) &&
      shouldIncludeComponent(name, depth, resolved, domClasses)
    ) {
      // Resolve each chip's true rendered DOM via the DOM-up walk from the
      // click target. Vue sets __vueParentComponent on every rendered
      // element, so for any ancestor `current` we walk up from `element`
      // and find the first DOM owned by `current`. That's a precise click
      // target for the chip — re-target moves the highlight to the actual
      // component's rendered rect.
      const ownEl = getInstanceRootEl(current, element)
      out.push({ el: ownEl ?? element, name })
    }
    current = current.parent
    depth++
  }

  return out
}

// -----------------------------------------------------------------------------
// Browser console diagnostic — call window.__agentationDiag() to debug
// -----------------------------------------------------------------------------

/**
 * Diagnostic: probe a DOM element and log what the detection sees.
 * Usage from browser console:
 *   __agentationDiag()           — probes #__nuxt's first child
 *   __agentationDiag(someElement) — probes that element
 */
export function installDiagnostic(): void {
  if (typeof window === 'undefined') return
  ;(window as any).__agentationDiag = (el?: HTMLElement) => {
    const target = el || document.querySelector('#__nuxt')?.firstElementChild as HTMLElement
    if (!target) {
      console.warn('[agentation-diag] No target element')
      return
    }
    console.group('[agentation-diag] Probing:', target.tagName, target.className?.slice?.(0, 60))

    // Check __vueParentComponent directly
    const vpc = (target as any).__vueParentComponent
    console.log('  __vueParentComponent:', vpc ?? '❌ NOT FOUND')

    if (vpc) {
      console.log('  instance.type:', vpc.type)
      console.log('  type.name:', vpc.type?.name)
      console.log('  type.__name:', vpc.type?.__name)
      console.log('  type.__file:', vpc.type?.__file)
      console.log('  parent:', vpc.parent ? getInstanceName(vpc.parent) : '(none)')
    }

    // Walk up DOM to find any element with the property
    let found = false
    let cur: HTMLElement | null = target
    let depth = 0
    while (cur && cur !== document.body && depth < 20) {
      if ((cur as any).__vueParentComponent) {
        console.log(`  ✅ Found __vueParentComponent at depth ${depth}:`, cur.tagName, cur.className?.slice?.(0, 40))
        const inst = (cur as any).__vueParentComponent
        console.log('     name:', getInstanceName(inst))
        found = true
        break
      }
      cur = cur.parentElement
      depth++
    }
    if (!found) {
      console.warn('  ❌ No __vueParentComponent found in any ancestor up to <body>')
    }

    // Full chain result
    const result = getVueComponentChain(target, { mode: 'all' })
    console.log('  getVueComponentChain result:', result)

    // Check detection method
    resetDetectionCache()
    console.log('  Detection method:', detectAvailableMethod())

    console.groupEnd()
  }
  console.debug('[agentation] Diagnostic available: call __agentationDiag() in console')
}
