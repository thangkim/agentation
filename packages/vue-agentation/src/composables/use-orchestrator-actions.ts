// =============================================================================
// Orchestrator Actions Composable
// =============================================================================
//
// All handler functions for the Agentation orchestrator: add/delete/update
// annotations with animations, fireWebhook, copyOutput, sendToWebhook,
// clearAll, cancelAnnotation, cancelEditAnnotation, handleMarkerHover,
// startEditAnnotation, deactivate, hideToolbarTemporarily.
//
// Ported from React source ~lines 1131-1141, 1629-1640, 1878-1924,
// 2557-3214, 2690-2941, 2755-2812.
//

import { ref, type Ref } from 'vue'
import type { Annotation } from '../types'
import type { PendingAnnotation } from './use-annotations'
import type { ToolbarSettings } from './use-toolbar-state'
import type { AgentationMode } from '../extension-api'
import type { DesignPlacement, RearrangeState } from '../utils/design-mode-types'
import { generateOutput, type OutputDetailLevel } from '../utils/generate-output'
import { generateDesignOutput, generateRearrangeOutput } from '../utils/design-mode-output'
import {
  syncAnnotation,
  updateAnnotation as updateAnnotationOnServer,
  deleteAnnotation as deleteAnnotationOnServer,
} from '../utils/sync'
import {
  getStorageKey,
  saveToolbarHidden,
  clearWireframeState,
} from '../utils/storage'
import { originalSetTimeout } from '../utils/freeze-animations'
import { elementsFromPointDeep, getTopRect, isInPage, querySelectorDeep, toFramePoint } from '../utils/frame-pierce'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OrchestratorDeps = {
  // Reactive state from other composables
  annotations: Ref<Annotation[]>
  pendingAnnotation: Ref<PendingAnnotation | null>
  settings: Ref<ToolbarSettings>
  isActive: Ref<boolean>
  isToolbarHiding: Ref<boolean>
  isToolbarHidden: Ref<boolean>
  isDesignMode: Ref<boolean>
  blankCanvas: Ref<boolean>
  designPlacements: Ref<DesignPlacement[]>
  rearrangeState: Ref<RearrangeState | null>
  wireframePurpose: Ref<string>
  currentSessionId: Ref<string | null>

  // Props
  endpoint?: string
  webhookUrl?: string
  copyToClipboard: boolean
  pathname: string

  // Callbacks
  onAnnotationAdd?: (annotation: Annotation) => void
  onAnnotationDelete?: (annotation: Annotation) => void
  onAnnotationUpdate?: (annotation: Annotation) => void
  onAnnotationsClear?: (annotations: Annotation[]) => void
  onCopy?: (markdown: string) => void
  onSubmit?: (output: string, annotations: Annotation[]) => void
  onCopyRecorded?: (output: string) => void

  // Cross-composable actions
  closeDesignMode: () => void
  resetStashes: () => void
  designClearSignal: Ref<number>
  rearrangeClearSignal: Ref<number>
  /** Set the toolbar mode (annotate/inspect/handoff/idle/...). Used by
   *  deactivate/hideToolbarTemporarily to fully drop into 'idle' so the
   *  targeting click-shield + cursor override release with the toolbar. */
  setMode: (mode: AgentationMode) => void
}

