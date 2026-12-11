// =============================================================================
// Vue Source Location Detection Utilities
// =============================================================================
//
// Uses vite-plugin-vue-tracer (Vite source maps) for exact line-level
// precision in development, falling back to __vueParentComponent.__file
// when the tracer is unavailable.
//
// Compatibility:
// - Vue 3.3+ (Composition API, __vueParentComponent)
// - Nuxt 3
// - Vite dev server with vite-plugin-vue-tracer
//
// Limitations:
// - Only works in development builds (production strips source info)
// - __vueParentComponent is a Vue internal — may change across versions
// =============================================================================

import { detectMarkdownSource } from './markdown-source'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Source location information for a Vue component */
export interface SourceLocation {
  /** Absolute or relative file path */
  fileName: string
  /** Line number (1-indexed) */
  lineNumber: number
  /** Column number (1-indexed, may be undefined) */
  columnNumber?: number
  /** Component display name if available */
  componentName?: string
  /** Vue version detected */
  vueVersion?: string
}

/** Result of source location detection */
export interface SourceLocationResult {
  found: boolean
  source?: SourceLocation
  reason?: SourceLocationNotFoundReason
  isVueApp: boolean
  isProduction: boolean
}

export type SourceLocationNotFoundReason =
  | 'not-vue-app'
  | 'production-build'
  | 'no-instance'
  | 'no-file-info'
  | 'element-not-in-vue-tree'
  | 'unknown'

// ---------------------------------------------------------------------------
// Vue internal instance (minimal typing)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Instance access
// ---------------------------------------------------------------------------

function getVueInstance(element: HTMLElement): VueInternalInstance | null {
  let current: HTMLElement | null = element
  while (current && current !== document.body) {
    const instance = (current as HTMLElement & { __vueParentComponent?: VueInternalInstance }).__vueParentComponent
    if (instance) return instance
    current = current.parentElement
  }
  return null
}

