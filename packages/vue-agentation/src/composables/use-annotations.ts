// =============================================================================
// Annotations Composable
// =============================================================================
//
// Manages annotation CRUD with localStorage persistence and optional server
// sync. Exposes pending annotation state and undo support for last deletion.
//

import { ref, watch, onMounted } from 'vue'
import type { Annotation } from '../types'
import {
  loadAnnotations,
  saveAnnotations,
  saveAnnotationsWithSyncMarker,
  getStorageKey,
} from '../utils/storage'
import {
  syncAnnotation,
  updateAnnotation as updateAnnotationOnServer,
  deleteAnnotation as deleteAnnotationOnServer,
} from '../utils/sync'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PendingAnnotation = {
  x: number
  y: number
  clientY: number
  element: string
  elementPath: string
  selectedText?: string
  boundingBox?: { x: number; y: number; width: number; height: number }
  nearbyText?: string
  cssClasses?: string
  isMultiSelect?: boolean
  isFixed?: boolean
  fullPath?: string
  accessibility?: string
  computedStyles?: string
  computedStylesObj?: Record<string, string>
  nearbyElements?: string
  vueComponents?: string
  sourceFile?: string
  elementBoundingBoxes?: Array<{ x: number; y: number; width: number; height: number }>
  multiSelectElements?: HTMLElement[]
  targetElement?: HTMLElement
  cssSelector?: string
  /** Set when the current target was reached via a breadcrumb chip click.
   *  Used by AnnotationPopup to force the current chip label to match the
   *  chip the user picked (rather than re-deriving from detectComponent). */
  forcedComponentName?: string
  /** Unsaved text to reopen the popup with, kept while Draw mode was open. */
  draftComment?: string
}

// Only render annotations that are not resolved or dismissed
function isRenderableAnnotation(a: Annotation): boolean {
  return a.status !== 'resolved' && a.status !== 'dismissed'
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useAnnotations(options: {
  pathname: string
  endpoint?: string
  sessionId?: string | null
  onAnnotationAdd?: (annotation: Annotation) => void
  onAnnotationDelete?: (annotation: Annotation) => void
  onAnnotationUpdate?: (annotation: Annotation) => void
  onAnnotationsClear?: (annotations: Annotation[]) => void
}) {
  const { pathname, endpoint, onAnnotationAdd, onAnnotationDelete, onAnnotationUpdate, onAnnotationsClear } =
    options

  const annotations = ref<Annotation[]>([])
  const pendingAnnotation = ref<PendingAnnotation | null>(null)
  // Last deleted annotation — supports single-step undo
  const lastDeletedAnnotation = ref<Annotation | null>(null)

  // Reactive sessionId reference (may be updated by useServerSync later)
  const currentSessionId = ref<string | null>(options.sessionId ?? null)

  // ---------------------------------------------------------------------------
  // Load on mount
  // ---------------------------------------------------------------------------

  let mounted = false

  onMounted(() => {
    const stored = loadAnnotations<Annotation>(pathname)
    annotations.value = stored.filter(isRenderableAnnotation)
    mounted = true
  })

  // Auto-persist whenever annotations change — matches React useEffect([annotations])
  // This catches mutations from use-orchestrator-actions.ts which bypasses CRUD methods.
  watch(annotations, (list) => {
    if (!mounted) return
    persist(list)
  }, { deep: true })

  // ---------------------------------------------------------------------------
  // Persistence helpers
  // ---------------------------------------------------------------------------

  function persist(list: Annotation[]): void {
    if (list.length === 0) {
      // Match React behavior: remove key when empty instead of writing "[]"
      try { localStorage.removeItem(getStorageKey(pathname)) } catch { /* ignore */ }
      return
    }
    if (currentSessionId.value) {
      saveAnnotationsWithSyncMarker(pathname, list, currentSessionId.value)
    } else {
      saveAnnotations(pathname, list)
    }
  }

  // ---------------------------------------------------------------------------
  // CRUD
  // ---------------------------------------------------------------------------

  async function addAnnotation(annotation: Annotation): Promise<void> {
    let resolved = annotation

    if (endpoint && currentSessionId.value) {
      try {
        const baseUrl = typeof window !== 'undefined' ? window.location.origin : ''
        resolved = await syncAnnotation(endpoint, currentSessionId.value, {
          ...annotation,
          sessionId: currentSessionId.value,
          url: `${baseUrl}${pathname}`,
        })
      } catch (err) {
        console.warn('[agentation] Failed to sync new annotation to server:', err)
        // Fall through — annotation is still added locally
      }
    }

    const next = [...annotations.value, resolved]
    annotations.value = next
    persist(next)
    onAnnotationAdd?.(resolved)
  }

  async function deleteAnnotation(id: string): Promise<void> {
    const target = annotations.value.find((a) => a.id === id)
    if (!target) return

    // Stash for undo before removing
    lastDeletedAnnotation.value = target

    const next = annotations.value.filter((a) => a.id !== id)
    annotations.value = next
    persist(next)
    onAnnotationDelete?.(target)

    if (endpoint) {
      try {
        await deleteAnnotationOnServer(endpoint, id)
      } catch (err) {
        console.warn('[agentation] Failed to delete annotation from server:', err)
      }
    }
  }

  async function updateAnnotation(id: string, patch: Partial<Annotation>): Promise<void> {
    const idx = annotations.value.findIndex((a) => a.id === id)
    if (idx === -1) return

    const updated: Annotation = { ...annotations.value[idx], ...patch }
    const next = annotations.value.map((a) => (a.id === id ? updated : a))
    annotations.value = next
    persist(next)
    onAnnotationUpdate?.(updated)

    if (endpoint) {
      try {
        await updateAnnotationOnServer(endpoint, id, patch)
      } catch (err) {
        console.warn('[agentation] Failed to update annotation on server:', err)
      }
    }
  }

  function clearAnnotations(): void {
    const cleared = [...annotations.value]
    annotations.value = []
    persist([])
    onAnnotationsClear?.(cleared)
    // Server-side deletion of individual annotations is intentionally skipped
    // for bulk clear — the server session may be kept for history purposes.
  }

  // ---------------------------------------------------------------------------
  // Undo support
  // ---------------------------------------------------------------------------

  async function undoLastDelete(): Promise<void> {
    const annotation = lastDeletedAnnotation.value
    if (!annotation) return
    lastDeletedAnnotation.value = null
    await addAnnotation(annotation)
  }

  // ---------------------------------------------------------------------------
  // Pending annotation (click-to-annotate intermediate state)
  // ---------------------------------------------------------------------------

  function setPendingAnnotation(pending: PendingAnnotation | null): void {
    pendingAnnotation.value = pending
  }

  function clearPendingAnnotation(): void {
    pendingAnnotation.value = null
  }

  // ---------------------------------------------------------------------------
  // Session binding (called by server sync layer after session init)
  // ---------------------------------------------------------------------------

  function setSessionId(id: string | null): void {
    currentSessionId.value = id
  }

  function replaceAnnotations(list: Annotation[]): void {
    annotations.value = list.filter(isRenderableAnnotation)
    persist(annotations.value)
  }

  return {
    annotations,
    pendingAnnotation,
    lastDeletedAnnotation,
    currentSessionId,
    addAnnotation,
    deleteAnnotation,
    updateAnnotation,
    clearAnnotations,
    undoLastDelete,
    setPendingAnnotation,
    clearPendingAnnotation,
    setSessionId,
    replaceAnnotations,
  }
}
