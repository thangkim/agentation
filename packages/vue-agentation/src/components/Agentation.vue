<script setup lang="ts">
/**
 * Agentation — Main orchestrator component
 *
 * Wires all composables, passes state to child components, connects event
 * handlers. Renders toolbar, overlay, design-mode, rearrange, and draw canvas
 * via Teleport to document.body.
 *
 * Ported line-by-line from React source: page-toolbar-css/index.tsx (4,709 lines).
 */
import {
  provide, onMounted, onUnmounted, ref, computed, watch,
} from 'vue'
import type { Ref } from 'vue'
import type { Annotation } from '../types'
import type { AgentationInspector } from '../extension-api'
import { AGENTATION_KEY } from '../extension-api'
import type { VueComponentMode } from '../utils/generate-output'
import { OUTPUT_TO_VUE_MODE } from '../utils/generate-output'
import { unfreeze as unfreezeAll, originalSetTimeout } from '../utils/freeze-animations'
import { identifyElement, getNearbyText, getElementClasses } from '../utils/element-identification'
import { installDiagnostic } from '../utils/vue-detection'

// Composables
import { useToolbarState, type ToolbarSettings, COLOR_OPTIONS } from '../composables/use-toolbar-state'
import { useAnnotations } from '../composables/use-annotations'
import { useAnimationPause } from '../composables/use-animation-pause'
import { useMarkerAnimations } from '../composables/use-marker-animations'
import { useToolbarDrag } from '../composables/use-toolbar-drag'
import { useServerSync } from '../composables/use-server-sync'
import { useKeyboardShortcuts } from '../composables/use-keyboard-shortcuts'
import { useDesignMode } from '../composables/use-design-mode'
import { useDrawMode } from '../composables/use-draw-mode'
import { useScrollTracking } from '../composables/use-scroll-tracking'
import { useCursorOverride } from '../composables/use-cursor-override'
import { useOrchestratorActions, isValidUrl } from '../composables/use-orchestrator-actions'
import type { PendingAnnotation } from '../composables/use-annotations'
import type { HoverInfo } from '../composables/use-overlay-interaction'
import { useModifierTracking } from '../composables/use-modifier-tracking'
import { useShadowAnnotationSync } from '../composables/use-shadow-annotation-sync'
import { useRearrangeDomTransforms } from '../composables/use-rearrange-dom-transforms'

// Child components
import AgentationToolbar from './AgentationToolbar.vue'
import AgentationOverlay from './AgentationOverlay.vue'
import DesignMode from './DesignMode.vue'
import RearrangeOverlay from './RearrangeOverlay.vue'
import DrawCanvas from './DrawCanvas.vue'

// ─── Props ────────────────────────────────────────────────────────────────────

export type DemoAnnotation = {
  selector: string
  comment: string
  selectedText?: string
}

export interface AgentationProps {
  copyToClipboard?: boolean
  endpoint?: string
  sessionId?: string
  webhookUrl?: string
  class?: string
  inspectors?: AgentationInspector[]
  /** Demo annotations — auto-created on specified CSS selectors */
  demoAnnotations?: DemoAnnotation[]
  /** Delay before demo mode starts (ms) */
  demoDelay?: number
  /** Enable demo mode */
  enableDemoMode?: boolean
}

const props = withDefaults(defineProps<AgentationProps>(), {
  copyToClipboard: true,
  demoDelay: 1000,
  enableDemoMode: false,
})

const emit = defineEmits<{
  'annotation-add': [annotation: Annotation]
  'annotation-delete': [annotation: Annotation]
  'annotation-update': [annotation: Annotation]
  'annotations-clear': [annotations: Annotation[]]
  'copy': [markdown: string]
  'submit': [output: string, annotations: Annotation[]]
  'session-created': [sessionId: string]
}>()

// ─── Module-level flag (prevents re-animating on SPA navigation) ─────────────

let hasPlayedEntranceAnimation = false

// ─── Core composables ────────────────────────────────────────────────────────

const toolbar = useToolbarState()
const {
  isActive, mode, isToolbarHidden, isToolbarHiding,
  settings, isDarkMode, accentColor,
  setMode, toggleActive, updateSettings,
} = toolbar

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'