function getComponentName(instance: VueInternalInstance): string | null {
  if (!instance?.type) return null
  const type = instance.type
  if (typeof type === 'string') return null
  const name = type.displayName || type.name || type.__name || type.__VUE_DEVTOOLS_COMPONENT_GUSSED_NAME__
  if (name && name !== 'index') return name
  if (type.__file) {
    const match = type.__file.match(/([^/\\]+)\.vue$/)
    if (match) {
      return match[1]
        .replace(/(?:^|[-_/])(\w)/g, (_, c) => (c ? c.toUpperCase() : ''))
        .replace(/\.\w+$/, '')
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Source path cleaning
// ---------------------------------------------------------------------------

function cleanSourcePath(rawPath: string): string {
  let path = rawPath
  path = path.replace(/[?#].*$/, '')
  path = path.replace(/^turbopack:\/\/\/\[project\]\//, '')
  path = path.replace(/^webpack-internal:\/\/\/\.\//, '')
  path = path.replace(/^webpack-internal:\/\//, '')
  path = path.replace(/^webpack:\/\/\/\.\//, '')
  path = path.replace(/^webpack:\/\//, '')
  path = path.replace(/^turbopack:\/\//, '')
  path = path.replace(/^https?:\/\/[^/]+\//, '')
  path = path.replace(/^file:\/\//, '/')
  path = path.replace(/^\([^)]+\)\/\.\//, '')
  path = path.replace(/^\.\//, '')
  path = path.replace(/^\/@fs\//, '/')
  if (path.startsWith('/src/')) {
    path = path.slice(1)
  }
  return path
}

// ---------------------------------------------------------------------------
// vite-plugin-vue-tracer integration (primary — exact line numbers)
// ---------------------------------------------------------------------------

let tracerModule: typeof import('vite-plugin-vue-tracer/client/record') | null = null
let tracerLoadPromise: Promise<void> | null = null

async function loadTracer(): Promise<typeof import('vite-plugin-vue-tracer/client/record') | null> {
  if (typeof window === 'undefined') return null
  if (tracerModule) return tracerModule
  if (tracerLoadPromise) {
    await tracerLoadPromise
    return tracerModule
  }

  // Only attempt in dev mode (Vite HMR present)
  if (!import.meta.hot) return null

  tracerLoadPromise = (async () => {
    try {
      tracerModule = await import('vite-plugin-vue-tracer/client/record')
    } catch {
      tracerModule = null
    }
  })()

  await tracerLoadPromise
  return tracerModule
}

/** Try to get exact source location from vite-plugin-vue-tracer */
async function getTracerLocation(element: HTMLElement): Promise<SourceLocation | null> {
  const tracer = await loadTracer()
  if (!tracer) return null

  const trace = tracer.findTraceFromElement?.(element)
  if (!trace) return null

  // trace.pos = [filepath, line, column]
  if (trace.pos && Array.isArray(trace.pos) && trace.pos.length >= 3) {
    return {
      fileName: cleanSourcePath(trace.pos[0]),
      lineNumber: trace.pos[1],
      columnNumber: trace.pos[2],
      componentName: trace.name || undefined,
    }
  }

  // Fallback: trace.fullpath = "src/app.vue:10:1"
  if (trace.fullpath) {
    const match = trace.fullpath.match(/^(.+?):(\d+)(?::(\d+))?$/)
    if (match) {
      return {
        fileName: cleanSourcePath(match[1]),
        lineNumber: parseInt(match[2], 10),
        columnNumber: match[3] ? parseInt(match[3], 10) : undefined,
        componentName: trace.name || undefined,
      }
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Vue app detection
// ---------------------------------------------------------------------------

export function detectVueApp(): {
  isVue: boolean
  version?: string
  isProduction: boolean
} {
  if (typeof window === 'undefined') {
    return { isVue: false, isProduction: true }
  }

  const hook = (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__
  if (hook) {
    const appRecords = hook.appRecords || hook.apps
    if (appRecords && appRecords.length > 0) {
      const app = appRecords[0]
      const version = app?.app?.version || app?.version
      return {
        isVue: true,
        version: version || 'unknown',
        isProduction: false,
      }
    }
  }

  const commonRoots = ['#__nuxt', '#app', '#root', '[data-v-app]']
  for (const selector of commonRoots) {
    const el = document.querySelector(selector)
    if (el && (el as any).__vueParentComponent) {
      return {
        isVue: true,
        version: 'unknown',
        isProduction: !hook,
      }
    }
  }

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
// Public API
// =============================================================================

export async function getSourceLocation(element: HTMLElement): Promise<SourceLocationResult> {
  // 1. Try vite-plugin-vue-tracer first (exact line numbers via Vite source maps)
  const tracerLoc = await getTracerLocation(element)
  if (tracerLoc) {
    return {
      found: true,
      source: tracerLoc,
      isVueApp: true,
      isProduction: false,
    }
  }

  // 2. Fall back to Vue instance __file (file-level only, no line numbers)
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
          lineNumber: 1,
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

export async function findNearestComponentSource(
  element: HTMLElement,
  maxAncestors = 10,
): Promise<SourceLocationResult> {
  let current: HTMLElement | null = element
  let depth = 0

  while (current && depth < maxAncestors) {
    const result = await getSourceLocation(current)
    if (result.found) return result
    current = current.parentElement
    depth++
  }

  return getSourceLocation(element)
}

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

export async function getSourceLocations(elements: HTMLElement[]): Promise<SourceLocationResult[]> {
  return Promise.all(elements.map((element) => getSourceLocation(element)))
}

export async function getComponentHierarchy(element: HTMLElement): Promise<SourceLocation[]> {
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
      reason: 'Production build detected — source info is stripped',
      suggestions: [
        'Run the application in development mode',
        'Ensure vite-plugin-vue-tracer is configured in nuxt.config.ts',
      ],
    }
  }

  return {
    supported: true,
    reason: `Vue ${vueInfo.version || 'unknown'} development mode detected`,
    suggestions: [],
  }
}

// =============================================================================
// Convenience wrapper
// =============================================================================

export async function detectSourceFile(element: HTMLElement): Promise<string | undefined> {
  const markdown = detectMarkdownSource(element)
  if (markdown) return markdown
  const result = await getSourceLocation(element)
  const loc = result.found ? result : await findNearestComponentSource(element)
  if (loc.found && loc.source) {
    return formatSourceLocation(loc.source, 'path')
  }
  return undefined
}
