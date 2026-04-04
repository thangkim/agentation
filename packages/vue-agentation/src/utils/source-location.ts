// =============================================================================
// Vue Source Location Detection
// =============================================================================
//
// Vue does not expose React-style fiber debug source metadata, but in
// development builds SFC component types usually carry `__file`. We walk from a
// DOM element to its nearest Vue internal instance and return that path.
//
// If a dev inspector attribute is present, prefer it because it may include
// line/column metadata.
// =============================================================================

type VueInternalInstance = {
  type?: {
    __file?: string
  }
  parent?: VueInternalInstance | null
}

function getVueInstance(element: HTMLElement): VueInternalInstance | null {
  let current: HTMLElement | null = element

  while (current && current !== document.body) {
    const instance = (current as HTMLElement & { __vueParentComponent?: VueInternalInstance }).__vueParentComponent
    if (instance) return instance
    current = current.parentElement
  }

  return null
}

function parseInspectorAttribute(raw: string | null): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

export function detectSourceFile(element: HTMLElement): string | undefined {
  const inspector =
    parseInspectorAttribute(element.getAttribute('data-v-inspector')) ||
    parseInspectorAttribute(element.getAttribute('data-v-inspect'))

  if (inspector) return inspector

  let instance = getVueInstance(element)
  while (instance) {
    const file = instance.type?.__file
    if (typeof file === 'string' && file.trim().length > 0) {
      return file
    }
    instance = instance.parent ?? null
  }

  return undefined
}