const annotationStore = useAnnotations({
  pathname,
  endpoint: props.endpoint,
  sessionId: props.sessionId,
  onAnnotationAdd: (a) => emit('annotation-add', a),
  onAnnotationDelete: (a) => emit('annotation-delete', a),
  onAnnotationUpdate: (a) => emit('annotation-update', a),
  onAnnotationsClear: (list) => emit('annotations-clear', list),
})
const { annotations, pendingAnnotation } = annotationStore

const { isFrozen, toggleFreeze, setFrozen } = useAnimationPause()
const markers = useMarkerAnimations()
const { scrollY, isScrolling } = useScrollTracking()

// Toolbar dragging
const drag = useToolbarDrag({ isActive })

// Design mode
const design = useDesignMode({ pathname, isActive })

// Draw mode
const draw = useDrawMode()

// Mounted flag for server sync
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
  installDiagnostic()
})

// Server sync
const serverSync = useServerSync({
  endpoint: props.endpoint,
  initialSessionId: props.sessionId,
  pathname,
  mounted,
  onAnnotationsReplace: (list) => { annotationStore.replaceAnnotations(list) },
  onAnnotationRemove: (id) => { annotationStore.deleteAnnotation(id) },
  onSessionCreated: (id) => {
    annotationStore.setSessionId(id)
    emit('session-created', id)
  },
})

// Custom cursor
useCursorOverride(isActive)

// Rearrange DOM transforms (React 1510-1613) — elevate captured elements
useRearrangeDomTransforms({
  rearrangeState: design.rearrangeState,
  isDesignMode: design.isDesignMode,
  designOverlayExiting: design.designOverlayExiting,
  isActive,
})

// Shadow annotation sync (React 1339-1508) — syncs placements/rearrange to server
useShadowAnnotationSync({
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  endpoint: props.endpoint,
  currentSessionId: serverSync.currentSessionId,
  pathname,
})

// ─── Orchestrator actions ────────────────────────────────────────────────────

const actions = useOrchestratorActions({
  annotations,
  pendingAnnotation,
  settings,
  isActive,
  isToolbarHiding,
  isToolbarHidden,
  isDesignMode: design.isDesignMode,
  blankCanvas: design.blankCanvas,
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  wireframePurpose: design.wireframePurpose,
  drawStrokes: draw.drawStrokes,
  drawCanvasRef: draw.drawCanvasRef,
  currentSessionId: serverSync.currentSessionId,
  endpoint: props.endpoint,
  webhookUrl: props.webhookUrl,
  copyToClipboard: props.copyToClipboard,
  pathname,
  onAnnotationAdd: (a) => emit('annotation-add', a),
  onAnnotationDelete: (a) => emit('annotation-delete', a),
  onAnnotationUpdate: (a) => emit('annotation-update', a),
  onAnnotationsClear: (list) => emit('annotations-clear', list),
  onCopy: (md) => emit('copy', md),
  onSubmit: (output, list) => emit('submit', output, list),
  closeDesignMode: design.closeDesignMode,
  clearStrokes: draw.clearStrokes,
  designClearSignal: design.designClearSignal,
  rearrangeClearSignal: design.rearrangeClearSignal,
})

// ─── Derived state ───────────────────────────────────────────────────────────

const effectiveVueMode = computed<VueComponentMode>(() => {
  return settings.value.vueEnabled
    ? OUTPUT_TO_VUE_MODE[settings.value.outputDetail]
    : 'off'
})

const showMarkers = ref(true)
const showEntranceAnimation = ref(false)
const overlayRef = ref<{
  createMultiSelectPendingAnnotation: () => void
  clearPendingMultiSelect: () => void
} | null>(null)

// Unified marker visibility (React lines 652-678)
const shouldShowMarkers = computed(() => isActive.value && showMarkers.value && !design.isDesignMode.value)

watch(shouldShowMarkers, (show) => {
  if (show) {
    markers.showMarkers(annotations.value.map(a => a.id))
  } else {
    markers.hideMarkers()
  }
})

// Settings exit animation (React 637-648)
watch(() => actions.showSettings.value, (visible) => {
  if (visible) {
    actions.showSettingsVisible.value = true
  } else {
    actions.settingsPage.value = 'main'
    originalSetTimeout(() => { actions.showSettingsVisible.value = false }, 0)
  }
})

