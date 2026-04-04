// =============================================================================
// Shadow Annotation Sync Composable
// =============================================================================
//
// Syncs design placements and rearrange sections to the server as "shadow"
// annotations (kind: placement/rearrange) so AI agents can see layout changes.
// Ported from React source ~lines 1339-1508.
//

import { watch, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { Annotation } from '../types'
import type { DesignPlacement, RearrangeState } from '../utils/design-mode-types'
import {
  syncAnnotation,
  updateAnnotation as updateAnnotationOnServer,
  deleteAnnotation as deleteAnnotationOnServer,
} from '../utils/sync'
import { originalSetTimeout } from '../utils/freeze-animations'

export function useShadowAnnotationSync(options: {
  designPlacements: Ref<DesignPlacement[]>
  rearrangeState: Ref<RearrangeState | null>
  endpoint?: string
  currentSessionId: Ref<string | null>
  pathname: string
}) {
  const { designPlacements, rearrangeState, endpoint, currentSessionId, pathname } = options

  // placementId → server annotationId
  const placementAnnotationMap = new Map<string, string>()
  // sectionId → server annotationId
  const rearrangeAnnotationMap = new Map<string, string>()
  let rearrangeDebounceTimer: ReturnType<typeof originalSetTimeout> | null = null

  // ─── Sync placement annotations (React 1339-1398) ─────────────────────────

  watch(designPlacements, (placements) => {
    if (!endpoint || !currentSessionId.value) return

    const currentIds = new Set(placements.map(p => p.id))
    const pageUrl = typeof window !== 'undefined'
      ? window.location.pathname + window.location.search + window.location.hash
      : pathname

    // Create annotations for new placements
    for (const p of placements) {
      if (placementAnnotationMap.has(p.id)) continue

      // Mark as in-flight to avoid duplicates
      placementAnnotationMap.set(p.id, '')

      syncAnnotation(endpoint, currentSessionId.value!, {
        id: p.id,
        x: (p.x / window.innerWidth) * 100,
        y: p.y,
        comment: `Place ${p.type} at (${Math.round(p.x)}, ${Math.round(p.y)}), ${p.width}×${p.height}px${p.text ? ` — "${p.text}"` : ''}`,
        element: `[design:${p.type}]`,
        elementPath: '[placement]',
        timestamp: p.timestamp,
        url: pageUrl,
        intent: 'change',
        severity: 'important',
        kind: 'placement',
        placement: {
          componentType: p.type,
          width: p.width,
          height: p.height,
          scrollY: p.scrollY,
          text: p.text,
        },
      } as Annotation)
        .then((serverAnnotation) => {
          if (placementAnnotationMap.has(p.id)) {
            placementAnnotationMap.set(p.id, serverAnnotation.id)
          }
        })
        .catch((err) => {
          console.warn('[Agentation] Failed to sync placement annotation:', err)
          placementAnnotationMap.delete(p.id)
        })
    }

    // Delete annotations for removed placements
    for (const [placementId, annotationId] of placementAnnotationMap) {
      if (!currentIds.has(placementId)) {
        placementAnnotationMap.delete(placementId)
        if (annotationId) {
          deleteAnnotationOnServer(endpoint, annotationId).catch(() => {})
        }
      }
    }
  }, { deep: true })

  // ─── Sync rearrange shadow annotations — debounced (React 1400-1508) ──────

  watch(rearrangeState, () => {
    if (!endpoint || !currentSessionId.value) return

    if (rearrangeDebounceTimer !== null) clearTimeout(rearrangeDebounceTimer)

    rearrangeDebounceTimer = originalSetTimeout(() => {
      if (!rearrangeState.value || rearrangeState.value.sections.length === 0) {
        // Rearrange cleared — delete all shadow annotations
        for (const [, annotationId] of rearrangeAnnotationMap) {
          if (annotationId) deleteAnnotationOnServer(endpoint!, annotationId).catch(() => {})
        }
        rearrangeAnnotationMap.clear()
        return
      }

      const currentIds = new Set(rearrangeState.value.sections.map(s => s.id))
      const pageUrl = typeof window !== 'undefined'
        ? window.location.pathname + window.location.search + window.location.hash
        : pathname

      for (const section of rearrangeState.value.sections) {
        const orig = section.originalRect, curr = section.currentRect
        const hasMoved =
          Math.abs(orig.x - curr.x) > 1 || Math.abs(orig.y - curr.y) > 1 ||
          Math.abs(orig.width - curr.width) > 1 || Math.abs(orig.height - curr.height) > 1

        if (!hasMoved) {
          const existingId = rearrangeAnnotationMap.get(section.id)
          if (existingId) {
            rearrangeAnnotationMap.delete(section.id)
            deleteAnnotationOnServer(endpoint!, existingId).catch(() => {})
          }
          continue
        }

        const comment = `Move ${section.label} section (${section.tagName}) — from (${Math.round(orig.x)},${Math.round(orig.y)}) ${Math.round(orig.width)}×${Math.round(orig.height)} to (${Math.round(curr.x)},${Math.round(curr.y)}) ${Math.round(curr.width)}×${Math.round(curr.height)}`

        const existingAnnotationId = rearrangeAnnotationMap.get(section.id)
        if (existingAnnotationId) {
          updateAnnotationOnServer(endpoint!, existingAnnotationId, { comment }).catch((err) => {
            console.warn('[Agentation] Failed to update rearrange annotation:', err)
          })
        } else {
          rearrangeAnnotationMap.set(section.id, '')

          syncAnnotation(endpoint!, currentSessionId.value!, {
            id: section.id,
            x: (curr.x / window.innerWidth) * 100,
            y: curr.y,
            comment,
            element: section.selector,
            elementPath: '[rearrange]',
            timestamp: Date.now(),
            url: pageUrl,
            intent: 'change',
            severity: 'important',
            kind: 'rearrange',
            rearrange: {
              selector: section.selector,
              label: section.label,
              tagName: section.tagName,
              originalRect: orig,
              currentRect: curr,
            },
          } as Annotation)
            .then((serverAnnotation) => {
              if (rearrangeAnnotationMap.has(section.id)) {
                rearrangeAnnotationMap.set(section.id, serverAnnotation.id)
              }
            })
            .catch((err) => {
              console.warn('[Agentation] Failed to sync rearrange annotation:', err)
              rearrangeAnnotationMap.delete(section.id)
            })
        }
      }

      // Delete annotations for sections no longer in state
      for (const [sectionId, annotationId] of rearrangeAnnotationMap) {
        if (!currentIds.has(sectionId)) {
          rearrangeAnnotationMap.delete(sectionId)
          if (annotationId) deleteAnnotationOnServer(endpoint!, annotationId).catch(() => {})
        }
      }
    }, 300)
  }, { deep: true })

  onUnmounted(() => {
    if (rearrangeDebounceTimer !== null) clearTimeout(rearrangeDebounceTimer)
  })

  return { placementAnnotationMap, rearrangeAnnotationMap }
}
