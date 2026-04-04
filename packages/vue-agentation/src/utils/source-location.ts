// =============================================================================
// Vue Source Location Detection Utilities
// =============================================================================
//
// This module provides utilities for detecting Vue component source file
// locations from DOM elements. It works by accessing Vue 3's internal
// component instances via __vueParentComponent and extracting __file info
// that's available in development builds.
//
// Mirrors the React version's public API (getSourceLocation, formatSourceLocation,
// findNearestComponentSource, getComponentHierarchy, checkSourceLocationSupport,
// getSourceLocations) but uses Vue internals instead of React fibers.
//
// Compatibility:
// - Vue 3.3+ (Composition API, __vueParentComponent)
// - Nuxt 3
// - Vite dev server (preserves __file in development)
//
// Limitations:
// - Only works in development builds (production strips __file)
// - __vueParentComponent is a Vue internal — may change across versions
// - Some bundlers may strip __file even in development
// =============================================================================

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

/**
 * Source location information for a Vue component
 */
export interface SourceLocation {
  /** Absolute or relative file path */
  fileName: string
  /** Line number (1-indexed, from data-v-inspector if available) */
  lineNumber: number
  /** Column number (0-indexed, may be undefined) */
  columnNumber?: number
  /** Component display name if available */
  componentName?: string
  /** Vue version detected */
  vueVersion?: string
}

/**
 * Result of source location detection
 */
export interface SourceLocationResult {
  /** Whether source location was found */
  found: boolean
  /** Source location data (if found) */
  source?: SourceLocation
  /** Reason if not found */
  reason?: SourceLocationNotFoundReason
  /** Whether the app appears to be a Vue app */
  isVueApp: boolean
  /** Whether running in production mode */
  isProduction: boolean
}

/**
 * Reasons why source location might not be found
 */
export type SourceLocationNotFoundReason =
  | 'not-vue-app'
  | 'production-build'
  | 'no-instance'
  | 'no-file-info'
  | 'element-not-in-vue-tree'
  | 'unknown'

// -----------------------------------------------------------------------------
// Vue internal instance (minimal typing)
// -----------------------------------------------------------------------------

interface VueInternalInstance {
  type?: {
    __file?: string
    __name?: string
    name?: string
    displayName?: string
    __VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__?: string
  }
  parent?: VueInternalInstance | null
  root?: VueInternalInstance
  appContext?: {
    app?: {
      version?: string
    }
  }
}

// -----------------------------------------------------------------------------
// Instance access
// -----------------------------------------------------------------------------

/**
 * Get Vue ComponentInternalInstance from a DOM element.
 * Walks up the DOM to find nearest element with __vueParentComponent.
 */
function getVueInstance(element: HTMLElement): VueInternalInstance | null {
  let current: HTMLElement | null = element

  while (current && current !== document.body) {
    const instance = (current as HTMLElement & { __vueParentComponent?: VueInternalInstance }).__vueParentComponent
    if (instance) return instance
    current = current.parentElement
  }

  return null
}

/**
 * Get component name from a Vue internal instance.
 * Mirrors Vue DevTools' getInstanceName() chain.
 */
function getComponentName(instance: VueInternalInstance): string | null {
  if (!instance?.type) return null
  const type = instance.type

  // Check common name sources
  if (typeof type === 'string') return null
  const name = type.displayName || type.name || type.__name || type.__VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__
  if (name && name !== 'index') return name

  // Derive from __file
  if (type.__file) {
    const match = type.__file.match(/([^/\\]+)\.vue$/)
    if (match) {
      // Convert kebab-case to PascalCase
      return match[1]
        .replace(/(?:^|[-_/])(\w)/g, (_, c) => (c ? c.toUpperCase() : ''))
        .replace(/\.\w+$/, '')
    }
  }

  return null
}

// -----------------------------------------------------------------------------
// Inspector attribute parsing
// -----------------------------------------------------------------------------

/**
 * Parse data-v-inspector or data-v-inspect attribute.
 * Format: "filename.vue:line:column" or just "filename.vue:line"
 */
function parseInspectorAttribute(raw: string | null): SourceLocation | null {
  if (!raw || !raw.trim()) return null
  const trimmed = raw.trim()

  // Try to parse "file:line:col" or "file:line"
  const match = trimmed.match(/^(.+?):(\d+)(?::(\d+))?$/)
  if (match) {
    return {
      fileName: cleanSourcePath(match[1]),
      lineNumber: parseInt(match[2], 10),
      columnNumber: match[3] ? parseInt(match[3], 10) : undefined,
    }
  }

  // No line number — just a file path
  return {
    fileName: cleanSourcePath(trimmed),
    lineNumber: 1,
  }
}

// -----------------------------------------------------------------------------
// Source path cleaning (mirrors React version)
// -----------------------------------------------------------------------------