// Entrance animation (React 687-693)
onMounted(() => {
  if (!hasPlayedEntranceAnimation) {
    showEntranceAnimation.value = true
    hasPlayedEntranceAnimation = true
    originalSetTimeout(() => { showEntranceAnimation.value = false }, 750)
  }
})

// Demo mode (React 1144-1195)
onMounted(() => {
  if (!props.enableDemoMode || !props.demoAnnotations?.length) return
  if (annotations.value.length > 0) return

  const timeoutIds: ReturnType<typeof originalSetTimeout>[] = []

  timeoutIds.push(originalSetTimeout(() => { isActive.value = true }, props.demoDelay - 200))

  props.demoAnnotations.forEach((demo, index) => {
    const delay = props.demoDelay + index * 300
    timeoutIds.push(originalSetTimeout(() => {
      const element = document.querySelector(demo.selector) as HTMLElement
      if (!element) return
      const rect = element.getBoundingClientRect()
      const { name, path } = identifyElement(element)
      const newAnnotation: Annotation = {
        id: `demo-${Date.now()}-${index}`,
        x: ((rect.left + rect.width / 2) / window.innerWidth) * 100,
        y: rect.top + rect.height / 2 + window.scrollY,
        comment: demo.comment,
        element: name,
        elementPath: path,
        timestamp: Date.now(),
        selectedText: demo.selectedText,
        boundingBox: { x: rect.left, y: rect.top + window.scrollY, width: rect.width, height: rect.height },
        nearbyText: getNearbyText(element),
        cssClasses: getElementClasses(element),
      }
      annotations.value = [...annotations.value, newAnnotation]
    }, delay))
  })

  onUnmounted(() => { timeoutIds.forEach(clearTimeout) })
})

// Reset state when deactivating (React 1770-1784)
watch(isActive, (active) => {
  if (!active) {
    pendingAnnotation.value = null
    actions.editingAnnotation.value = null
    actions.editingTargetElement.value = null
    actions.editingTargetElements.value = []
    actions.showSettings.value = false
    pendingMultiSelectCount.value = 0
    if (isFrozen.value) setFrozen(false)
  }
})

// Unmount safety — unfreeze the page
onUnmounted(() => { unfreezeAll() })

// ─── Keyboard shortcuts ──────────────────────────────────────────────────────

const pendingMultiSelectCount = ref(0)
const hasValidWebhookComputed = computed(() =>
  isValidUrl(settings.value.webhookUrl) || isValidUrl(props.webhookUrl || ''),
)

