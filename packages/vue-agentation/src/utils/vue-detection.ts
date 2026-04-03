// =============================================================================
// Vue Component Detection (replaces React fiber walking)
// =============================================================================
//
// [RT-3] Version-gated adapter with multiple detection strategies:
// 1. __vueParentComponent (Vue 3.3-3.5) — full instance access
// 2. __VUE_DEVTOOLS_GLOBAL_HOOK__ — more stable across versions
// 3. data-hui-comp attribute — component name only, no instance
//
// Startup diagnostic logs which detection method is available.
// =============================================================================

// Vue/Nuxt internal component names to skip when building hierarchy
const INTERNAL_COMPONENTS = new Set([
  'RouterView',
  'RouterLink',
  'Suspense',
  'Transition',
  'TransitionGroup',
  'KeepAlive',
  'Teleport',
  'NuxtPage',
  'NuxtLayout',
  'NuxtLoadingIndicator',
  'NuxtRouteAnnouncer',
  'ClientOnly',
  'Fragment',
  'BaseTransition',
  'NuxtRoot',
  'App',
])

export interface VueComponentInfo {
  components: string[]
  nearestComponent?: string
  isHdsComponent?: boolean // Detected H-prefix or data-hui-comp
}

export interface VueDetectionConfig {
  mode: 'smart' | 'filtered' | 'all' | 'off'
  maxDepth?: number
}

type DetectionMethod = 'vueParentComponent' | 'devtoolsHook' | 'dataAttribute' | 'none'

let _detectionMethod: DetectionMethod | null = null

/**
 * Detect which Vue component detection method is available.
 * Logs result as startup diagnostic.
 */
export function detectAvailableMethod(): DetectionMethod {
  if (_detectionMethod !== null) return _detectionMethod

  if (typeof window === 'undefined') {
    _detectionMethod = 'none'
    return _detectionMethod
  }

  // Strategy 1: __vueParentComponent (Vue 3.3-3.5)
  // Test on a known element — check if any element in DOM has this property
  const testEl = document.querySelector('[data-v-app]') || document.querySelector('#__nuxt')
  if (testEl) {
    const keys = Object.keys(testEl)
    if (keys.some(k => k === '__vueParentComponent' || k.startsWith('__vue'))) {
      _detectionMethod = 'vueParentComponent'
      console.debug('[agentation] Vue detection: using __vueParentComponent')
      return _detectionMethod
    }
  }

  // Strategy 2: DevTools hook
  const hook = (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__
  if (hook && hook.appRecords?.length > 0) {
    _detectionMethod = 'devtoolsHook'
    console.debug('[agentation] Vue detection: using DevTools hook')
    return _detectionMethod
  }

  // Strategy 3: data-hui-comp (HDS components only)
  if (document.querySelector('[data-hui-comp]')) {
    _detectionMethod = 'dataAttribute'
    console.debug('[agentation] Vue detection: using data-hui-comp attributes only')
    return _detectionMethod
  }

  _detectionMethod = 'none'
  console.debug('[agentation] Vue detection: no method available')
  return _detectionMethod
}

/**
 * Get Vue component instance from a DOM element.
 * Returns null if not available.
 */
function getVueInstance(element: HTMLElement): any | null {
  // Try __vueParentComponent (most common in Vue 3)
  const vueComp = (element as any).__vueParentComponent
  if (vueComp) return vueComp

  // Try other Vue internal keys
  const keys = Object.keys(element)
  for (const key of keys) {
    if (key.startsWith('__vue') && key !== '__vue__') {
      const val = (element as any)[key]
      if (val && typeof val === 'object' && (val.type || val.parent)) {
        return val
      }
    }
  }

  return null
}

/**
 * Extract component name from a Vue component instance.
 */
function getComponentName(instance: any): string | null {
  if (!instance) return null

  // Try instance.type.name or instance.type.__name
  const type = instance.type
  if (!type) return null

  if (typeof type === 'string') return null // native element
  if (type.name) return type.name
  if (type.__name) return type.__name
  if (type.displayName) return type.displayName

  // Try to infer from __file
  if (type.__file) {
    const match = type.__file.match(/([^/\\]+)\.vue$/)
    if (match) return match[1]
  }

  return null
}

/**
 * Walk up the Vue component instance tree collecting component names.
 */
function walkInstanceChain(
  instance: any,
  config: VueDetectionConfig,
): string[] {
  const names: string[] = []
  let current = instance
  let depth = 0
  const maxDepth = config.maxDepth ?? 20

  while (current && depth < maxDepth) {
    const name = getComponentName(current)
    if (name) {
      const isInternal = INTERNAL_COMPONENTS.has(name)
      if (config.mode === 'all') {
        names.push(name)
      } else if (config.mode === 'filtered' && !isInternal) {
        names.push(name)
      } else if (config.mode === 'smart') {
        // Smart: skip internals but include framework components that the user authored
        if (!isInternal) {
          names.push(name)
        }
      }
    }
    current = current.parent
    depth++
  }

  return names
}

/**
 * Get Vue component chain for a DOM element.
 * Main entry point for component detection.
 */
export function getVueComponentChain(
  element: HTMLElement,
  config?: VueDetectionConfig,
): VueComponentInfo {
  const effectiveConfig: VueDetectionConfig = config ?? { mode: 'smart' }

  if (effectiveConfig.mode === 'off') {
    return { components: [] }
  }

  // Check for HDS component via data attribute
  const huiComp = element.closest('[data-hui-comp]')
  const isHdsComponent = !!huiComp
  const hdsName = huiComp?.getAttribute('data-hui-comp') ?? undefined

  // Try instance-based detection
  const instance = getVueInstance(element)
  if (instance) {
    const components = walkInstanceChain(instance, effectiveConfig)
    return {
      components,
      nearestComponent: components[0] ?? hdsName,
      isHdsComponent,
    }
  }

  // Fallback: walk up DOM looking for Vue instances
  let current: HTMLElement | null = element.parentElement
  let depth = 0
  while (current && depth < 10) {
    const parentInstance = getVueInstance(current)
    if (parentInstance) {
      const components = walkInstanceChain(parentInstance, effectiveConfig)
      return {
        components,
        nearestComponent: components[0] ?? hdsName,
        isHdsComponent,
      }
    }
    current = current.parentElement
    depth++
  }

  // Last resort: data-hui-comp only
  if (hdsName) {
    return {
      components: [hdsName],
      nearestComponent: hdsName,
      isHdsComponent: true,
    }
  }

  return { components: [] }
}

/**
 * Check if prop editing is available for the current detection method.
 * [RT-3] Prop editing requires instance access — attribute fallback won't work.
 */
export function isPropEditingAvailable(): boolean {
  const method = detectAvailableMethod()
  return method === 'vueParentComponent' || method === 'devtoolsHook'
}