/**
 * Strip bundler URL prefixes from a raw source path.
 * Handles Vite, webpack, turbopack, and URL-based paths.
 */
function cleanSourcePath(rawPath: string): string {
  let path = rawPath

  // 1. Strip query params and hashes
  path = path.replace(/[?#].*$/, '')

  // 2. Turbopack project prefix
  path = path.replace(/^turbopack:\/\/\/\[project\]\//, '')

  // 3. webpack-internal
  path = path.replace(/^webpack-internal:\/\/\/\.\//, '')
  path = path.replace(/^webpack-internal:\/\/\//, '')

  // 4. webpack
  path = path.replace(/^webpack:\/\/\/\.\//, '')
  path = path.replace(/^webpack:\/\/\//, '')

  // 5. turbopack generic
  path = path.replace(/^turbopack:\/\/\//, '')

  // 6. http(s)://host:port/
  path = path.replace(/^https?:\/\/[^/]+\//, '')

  // 7. file:///
  path = path.replace(/^file:\/\/\//, '/')

  // 8. Webpack chunk group prefixes like (app-pages-browser)/./
  path = path.replace(/^\([^)]+\)\/\.\//, '')

  // 9. Leading ./
  path = path.replace(/^\.\//, '')

  // 10. Vite /@fs/ prefix (Vite dev server serves files via /@fs/)
  path = path.replace(/^\/@fs\//, '/')

  // 11. Vite /src/ prefix when served from dev server
  // (keep the src/ part, just remove the leading /)
  if (path.startsWith('/src/')) {
    path = path.slice(1)
  }

  return path
}

// -----------------------------------------------------------------------------
// Vue app detection
// -----------------------------------------------------------------------------

/**
 * Checks if the page appears to be running a Vue application
 */
export function detectVueApp(): {
  isVue: boolean
  version?: string
  isProduction: boolean
} {
  if (typeof window === 'undefined') {
    return { isVue: false, isProduction: true }
  }

  // Check for Vue DevTools hook
  const hook = (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__
  if (hook) {
    const appRecords = hook.appRecords || hook.apps
    if (appRecords && appRecords.length > 0) {
      const app = appRecords[0]
      const version = app?.app?.version || app?.version
      return {
        isVue: true,
        version: version || 'unknown',
        isProduction: false, // DevTools hook present = likely dev
      }
    }
  }

  // Check for __vueParentComponent on common root elements
  const commonRoots = ['#__nuxt', '#app', '#root', '[data-v-app]']
  for (const selector of commonRoots) {
    const el = document.querySelector(selector)
    if (el && (el as any).__vueParentComponent) {
      return {
        isVue: true,
        version: 'unknown',
        isProduction: !hook, // No DevTools hook = likely production
      }
    }
  }

  // Scan body children
  if (document.body) {
    for (const child of document.body.children) {
      if ((child as any).__vueParentComponent) {
        return { isVue: true, version: 'unknown', isProduction: !hook }
      }
    }
  }

  return { isVue: false, isProduction: true }
}

// =============================================================================
// Public API — mirrors React source-location.ts
// =============================================================================

/**
 * Gets the source file location for a DOM element in a Vue application.
 *
 * Attempts to find the .vue file path (and optionally line number) where a
 * component is defined. Only works in development mode as production builds
 * strip __file information.
 *
 * Detection priority:
 * 1. data-v-inspector attribute (includes line/column from vite-plugin-vue-inspector)
 * 2. data-v-inspect attribute (alternative inspector plugin)
 * 3. __vueParentComponent.type.__file (Vue SFC compiler sets this in dev)
 * 4. Walk up instance.parent chain for nearest component with __file
 */
export function getSourceLocation(element: HTMLElement): SourceLocationResult {
  // 1. Check inspector attributes first (most precise — includes line numbers)
  const inspectorLoc =
    parseInspectorAttribute(element.getAttribute('data-v-inspector')) ||
    parseInspectorAttribute(element.getAttribute('data-v-inspect'))

  if (inspectorLoc) {
    // Try to get component name from Vue instance
    const instance = getVueInstance(element)
    const componentName = instance ? getComponentName(instance) : undefined
    const vueVersion = instance?.appContext?.app?.version

    return {
      found: true,
      source: {
        ...inspectorLoc,
        componentName: componentName || undefined,
        vueVersion,
      },
      isVueApp: true,
      isProduction: false,
    }
  }

  // 2. Try Vue instance __file
  const instance = getVueInstance(element)

  if (!instance) {
    return {
      found: false,
      reason: 'no-instance',
      isVueApp: false,
      isProduction: false,
    }
  }

  const vueVersion = instance.appContext?.app?.version

  // Walk up instance chain to find __file
  let current: VueInternalInstance | null | undefined = instance
  let depth = 0
  const maxDepth = 50

  while (current && depth < maxDepth) {
    const file = current.type?.__file
    if (typeof file === 'string' && file.trim().length > 0) {
      const cleaned = cleanSourcePath(file)
      return {
        found: true,
        source: {
          fileName: cleaned,
          lineNumber: 1, // __file doesn't include line numbers
          componentName: getComponentName(current) || undefined,
          vueVersion,
        },
        isVueApp: true,
        isProduction: false,
      }
    }
    current = current.parent ?? null
    depth++
  }

  return {
    found: false,
    reason: 'no-file-info',
    isVueApp: true,
    isProduction: false,
  }
}

/**
 * Finds the nearest Vue component ancestor that has source info.
 *
 * Useful when clicking on a deeply nested element (like text or an icon)
 * and wanting to find the component that contains it.
 */
export function findNearestComponentSource(
  element: HTMLElement,
  maxAncestors = 10,
): SourceLocationResult {
  let current: HTMLElement | null = element
  let depth = 0

  while (current && depth < maxAncestors) {
    const result = getSourceLocation(current)
    if (result.found) return result
    current = current.parentElement
    depth++
  }

  return getSourceLocation(element)
}

/**
 * Formats a source location as a clickable file path string
 */
export function formatSourceLocation(
  source: SourceLocation,
  format: 'path' | 'vscode' = 'path',
): string {
  const { fileName, lineNumber, columnNumber } = source

  let location = `${fileName}:${lineNumber}`
  if (columnNumber !== undefined) {
    location += `:${columnNumber}`
  }

  if (format === 'vscode') {
    return `vscode://file${fileName.startsWith('/') ? '' : '/'}${location}`
  }

  return location
}

/**
 * Gets source locations for multiple elements at once
 */
export function getSourceLocations(elements: HTMLElement[]): SourceLocationResult[] {
  return elements.map((element) => getSourceLocation(element))
}

/**
 * Gets all component sources in the ancestor chain
 */
export function getComponentHierarchy(element: HTMLElement): SourceLocation[] {
  const instance = getVueInstance(element)
  if (!instance) return []

  const sources: SourceLocation[] = []
  const seenFiles = new Set<string>()
  const vueVersion = instance.appContext?.app?.version

  let current: VueInternalInstance | null | undefined = instance
  let depth = 0
  const maxDepth = 100

  while (current && depth < maxDepth) {
    const file = current.type?.__file
    if (typeof file === 'string' && file.trim().length > 0) {
      const cleaned = cleanSourcePath(file)
      const key = cleaned

      if (!seenFiles.has(key)) {
        seenFiles.add(key)
        sources.push({
          fileName: cleaned,
          lineNumber: 1,
          componentName: getComponentName(current) || undefined,
          vueVersion,
        })
      }
    }
    current = current.parent ?? null
    depth++
  }

  return sources
}

/**
 * Checks if source location detection is likely to work in the current environment
 */
export function checkSourceLocationSupport(): {
  supported: boolean
  reason: string
  suggestions: string[]
} {
  const vueInfo = detectVueApp()

  if (!vueInfo.isVue) {
    return {
      supported: false,
      reason: 'No Vue application detected on this page',
      suggestions: [
        'Ensure you are on a page built with Vue 3',
        'The page may use a different framework (React, Angular, etc.)',
      ],
    }
  }

  if (vueInfo.isProduction) {
    return {
      supported: false,
      reason: 'Production build detected — __file info is stripped',
      suggestions: [
        'Run the application in development mode',
        'Ensure your bundler preserves __file in development',
        'Install vite-plugin-vue-inspector for line-level precision',
      ],
    }
  }

  // Check for vite-plugin-vue-inspector (best experience)
  const hasInspector = document.querySelector('[data-v-inspector]') !== null

  if (!hasInspector) {
    return {
      supported: true,
      reason: `Vue ${vueInfo.version || 'unknown'} development mode detected, but vite-plugin-vue-inspector not found`,
      suggestions: [
        'Install vite-plugin-vue-inspector for line-level precision',
        'Source detection will work with file-level granularity via __file',
      ],
    }
  }

  return {
    supported: true,
    reason: `Vue ${vueInfo.version || 'unknown'} development mode with vite-plugin-vue-inspector`,
    suggestions: [],
  }
}

// =============================================================================
// Convenience wrapper — used by the overlay click handler
// =============================================================================

/**
 * Detect source file for an element — convenience function that combines
 * getSourceLocation + findNearestComponentSource + formatSourceLocation.
 * Returns a formatted path string or undefined.
 */
export function detectSourceFile(element: HTMLElement): string | undefined {
  const result = getSourceLocation(element)
  const loc = result.found ? result : findNearestComponentSource(element)
  if (loc.found && loc.source) {
    return formatSourceLocation(loc.source, 'path')
  }
  return undefined
}