useKeyboardShortcuts({
  isActive,
  isDrawMode: draw.isDrawMode,
  isDesignMode: design.isDesignMode,
  showSettings: actions.showSettings,
  pendingAnnotation,
  pendingMultiSelectCount,
  activeDesignComponent: design.activeDesignComponent,
  lastDeletedAnnotation: annotationStore.lastDeletedAnnotation,
  annotationCount: computed(() => annotations.value.length),
  designPlacementCount: computed(() => design.designPlacements.value.length),
  hasRearrangeState: computed(() => !!design.rearrangeState.value),
  sendState: actions.sendState,
  hasValidWebhook: hasValidWebhookComputed,
  deactivate: actions.deactivate,
  setIsActive: (val: boolean) => { isActive.value = val },
  setIsDrawMode: (val: boolean) => { draw.isDrawMode.value = val },
  toggleDesignMode: design.toggleDesignMode,
  closeDesignMode: design.closeDesignMode,
  clearActiveDesignComponent: () => { design.activeDesignComponent.value = null },
  setShowSettings: (val: boolean) => { actions.showSettings.value = val },
  clearPendingMultiSelect: () => {
    overlayRef.value?.clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
  undoLastDelete: annotationStore.undoLastDelete,
  toggleFreeze,
  toggleMarkers: () => { showMarkers.value = !showMarkers.value },
  copyOutput: actions.copyOutput,
  clearAll: actions.clearAll,
  sendToWebhook: actions.sendToWebhook,
  cancelAnnotation: actions.cancelAnnotation,
})

// ─── Modifiers tracking for cmd+shift multi-select (React 2080-2123) ─────────

useModifierTracking({
  isActive,
  pendingMultiSelectCount,
  onModifiersReleased: () => {
    overlayRef.value?.createMultiSelectPendingAnnotation()
    pendingMultiSelectCount.value = 0
  },
  clearPendingMultiSelect: () => {
    overlayRef.value?.clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
})

// ─── Overlay event handlers ──────────────────────────────────────────────────

const hoverInfo = ref<HoverInfo | null>(null)
const hoverPosition = ref({ x: 0, y: 0 })

function handleOverlayHover(info: HoverInfo | null) {
  hoverInfo.value = info
}

function handleOverlayHoverPosition(pos: { x: number; y: number }) {
  hoverPosition.value = pos
}

function handleOverlayClickElement(pending: PendingAnnotation) {
  annotationStore.setPendingAnnotation(pending)
}

function handlePendingMultiSelectCountChange(count: number) {
  pendingMultiSelectCount.value = count
}

function handleMarkerHoverFromOverlay(annotation: Annotation | null) {
  if (annotation && !actions.isRecentlyAdded(annotation.id)) {
    actions.handleMarkerHover(annotation)
  } else {
    actions.handleMarkerHover(null)
  }
}

function handleMarkerClick(annotation: Annotation) {
  if (settings.value.markerClickBehavior === 'delete') {
    actions.deleteAnnotation(annotation.id)
  } else {
    actions.startEditAnnotation(annotation)
  }
}

// ─── Toolbar event handlers ──────────────────────────────────────────────────

function handleToolbarToggleDesignMode() {
  if (draw.isDrawMode.value) draw.isDrawMode.value = false
  if (actions.showSettings.value) actions.showSettings.value = false
  if (pendingAnnotation.value) actions.cancelAnnotation()
  design.toggleDesignMode()
}

function handleToolbarToggleDrawMode() {
  if (design.isDesignMode.value) design.closeDesignMode()
  draw.isDrawMode.value = !draw.isDrawMode.value
}

// ─── Cross-overlay drag coordination (React 4062-4171) ───────────────────────

const designSelectedIds = ref<Set<string>>(new Set())
const rearrangeSelectedIds = ref<Set<string>>(new Set())
let crossDragStart: Map<string, { x: number; y: number }> | null = null

function handleDesignSelectionChange(ids: Set<string>, isShift: boolean) {
  designSelectedIds.value = ids
  if (!isShift) {
    rearrangeSelectedIds.value = new Set()
    design.rearrangeDeselectSignal.value += 1
  }
}

function handleDesignDragMove(dx: number, dy: number) {
  const selIds = rearrangeSelectedIds.value
  if (!selIds.size || !design.rearrangeState.value) return
  if (!crossDragStart) {
    crossDragStart = new Map()
    for (const s of design.rearrangeState.value.sections) {
      if (selIds.has(s.id)) crossDragStart.set(s.id, { x: s.currentRect.x, y: s.currentRect.y })
    }
  }
  for (const s of design.rearrangeState.value.sections) {
    if (!selIds.has(s.id)) continue
    const outlineEl = document.querySelector(`[data-rearrange-section="${s.id}"]`) as HTMLElement | null
    if (outlineEl) outlineEl.style.transform = `translate(${dx}px, ${dy}px)`
  }
}

function handleDesignDragEnd(dx: number, dy: number, committed: boolean) {
  const selIds = rearrangeSelectedIds.value
  const starts = crossDragStart
  crossDragStart = null
  if (!selIds.size || !design.rearrangeState.value || !starts) return
  for (const id of selIds) {
    const el = document.querySelector(`[data-rearrange-section="${id}"]`) as HTMLElement | null
    if (el) el.style.transform = ''
  }
  if (committed) {
    design.rearrangeState.value = {
      ...design.rearrangeState.value,
      sections: design.rearrangeState.value.sections.map(s => {
        const start = starts.get(s.id)
        if (!start) return s
        return { ...s, currentRect: { ...s.currentRect, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) } }
      }),
    }
  }
}

function handleRearrangeSelectionChange(ids: Set<string>, isShift: boolean) {
  rearrangeSelectedIds.value = ids
  if (!isShift) {
    designSelectedIds.value = new Set()
    design.designDeselectSignal.value += 1
  }
}

function handleRearrangeDragMove(dx: number, dy: number) {
  const selIds = designSelectedIds.value
  if (!selIds.size) return
  if (!crossDragStart) {
    crossDragStart = new Map()
    for (const p of design.designPlacements.value) {
      if (selIds.has(p.id)) crossDragStart.set(p.id, { x: p.x, y: p.y })
    }
  }
  for (const id of selIds) {
    const el = document.querySelector(`[data-design-placement="${id}"]`) as HTMLElement | null
    if (el) el.style.transform = `translate(${dx}px, ${dy}px)`
  }
}

function handleRearrangeDragEnd(dx: number, dy: number, committed: boolean) {
  const selIds = designSelectedIds.value
  const starts = crossDragStart
  crossDragStart = null
  if (!selIds.size || !starts) return
  for (const id of selIds) {
    const el = document.querySelector(`[data-design-placement="${id}"]`) as HTMLElement | null
    if (el) el.style.transform = ''
  }
  if (committed) {
    design.designPlacements.value = design.designPlacements.value.map(p => {
      const start = starts.get(p.id)
      if (!start) return p
      return { ...p, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) }
    })
  }
}