// Simple URL validation — checks for valid http(s) URL format
export function isValidUrl(url: string): boolean {
  if (!url || !url.trim()) return false
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Recursively pierces shadow DOMs to find the deepest element at a point.
 */
function deepElementFromPoint(x: number, y: number): HTMLElement | null {
  let element = elementsFromPointDeep(x, y).find((el) => !el.closest('[data-agentation-shield]')) ?? null
  if (!element) return null
  while (element?.shadowRoot) {
    const local = toFramePoint(element, x, y)
    const deeper = element.shadowRoot.elementFromPoint(local.x, local.y) as HTMLElement | null
    if (!deeper || deeper === element) break
    element = deeper
  }
  return element
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useOrchestratorActions(deps: OrchestratorDeps) {
  const {
    annotations, pendingAnnotation, settings,
    isActive, isToolbarHiding, isToolbarHidden,
    isDesignMode, blankCanvas, designPlacements, rearrangeState,
    wireframePurpose, currentSessionId,
    endpoint, webhookUrl, copyToClipboard, pathname,
    onAnnotationAdd, onAnnotationDelete, onAnnotationUpdate, onAnnotationsClear,
    onCopy, onSubmit, onCopyRecorded,
    closeDesignMode, resetStashes,
    designClearSignal, rearrangeClearSignal,
    setMode,
  } = deps

  // ─── Animation state ──────────────────────────────────────────────────────
  const animatedMarkers = ref<Set<string>>(new Set())
  const exitingMarkers = ref<Set<string>>(new Set())
  const pendingExiting = ref(false)
  const editExiting = ref(false)
  const editingAnnotation = ref<Annotation | null>(null)
  const editingTargetElement = ref<HTMLElement | null>(null)
  const editingTargetElements = ref<HTMLElement[]>([])
  const deletingMarkerId = ref<string | null>(null)
  const renumberFrom = ref<number | null>(null)
  const hoveredMarkerId = ref<string | null>(null)
  const hoveredTargetElement = ref<HTMLElement | null>(null)
  const hoveredTargetElements = ref<HTMLElement[]>([])
  const isClearing = ref(false)
  const cleared = ref(false)
  const copied = ref(false)
  const sendState = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const showSettings = ref(false)
  const showSettingsVisible = ref(false)
  const settingsPage = ref<'main' | 'automations'>('main')

  // Prevent immediate hover on newly added marker
  let recentlyAddedId: string | null = null

  // ─── Settings exit animation (React lines 637-648) ────────────────────────
  // Handled via watch in Agentation.vue

  // ─── fireWebhook (React 2557-2588) ────────────────────────────────────────

  async function fireWebhook(
    event: string,
    payload: Record<string, unknown>,
    force?: boolean,
  ): Promise<boolean> {
    const targetUrl = settings.value.webhookUrl || webhookUrl
    if (!targetUrl || (!settings.value.webhooksEnabled && !force)) return false

    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event,
          timestamp: Date.now(),
          url: typeof window !== 'undefined' ? window.location.href : undefined,
          ...payload,
        }),
      })
      return response.ok
    } catch (error) {
      console.warn('[Agentation] Webhook failed:', error)
      return false
    }
  }

  // ─── addAnnotation with animation (React 2590-2687) ───────────────────────

  function addAnnotation(comment: string, cssChanges?: Array<{ property: string; value: string }>) {
    if (!pendingAnnotation.value) return

    const pa = pendingAnnotation.value
    const newAnnotation: Annotation = {
      id: Date.now().toString(),
      x: pa.x,
      y: pa.y,
      comment,
      element: pa.element,
      elementPath: pa.elementPath,
      timestamp: Date.now(),
      selectedText: pa.selectedText,
      boundingBox: pa.boundingBox,
      nearbyText: pa.nearbyText,
      cssClasses: pa.cssClasses,
      isMultiSelect: pa.isMultiSelect,
      isFixed: pa.isFixed,
      fullPath: pa.fullPath,
      accessibility: pa.accessibility,
      computedStyles: pa.computedStyles,
      nearbyElements: pa.nearbyElements,
      vueComponents: pa.vueComponents,
      sourceFile: pa.sourceFile,
      elementBoundingBoxes: pa.elementBoundingBoxes,
      cssChanges,
      cssSelector: pa.cssSelector,
      targetElement: pa.targetElement,
      ...(endpoint && currentSessionId.value
        ? {
            sessionId: currentSessionId.value,
            url: typeof window !== 'undefined' ? window.location.href : undefined,
            status: 'pending' as const,
          }
        : {}),
    }

    annotations.value = [...annotations.value, newAnnotation]

    // Prevent immediate hover on newly added marker
    recentlyAddedId = newAnnotation.id
    originalSetTimeout(() => { recentlyAddedId = null }, 300)

    // Mark as animated after animation completes
    originalSetTimeout(() => {
      animatedMarkers.value = new Set([...animatedMarkers.value, newAnnotation.id])
    }, 250)

    onAnnotationAdd?.(newAnnotation)
    fireWebhook('annotation.add', { annotation: newAnnotation })

    // Animate out the pending annotation UI
    pendingExiting.value = true
    originalSetTimeout(() => {
      pendingAnnotation.value = null
      pendingExiting.value = false
    }, 150)

    window.getSelection()?.removeAllRanges()

    // Sync to server (non-blocking, update local ID with server's ID)
    if (endpoint && currentSessionId.value) {
      syncAnnotation(endpoint, currentSessionId.value, newAnnotation)
        .then((serverAnnotation) => {
          if (serverAnnotation.id !== newAnnotation.id) {
            annotations.value = annotations.value.map((a) =>
              a.id === newAnnotation.id ? { ...a, id: serverAnnotation.id } : a,
            )
            const next = new Set(animatedMarkers.value)
            next.delete(newAnnotation.id)
            next.add(serverAnnotation.id)
            animatedMarkers.value = next
          }
        })
        .catch((error) => {
          console.warn('[Agentation] Failed to sync annotation:', error)
        })
    }
  }

  // ─── cancelAnnotation (React 2690-2696) ───────────────────────────────────

  function cancelAnnotation() {
    pendingExiting.value = true
    originalSetTimeout(() => {
      pendingAnnotation.value = null
      pendingExiting.value = false
    }, 150)
  }

  // ─── deleteAnnotation with animation (React 2699-2752) ────────────────────

  function deleteAnnotation(id: string) {
    const deletedIndex = annotations.value.findIndex((a) => a.id === id)
    const deletedAnnotation = annotations.value[deletedIndex]

    // Close edit panel with exit animation if deleting the annotation being edited
    if (editingAnnotation.value?.id === id) {
      editExiting.value = true
      originalSetTimeout(() => {
        editingAnnotation.value = null
        editingTargetElement.value = null
        editingTargetElements.value = []
        editExiting.value = false
      }, 150)
    }

    deletingMarkerId.value = id
    exitingMarkers.value = new Set([...exitingMarkers.value, id])

    if (deletedAnnotation) {
      onAnnotationDelete?.(deletedAnnotation)
      fireWebhook('annotation.delete', { annotation: deletedAnnotation })
    }

    // Sync delete to server
    if (endpoint) {
      deleteAnnotationOnServer(endpoint, id).catch((error) => {
        console.warn('[Agentation] Failed to delete annotation from server:', error)
      })
    }

    // Wait for exit animation then remove
    originalSetTimeout(() => {
      annotations.value = annotations.value.filter((a) => a.id !== id)
      const next = new Set(exitingMarkers.value)
      next.delete(id)
      exitingMarkers.value = next
      deletingMarkerId.value = null

      // Trigger renumber animation for markers after deleted one
      if (deletedIndex < annotations.value.length) {
        renumberFrom.value = deletedIndex
        originalSetTimeout(() => { renumberFrom.value = null }, 200)
      }
    }, 150)
  }

  // ─── updateAnnotation — edit mode submit (React 2816-2854) ────────────────

  function updateAnnotation(newComment: string, cssChanges?: Array<{ property: string; value: string }>) {
    if (!editingAnnotation.value) return

    const updated = {
      ...editingAnnotation.value,
      comment: newComment,
      ...(cssChanges ? { cssChanges } : {}),
    }
    annotations.value = annotations.value.map((a) =>
      a.id === editingAnnotation.value!.id ? updated : a,
    )

    onAnnotationUpdate?.(updated)
    fireWebhook('annotation.update', { annotation: updated })

    if (endpoint) {
      updateAnnotationOnServer(endpoint, editingAnnotation.value.id, { comment: newComment })
        .catch((error) => {
          console.warn('[Agentation] Failed to update annotation on server:', error)
        })
    }

    editExiting.value = true
    originalSetTimeout(() => {
      editingAnnotation.value = null
      editingTargetElement.value = null
      editingTargetElements.value = []
      editExiting.value = false
    }, 150)
  }

  // ─── cancelEditAnnotation (React 2857-2865) ───────────────────────────────

  function cancelEditAnnotation() {
    editExiting.value = true
    originalSetTimeout(() => {
      editingAnnotation.value = null
      editingTargetElement.value = null
      editingTargetElements.value = []
      editExiting.value = false
    }, 150)
  }

  // ─── handleMarkerHover (React 2755-2812) ──────────────────────────────────

  function handleMarkerHover(annotation: Annotation | null) {
    if (!annotation) {
      hoveredMarkerId.value = null
      hoveredTargetElement.value = null
      hoveredTargetElements.value = []
      return
    }

    hoveredMarkerId.value = annotation.id

    // Prefer the stored live targetElement when it's still mounted — this
    // preserves the retargeted ancestor after a breadcrumb chip click. The
    // bbox-center lookup below otherwise resolves to whichever DOM node is
    // deepest at the rect's center, which is typically the inner click
    // target (the descendant), NOT the retargeted ancestor.
    if (
      !annotation.elementBoundingBoxes?.length &&
      annotation.targetElement?.nodeType === 1 &&
      isInPage(annotation.targetElement)
    ) {
      hoveredTargetElement.value = annotation.targetElement
      hoveredTargetElements.value = []
      return
    }

    if (annotation.elementBoundingBoxes?.length) {
      const elements: HTMLElement[] = []
      for (const bb of annotation.elementBoundingBoxes) {
        const centerX = bb.x + bb.width / 2
        const centerY = bb.y + bb.height / 2 - window.scrollY
        const allEls = elementsFromPointDeep(centerX, centerY)
        const el = allEls.find(
          (e) => !e.closest('[data-annotation-marker]') && !e.closest('[data-agentation-root]'),
        ) as HTMLElement | undefined
        if (el) elements.push(el)
      }
      hoveredTargetElements.value = elements
      hoveredTargetElement.value = null
    } else if (annotation.boundingBox) {
      const bb = annotation.boundingBox
      const centerX = bb.x + bb.width / 2
      const centerY = annotation.isFixed
        ? bb.y + bb.height / 2
        : bb.y + bb.height / 2 - window.scrollY
      const el = deepElementFromPoint(centerX, centerY)

      if (el) {
        const elRect = getTopRect(el)
        const widthRatio = elRect.width / bb.width
        const heightRatio = elRect.height / bb.height
        hoveredTargetElement.value = (widthRatio < 0.5 || heightRatio < 0.5) ? null : el
      } else {
        hoveredTargetElement.value = null
      }
      hoveredTargetElements.value = []
    } else {
      hoveredTargetElement.value = null
      hoveredTargetElements.value = []
    }
  }

  // ─── startEditAnnotation (React 1878-1924) ────────────────────────────────

  function startEditAnnotation(annotation: Annotation) {
    editingAnnotation.value = annotation
    hoveredMarkerId.value = null
    hoveredTargetElement.value = null
    hoveredTargetElements.value = []

    if (annotation.elementBoundingBoxes?.length) {
      const elements: HTMLElement[] = []
      for (const bb of annotation.elementBoundingBoxes) {
        const centerX = bb.x + bb.width / 2
        const centerY = bb.y + bb.height / 2 - window.scrollY
        const el = deepElementFromPoint(centerX, centerY)
        if (el) elements.push(el)
      }
      editingTargetElements.value = elements
      editingTargetElement.value = null
    } else if (annotation.boundingBox) {
      const bb = annotation.boundingBox
      const centerX = bb.x + bb.width / 2
      const centerY = annotation.isFixed
        ? bb.y + bb.height / 2
        : bb.y + bb.height / 2 - window.scrollY
      const el = deepElementFromPoint(centerX, centerY)

      if (el) {
        const elRect = getTopRect(el)
        const widthRatio = elRect.width / bb.width
        const heightRatio = elRect.height / bb.height
        editingTargetElement.value = (widthRatio < 0.5 || heightRatio < 0.5) ? null : el
      } else {
        editingTargetElement.value = null
      }
      editingTargetElements.value = []
    } else {
      editingTargetElement.value = null
      editingTargetElements.value = []
    }

    // Fallback: resolve element via stored CSS selector when bounding box fails
    if (!editingTargetElement.value && !editingTargetElements.value.length && annotation.cssSelector) {
      try {
        const el = querySelectorDeep(annotation.cssSelector)
        if (el && isInPage(el)) {
          editingTargetElement.value = el
        }
      } catch { /* invalid selector — ignore */ }
    }
  }

  // ─── deactivate (React 1629-1640) ─────────────────────────────────────────

  function deactivate() {
    if (isDesignMode.value) {
      closeDesignMode()
    }
    // setMode('idle') flips isActive=false AND mode='idle'. The mode reset is
    // critical: without it, every exit path (X button, Esc, anything that
    // calls deactivate) left mode at whatever it was — 'inspect', 'handoff',
    // or even 'annotate' — which kept isElementTargetingMode true. That in
    // turn kept the page-blocking click-shield mounted and the targeting
    // cursor override engaged, making the page unusable until the user
    // re-activated the toolbar and explicitly switched modes.
    setMode('idle')
  }

  // ─── hideToolbarTemporarily (React 1131-1141) ─────────────────────────────

  function hideToolbarTemporarily() {
    if (isToolbarHiding.value) return
    isToolbarHiding.value = true
    showSettings.value = false
    // Same as deactivate — go fully to 'idle' so targeting state drops with
    // the toolbar. The hide animation runs over the 400ms timeout below.
    setMode('idle')
    originalSetTimeout(() => {
      saveToolbarHidden(true)
      isToolbarHidden.value = true
      isToolbarHiding.value = false
    }, 400)
  }

  // ─── clearAll (React 2868-2941) ───────────────────────────────────────────

  function clearAll() {
    const count = annotations.value.length
    const hasDesign = designPlacements.value.length > 0 || !!rearrangeState.value
    if (count === 0 && !hasDesign) return

    onAnnotationsClear?.(annotations.value)
    fireWebhook('annotations.clear', { annotations: annotations.value })

    // Sync deletions to server
    if (endpoint) {
      Promise.all(
        annotations.value.map((a) =>
          deleteAnnotationOnServer(endpoint, a.id).catch((error) => {
            console.warn('[Agentation] Failed to delete annotation from server:', error)
          }),
        ),
      )
    }

    isClearing.value = true
    cleared.value = true

    // Animate out design placements and rearrange sections, then clear
    if (designPlacements.value.length > 0 || rearrangeState.value) {
      designClearSignal.value += 1
      rearrangeClearSignal.value += 1
      originalSetTimeout(() => {
        designPlacements.value = []
        rearrangeState.value = null
      }, 200)
    }
    if (blankCanvas.value) blankCanvas.value = false
    if (wireframePurpose.value) wireframePurpose.value = ''
    resetStashes()
    clearWireframeState(pathname)

    const totalAnimationTime = count * 30 + 200
    originalSetTimeout(() => {
      annotations.value = []
      animatedMarkers.value = new Set()
      localStorage.removeItem(getStorageKey(pathname))
      isClearing.value = false
    }, totalAnimationTime)

    originalSetTimeout(() => { cleared.value = false }, 1500)
  }

  // ─── copyOutput (React 2944-3142) ─────────────────────────────────────────

  async function copyOutput() {
    const displayUrl = typeof window !== 'undefined'
      ? window.location.pathname + window.location.search + window.location.hash
      : pathname
    const wireframeOnly = isDesignMode.value && blankCanvas.value

    let output: string
    if (wireframeOnly) {
      if (designPlacements.value.length === 0 && !rearrangeState.value && !wireframePurpose.value) return
      output = ''
    } else {
      output = generateOutput(
        annotations.value,
        displayUrl,
        settings.value.outputDetail,
      )
      if (!output && designPlacements.value.length === 0 && !rearrangeState.value) return
      if (!output) output = `## Page Feedback: ${displayUrl}\n`
    }

    // Append design layout section if there are placements
    if (designPlacements.value.length > 0 || (wireframeOnly && wireframePurpose.value)) {
      output += '\n' + generateDesignOutput(designPlacements.value, {
        width: window.innerWidth,
        height: window.innerHeight,
      }, { blankCanvas: blankCanvas.value, wireframePurpose: wireframePurpose.value || undefined }, settings.value.outputDetail)
    }

    // Append rearrange section
    if (rearrangeState.value) {
      const rearrangeOutput = generateRearrangeOutput(rearrangeState.value, settings.value.outputDetail, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      if (rearrangeOutput) output += '\n' + rearrangeOutput
    }

    if (copyToClipboard) {
      try {
        await navigator.clipboard.writeText(output)
      } catch {
        // Clipboard may fail — continue anyway
      }
    }

    onCopy?.(output)
    onCopyRecorded?.(output)

    copied.value = true
    originalSetTimeout(() => { copied.value = false }, 2000)

    if (settings.value.autoClearAfterCopy) {
      originalSetTimeout(() => clearAll(), 500)
    }
  }

  // ─── sendToWebhook (React 3145-3214) ──────────────────────────────────────

  async function sendToWebhook() {
    const displayUrl = typeof window !== 'undefined'
      ? window.location.pathname + window.location.search + window.location.hash
      : pathname
    let output = generateOutput(
      annotations.value,
      displayUrl,
      settings.value.outputDetail,
    )
    if (!output && designPlacements.value.length === 0 && !rearrangeState.value) return
    if (!output) output = `## Page Feedback: ${displayUrl}\n`

    // Append design layout section
    if (designPlacements.value.length > 0) {
      output += '\n' + generateDesignOutput(designPlacements.value, {
        width: window.innerWidth,
        height: window.innerHeight,
      }, { blankCanvas: blankCanvas.value, wireframePurpose: wireframePurpose.value || undefined }, settings.value.outputDetail)
    }

    // Append rearrange section
    if (rearrangeState.value) {
      const rearrangeOutput = generateRearrangeOutput(rearrangeState.value, settings.value.outputDetail, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      if (rearrangeOutput) output += '\n' + rearrangeOutput
    }

    onSubmit?.(output, annotations.value)

    sendState.value = 'sending'
    await new Promise((resolve) => originalSetTimeout(resolve, 150))

    const success = await fireWebhook('submit', { output, annotations: annotations.value }, true)
    sendState.value = success ? 'sent' : 'failed'
    originalSetTimeout(() => { sendState.value = 'idle' }, 2500)

    if (success && settings.value.autoClearAfterCopy) {
      originalSetTimeout(() => clearAll(), 500)
    }
  }

  // ─── isRecentlyAdded check ────────────────────────────────────────────────

  function isRecentlyAdded(id: string): boolean {
    return recentlyAddedId === id
  }

  return {
    // Animation state
    animatedMarkers,
    exitingMarkers,
    pendingExiting,
    editExiting,
    editingAnnotation,
    editingTargetElement,
    editingTargetElements,
    deletingMarkerId,
    renumberFrom,
    hoveredMarkerId,
    hoveredTargetElement,
    hoveredTargetElements,
    isClearing,
    cleared,
    copied,
    sendState,
    showSettings,
    showSettingsVisible,
    settingsPage,
    // Actions
    addAnnotation,
    cancelAnnotation,
    deleteAnnotation,
    updateAnnotation,
    cancelEditAnnotation,
    handleMarkerHover,
    startEditAnnotation,
    deactivate,
    hideToolbarTemporarily,
    clearAll,
    copyOutput,
    sendToWebhook,
    fireWebhook,
    isRecentlyAdded,
  }
}