// ─── Provide state to children ───────────────────────────────────────────────

provide(AGENTATION_KEY, {
  mode,
  isActive,
  annotations,
  settings,
  isDarkMode,
  isFrozen,
  effectiveVueMode,
  colorOptions: COLOR_OPTIONS,
  inspectors: props.inspectors,
})

// ─── Portal event blocking (React 355-367) ──────────────────────────────────

const portalRef = ref<HTMLDivElement | null>(null)

onMounted(() => {
  const stop = (e: Event) => {
    if (portalRef.value?.contains(e.target as Node)) {
      e.stopPropagation()
    }
  }
  const events = ['mousedown', 'click', 'pointerdown'] as const
  events.forEach(evt => document.body.addEventListener(evt, stop))
  onUnmounted(() => {
    events.forEach(evt => document.body.removeEventListener(evt, stop))
  })
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="portalRef"
      style="display: contents"
      data-agentation-root
      :data-agentation-theme="isDarkMode ? 'dark' : 'light'"
      :data-agentation-accent="settings.annotationColorId"
    >
      <!-- Toolbar pill -->
      <AgentationToolbar
        :is-active="isActive"
        :annotations="annotations"
        :is-frozen="isFrozen"
        :show-markers="showMarkers"
        :is-design-mode="design.isDesignMode.value"
        :is-draw-mode="draw.isDrawMode.value"
        :show-settings="actions.showSettings.value"
        :is-dark-mode="isDarkMode"
        :toolbar-position="drag.toolbarPosition.value"
        :is-dragging="drag.isDragging.value"
        :settings="settings"
        :copied="actions.copied.value"
        :send-state="actions.sendState.value"
        :show-entrance-animation="showEntranceAnimation"
        :is-toolbar-hidden="isToolbarHidden"
        :is-toolbar-hiding="isToolbarHiding"
        :connection-status="serverSync.connectionStatus.value"
        :endpoint="props.endpoint"
        @toggle-active="toggleActive"
        @toggle-freeze="toggleFreeze"
        @toggle-markers="showMarkers = !showMarkers"
        @toggle-design-mode="handleToolbarToggleDesignMode"
        @toggle-draw-mode="handleToolbarToggleDrawMode"
        @toggle-settings="actions.showSettings.value = !actions.showSettings.value"
        @copy="actions.copyOutput"
        @send="actions.sendToWebhook"
        @clear="actions.clearAll"
        @close="actions.deactivate"
        @drag-start="(e: MouseEvent | TouchEvent) => drag.handleToolbarMouseDown(e as MouseEvent)"
        @settings-change="updateSettings"
        @toggle-theme="isDarkMode = !isDarkMode"
        :settings-page="actions.settingsPage.value"
        @hide-toolbar="actions.hideToolbarTemporarily"
        @settings-page-change="(page: 'main' | 'automations') => { actions.settingsPage.value = page }"
      />

      <!-- Overlay (hover, click, drag, markers, popups) -->
      <AgentationOverlay
        ref="overlayRef"
        :is-active="isActive"
        :annotations="annotations"
        :hover-info="hoverInfo"
        :hover-position="hoverPosition"
        :pending-annotation="pendingAnnotation"
        :pending-exiting="actions.pendingExiting.value"
        :editing-annotation="actions.editingAnnotation.value"
        :edit-exiting="actions.editExiting.value"
        :markers-visible="markers.markersVisible.value"
        :markers-exiting="markers.markersExiting.value"
        :is-dark-mode="isDarkMode"
        :show-markers="showMarkers"
        :scroll-y="scrollY"
        :settings="settings"
        :is-frozen="isFrozen"
        :is-design-mode="design.isDesignMode.value"
        :is-draw-mode="draw.isDrawMode.value"
        :block-interactions="settings.blockInteractions"
        :exiting-marker-ids="actions.exitingMarkers.value"
        :animated-markers="actions.animatedMarkers.value"
        :deleting-marker-id="actions.deletingMarkerId.value"
        :hovered-marker-id="actions.hoveredMarkerId.value"
        :hovered-target-element="actions.hoveredTargetElement.value"
        :hovered-target-elements="actions.hoveredTargetElements.value"
        :editing-target-element="actions.editingTargetElement.value"
        :editing-target-elements="actions.editingTargetElements.value"
        :renumber-from="actions.renumberFrom.value"
        :is-editing-any="!!actions.editingAnnotation.value"
        :is-clearing="actions.isClearing.value"
        @hover="handleOverlayHover"
        @hover-position="handleOverlayHoverPosition"
        @click-element="handleOverlayClickElement"
        @cancel-annotation="actions.cancelAnnotation"
        @submit-annotation="actions.addAnnotation"
        @edit-annotation="actions.updateAnnotation"
        @delete-annotation="() => actions.editingAnnotation.value && actions.deleteAnnotation(actions.editingAnnotation.value.id)"
        @marker-hover="handleMarkerHoverFromOverlay"
        @marker-click="handleMarkerClick"
        @pending-multi-select-count-change="handlePendingMultiSelectCountChange"
      />

      <!-- Layout mode overlay (React 4048-4114) -->
      <DesignMode
        v-if="design.isDesignMode.value || design.designOverlayExiting.value"
        :placements="design.designPlacements.value"
        :active-component="design.designOverlayExiting.value ? null : design.activeDesignComponent.value"
        :is-dark-mode="isDarkMode"
        :exiting="design.designOverlayExiting.value"
        :passthrough="!design.activeDesignComponent.value"
        :extra-snap-rects="design.rearrangeState.value?.sections.map(s => s.currentRect)"
        :deselect-signal="design.designDeselectSignal.value"
        :clear-signal="design.designClearSignal.value"
        :wireframe="design.blankCanvas.value"
        @update:placements="(p) => { design.designPlacements.value = p }"
        @update:active-component="(t) => { design.activeDesignComponent.value = t }"
        @interaction-change="() => {}"
        @selection-change="handleDesignSelectionChange"
        @drag-move="handleDesignDragMove"
        @drag-end="handleDesignDragEnd"
      />

      <!-- Rearrange overlay (React 4118-4173) — alongside design overlay -->
      <RearrangeOverlay
        v-if="(design.isDesignMode.value || design.designOverlayExiting.value) && design.rearrangeState.value"
        :rearrange-state="design.rearrangeState.value"
        :is-dark-mode="isDarkMode"
        :exiting="design.designOverlayExiting.value"
        :blank-canvas="design.blankCanvas.value"
        :extra-snap-rects="design.designPlacements.value.map(p => ({ x: p.x, y: p.y, width: p.width, height: p.height }))"
        :deselect-signal="design.rearrangeDeselectSignal.value"
        :clear-signal="design.rearrangeClearSignal.value"
        @change="(state) => { design.rearrangeState.value = state }"
        @selection-change="handleRearrangeSelectionChange"
        @drag-move="handleRearrangeDragMove"
        @drag-end="handleRearrangeDragEnd"
      />

      <!-- Draw canvas (React 4176-4181) -->
      <DrawCanvas
        v-if="isActive"
        :is-draw-mode="draw.isDrawMode.value"
        :stroke-color="accentColor.srgb"
        :canvas-ref="draw.drawCanvasRef"
        :on-stroke-start="draw.startStroke"
        :on-stroke-continue="draw.continueStroke"
        :on-stroke-end="draw.endStroke"
        :on-redraw="draw.redrawCanvas"
      />

      <!-- Extension point: control panel slot -->
      <slot
        name="control-panel"
        :mode="mode"
        :annotations="annotations"
        :settings="settings"
      />
    </div>
  </Teleport>
</template>
