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
import { useAnnotationHistory } from '../composables/use-annotation-history'
import { useEventIsolation } from '../composables/use-event-isolation'
import { useMeasurementMode } from '../measurement'
import MeasurementOverlay from '../measurement/components/MeasurementOverlay.vue'
import type { PendingAnnotation } from '../composables/use-annotations'
import type { HoverInfo } from '../composables/use-overlay-interaction'
import { useModifierTracking } from '../composables/use-modifier-tracking'
import { useShadowAnnotationSync } from '../composables/use-shadow-annotation-sync'
import { useRearrangeDomTransforms } from '../composables/use-rearrange-dom-transforms'

// Child components
import AgentationToolbar from './AgentationToolbar.vue'
import AnnotationMarker from './AnnotationMarker.vue'
import AnnotationPopup from './AnnotationPopup.vue'
import DesignMode from './DesignMode.vue'
import DesignPalette from './DesignPalette.vue'
import RearrangeOverlay from './RearrangeOverlay.vue'
import DrawCanvas from './DrawCanvas.vue'
import { detectPageSections } from '../utils/design-mode-section-detection'
import { clearWireframeState } from '../utils/storage'
import { DEFAULT_SIZES, type DesignPlacement as DesignPlacementType } from '../utils/design-mode-types'
import designStyles from '../styles/design-mode.module.scss'
import toolbarStyles from '../styles/toolbar.module.scss'
import { useOverlayInteraction } from '../composables/use-overlay-interaction'
import { parseComputedStylesString } from '../utils/element-identification'
import { VERSION } from '../index'
import type { CSSProperties } from 'vue'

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
  /** CSS changes from control panel for the inspected element */
  cssChanges?: Array<{ property: string; value: string }>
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

/** Revert inline CSS changes applied by inspect panel for given annotations */
function revertCssChanges(list: Annotation[]) {
  for (const a of list) {
    if (!a.cssChanges?.length || !a.cssSelector) continue
    try {
      const el = document.querySelector(a.cssSelector) as HTMLElement | null
      if (!el) continue
      for (const change of a.cssChanges) el.style.removeProperty(change.property)
    } catch { /* invalid selector */ }
  }
}

const annotationStore = useAnnotations({
  pathname,
  endpoint: props.endpoint,
  sessionId: props.sessionId,
  onAnnotationAdd: (a) => emit('annotation-add', a),
  onAnnotationDelete: (a) => emit('annotation-delete', a),
  onAnnotationUpdate: (a) => emit('annotation-update', a),
  onAnnotationsClear: (list) => { revertCssChanges(list); emit('annotations-clear', list) },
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

// Annotation history
const annotationHistory = useAnnotationHistory()

// Measurement mode (Phase 5-6)
const isMeasurementMode = computed(() => mode.value === 'measurement')

// Event isolation — prevents HDS floating-ui from closing during overlay modes
useEventIsolation({
  isActive,
  isDesignMode: design.isDesignMode,
  isDrawMode: draw.isDrawMode,
  isMeasurementMode,
})
const measurementMode = useMeasurementMode({
  isMeasurementMode,
  pathname,
})


// Blank canvas state (React 444-479)
const canvasReady = ref(false)
const canvasOpacity = ref(1)
const designInteracting = ref(false)
const canvasShouldBeVisible = computed(() =>
  design.isDesignMode.value && isActive.value && !design.designOverlayExiting.value && design.blankCanvas.value,
)
watch(canvasShouldBeVisible, (visible) => {
  if (visible) {
    canvasReady.value = false
    requestAnimationFrame(() => { canvasReady.value = true })
  } else {
    canvasReady.value = false
  }
})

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
  onAnnotationAdd: (a) => {
    triggerCopyAttention()
    emit('annotation-add', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationDelete: (a) => {
    revertCssChanges([a])
    emit('annotation-delete', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationUpdate: (a) => {
    emit('annotation-update', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationsClear: (list) => {
    revertCssChanges(list)
    emit('annotations-clear', list)
    annotationHistory.sealEntry()
  },
  onCopy: (md) => emit('copy', md),
  onSubmit: (output, list) => emit('submit', output, list),
  onCopyRecorded: () => {},
  closeDesignMode: design.closeDesignMode,
  clearStrokes: draw.clearStrokes,
  resetStashes: design.resetStashes,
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

// ─── Copy attention state (Phase 2) ─────────────────────────────────────────
const needsCopyAttention = ref(false)

function triggerCopyAttention() {
  needsCopyAttention.value = true
}

function clearCopyAttention() {
  needsCopyAttention.value = false
}

// Clear attention when annotations drop to 0
watch(() => annotations.value.length, (count) => {
  if (count === 0) clearCopyAttention()
})

// Clear attention after copy
watch(() => actions.copied.value, (wasCopied) => {
  if (wasCopied) clearCopyAttention()
})

// ─── Measurement sub-mode: synced with measurementMode.toolMode
const measurementGuideSubMode = computed({
  get: () => measurementMode.guidesEnabled.value,
  set: (val: boolean) => measurementMode.setToolMode(val ? 'guides' : 'select'),
})

// ─── Measurement mode toggle ─────────────────────────────────────────────────
function toggleMeasurementMode() {
  if (mode.value === 'measurement') {
    measurementMode.setToolMode('select')
    setMode('annotate')
  } else {
    // Close other modes first
    if (design.isDesignMode.value) design.closeDesignMode()
    if (draw.isDrawMode.value) draw.isDrawMode.value = false
    if (actions.showSettings.value) actions.showSettings.value = false
    if (showInspect.value) showInspect.value = false
    setMode('measurement')
  }
}

// Toolbar near-bottom detection — panels flip below when toolbar is dragged low
const isToolbarNearBottom = computed(() => {
  if (!drag.toolbarPosition.value) return false
  return drag.toolbarPosition.value.y < 230
})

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

// ─── Inspect panel state ────────────────────────────────────────────────────

const showInspect = ref(false)
const inspectedElement = ref<HTMLElement | null>(null)

/** Exit measurement mode if active (called by all other mode toggles) */
function exitMeasurementIfActive() {
  if (isMeasurementMode.value) {
    measurementMode.setToolMode('select')
    setMode('annotate')
  }
}

// MeasurementOverlay ref — wired to composable's overlayRef
const measurementOverlayRef = ref<InstanceType<typeof MeasurementOverlay> | null>(null)
watch(measurementOverlayRef, (el) => {
  measurementMode.overlayRef.value = el?.$el ?? null
})

const showHistory = ref(false)
const showMore = ref(false)
const showMeasureShortcuts = ref(false)

/** Close all toolbar popovers except the one being toggled */
function closeOtherPopovers(except?: 'settings' | 'history' | 'inspect' | 'more' | 'measure-shortcuts') {
  if (except !== 'settings') actions.showSettings.value = false
  if (except !== 'history') showHistory.value = false
  if (except !== 'inspect') showInspect.value = false
  if (except !== 'more') showMore.value = false
  if (except !== 'measure-shortcuts') showMeasureShortcuts.value = false
}

function handleToolbarToggleSettings() {
  closeOtherPopovers('settings')
  exitMeasurementIfActive()
  if (design.isDesignMode.value) design.closeDesignMode()
  if (draw.isDrawMode.value) draw.isDrawMode.value = false
  actions.showSettings.value = !actions.showSettings.value
}

function handleToolbarToggleHistory() {
  closeOtherPopovers('history')
  showHistory.value = !showHistory.value
}

function handleToolbarToggleMore() {
  closeOtherPopovers('more')
  showMore.value = !showMore.value
}

function handleToolbarToggleMeasureShortcuts() {
  closeOtherPopovers('measure-shortcuts')
  showMeasureShortcuts.value = !showMeasureShortcuts.value
}

/** Restore annotations from a history snapshot — replaces current annotations */
function handleHistoryRestore(id: string) {
  const snapshot = annotationHistory.getHistoryAnnotations(id)
  if (!snapshot || snapshot.length === 0) return
  annotationHistory.sealEntry()
  annotationStore.replaceAnnotations(snapshot as Annotation[])
  annotationHistory.currentEntryId.value = id
}

function handleToolbarToggleInspect() {
  closeOtherPopovers('inspect')
  exitMeasurementIfActive()
  if (design.isDesignMode.value) design.closeDesignMode()
  if (draw.isDrawMode.value) draw.isDrawMode.value = false
  showInspect.value = !showInspect.value
}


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
    showInspect.value = false
    pendingMultiSelectCount.value = 0
    if (isFrozen.value) setFrozen(false)
  }
})

// Re-apply stored CSS changes from annotations on mount (survives page refresh)
onMounted(() => {
  // Delay to ensure page content is fully rendered
  originalSetTimeout(() => {
    for (const annotation of annotations.value) {
      if (!annotation.cssChanges?.length || !annotation.cssSelector) continue
      try {
        const el = document.querySelector(annotation.cssSelector) as HTMLElement | null
        if (!el) continue
        for (const change of annotation.cssChanges) {
          el.style.setProperty(change.property, change.value)
        }
      } catch { /* invalid selector */ }
    }
  }, 100)
})

// Unmount safety — unfreeze the page
onUnmounted(() => {
  unfreezeAll()
})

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
    clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
  undoLastDelete: annotationStore.undoLastDelete,
  toggleFreeze,
  toggleMarkers: () => { showMarkers.value = !showMarkers.value },
  copyOutput: actions.copyOutput,
  clearAll: actions.clearAll,
  sendToWebhook: actions.sendToWebhook,
  cancelAnnotation: actions.cancelAnnotation,
  toggleInspect: handleToolbarToggleInspect,
  showInspect,
  isMeasurementMode,
  toggleMeasurementMode,
  measurementGuideSubMode,
  measurementToolMode: measurementMode.toolMode,
  setMeasurementToolMode: measurementMode.setToolMode,
  toggleGuideOrientation: measurementMode.toggleGuideOrientation,
  removeSelectedGuides: measurementMode.removeSelectedGuides,
  clearMeasurements: measurementMode.clearAll,
})

// ─── Modifiers tracking for cmd+shift multi-select (React 2080-2123) ─────────

useModifierTracking({
  isActive,
  pendingMultiSelectCount,
  onModifiersReleased: () => {
    createMultiSelectPendingAnnotation()
    pendingMultiSelectCount.value = 0
  },
  clearPendingMultiSelect: () => {
    clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
})

// ─── CSS changes for editing popup — prefer live changes from control panel, fall back to stored ───
const editingCssChanges = computed(() => {
  // If live changes are available from the control panel, use those
  if (props.cssChanges && props.cssChanges.length > 0) {
    return props.cssChanges
  }
  // Otherwise fall back to stored changes on the annotation
  return actions.editingAnnotation.value?.cssChanges
})

// ─── Overlay interaction (inlined from AgentationOverlay — matches React's flat structure) ───

// Popup refs for shake animation
const pendingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)
const editingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)

const hoverInfo = ref<HoverInfo | null>(null)
const hoverPosition = ref({ x: 0, y: 0 })

// When annotation is cancelled/submitted, clear inspected element back to empty state
watch(() => actions.editingAnnotation.value, (val, oldVal) => {
  if (!val && oldVal) {
    inspectedElement.value = null
  }
})
watch(pendingAnnotation, (val, oldVal) => {
  if (!val && oldVal) {
    inspectedElement.value = null
  }
})

const {
  isDragging: overlayDragging,
  dragRectRef,
  dragHighlightRects,
  selectionOriginRect,
  pendingMultiSelectElements,
  createMultiSelectPendingAnnotation,
  clearPendingMultiSelect,
  dragRectStyle: overlayDragRectStyle,
} = useOverlayInteraction({
  isInteractive: () =>
    isActive.value &&
    !design.isDesignMode.value &&
    !draw.isDrawMode.value &&
    !isMeasurementMode.value &&
    !pendingAnnotation.value &&
    !actions.editingAnnotation.value,
  isBlockingInteractions: () => isActive.value && settings.value.blockInteractions,
  hasPopup: () => !isMeasurementMode.value && (!!pendingAnnotation.value || !!actions.editingAnnotation.value),
  onShakePopup: () => {
    if (isMeasurementMode.value) return // no popup shake in measurement mode
    pendingPopupRef.value?.shake?.()
    editingPopupRef.value?.shake?.()
  },
  getScrollY: () => scrollY.value,
  getVueMode: () => {
    if (!settings.value.vueEnabled) return 'off'
    return OUTPUT_TO_VUE_MODE[settings.value.outputDetail] as 'off' | 'filtered' | 'smart' | 'all'
  },
  onHover: (info) => { hoverInfo.value = info },
  onHoverPosition: (x, y) => { hoverPosition.value = { x, y } },
  onClickElement: (pending) => {
    // Measurement mode handles its own pointer events via MeasurementOverlay
    // Capture target for inspect — but clear on multi-select (not supported)
    if (pending.isMultiSelect) {
      inspectedElement.value = null
    } else if (pending.targetElement) {
      inspectedElement.value = pending.targetElement
    }
    annotationStore.setPendingAnnotation(pending)
  },
})

watch(
  () => pendingMultiSelectElements.value.length,
  (count) => {
    pendingMultiSelectCount.value = count
    // Clear inspected element during multi-select (keep panel open for message)
    if (count > 0) {
      inspectedElement.value = null
    }
  },
  { immediate: true },
)

// Overlay computed — annotations visible as markers (excludes placement/rearrange kinds)
const visibleAnnotations = computed(() =>
  annotations.value.filter(
    (a) =>
      !actions.exitingMarkers.value.has(a.id) &&
      a.kind !== 'placement' &&
      a.kind !== 'rearrange',
  ),
)
const exitingAnnotationsList = computed(() =>
  annotations.value.filter((a) => actions.exitingMarkers.value.has(a.id)),
)
const showHoverHighlight = computed(() =>
  !!hoverInfo.value?.rect &&
  !pendingAnnotation.value &&
  !isScrolling.value &&
  !overlayDragging.value,
)
const hoverHighlightStyle = computed((): CSSProperties => {
  if (!hoverInfo.value?.rect) return {}
  const r = hoverInfo.value.rect
  return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
})
const hoverTooltipStyle = computed((): CSSProperties => {
  if (!hoverInfo.value || !hoverPosition.value) return {}
  const offsetY = hoverInfo.value.vueComponents ? 48 : 32
  return {
    left: `${Math.max(8, Math.min(hoverPosition.value.x, window.innerWidth - 100))}px`,
    top: `${Math.max(8, hoverPosition.value.y - offsetY)}px`,
  }
})
const overlayStyle = computed((): CSSProperties => {
  const zIndex = pendingAnnotation.value || actions.editingAnnotation.value ? 99999 : undefined
  return zIndex ? { zIndex } : {}
})
const hoveredAnnotation = computed(() =>
  actions.hoveredMarkerId.value
    ? annotations.value.find((a) => a.id === actions.hoveredMarkerId.value) ?? null
    : null,
)
const dragRectCssStyle = computed((): CSSProperties => {
  const r = overlayDragRectStyle()
  return { transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.width}px`, height: `${r.height}px` }
})

// Overlay helper functions
function popupStyle(markerXPct: number, markerYAbs: number, isFixed: boolean): CSSProperties {
  const markerY = isFixed ? markerYAbs : markerYAbs - scrollY.value
  const centeredLeft = Math.max(160, Math.min(window.innerWidth - 160, (markerXPct / 100) * window.innerWidth))
  const posY: CSSProperties =
    markerY > window.innerHeight - 290
      ? { bottom: `${window.innerHeight - markerY + 20}px` }
      : { top: `${markerY + 20}px` }
  return { left: `${centeredLeft}px`, ...posY }
}
function markerTooltipStyle(annotation: Annotation): CSSProperties {
  const markerX = (annotation.x / 100) * window.innerWidth
  const result: CSSProperties = {}
  const spaceBelow = window.innerHeight - annotation.y - 22 - 10
  if (spaceBelow < 80) { result.top = 'auto'; result.bottom = 'calc(100% + 10px)' }
  const tooltipMaxWidth = 200
  const centerX = markerX - tooltipMaxWidth / 2
  if (centerX < 10) { result.left = `calc(50% + ${10 - centerX}px)` }
  else if (centerX + tooltipMaxWidth > window.innerWidth - 10) { result.left = `calc(50% - ${centerX + tooltipMaxWidth - (window.innerWidth - 10)}px)` }
  return result
}
function popupAccentColor(isMulti?: boolean): string {
  return isMulti ? 'var(--agentation-color-green)' : 'var(--agentation-color-accent)'
}
function bbViewportStyle(bb: { x: number; y: number; width: number; height: number }, isFixed: boolean): CSSProperties {
  return { left: `${bb.x}px`, top: `${isFixed ? bb.y : bb.y - scrollY.value}px`, width: `${bb.width}px`, height: `${bb.height}px` }
}
function multiBbViewportStyle(bb: { x: number; y: number; width: number; height: number }): CSSProperties {
  return { left: `${bb.x}px`, top: `${bb.y - scrollY.value}px`, width: `${bb.width}px`, height: `${bb.height}px` }
}
function isInDocument(el: HTMLElement | null | undefined): el is HTMLElement {
  return !!el && document.contains(el)
}
function liveRect(el: HTMLElement | null | undefined): DOMRect | null {
  return isInDocument(el) ? el.getBoundingClientRect() : null
}
function elementRectStyle(el: HTMLElement): CSSProperties {
  const r = el.getBoundingClientRect()
  return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
}

// originRect snap animation — outlines transition from drag rect to element positions
const originAnimationPhase = ref<'origin' | 'target'>('target')
let originAnimationFrame: number | null = null
watch(selectionOriginRect, (val) => {
  if (val) {
    originAnimationPhase.value = 'origin'
    if (originAnimationFrame) cancelAnimationFrame(originAnimationFrame)
    originAnimationFrame = requestAnimationFrame(() => {
      originAnimationPhase.value = 'target'
      originAnimationFrame = null
    })
  }
})
const ORIGIN_TRANSITION_MS = 140
function pendingMultiSelectStyle(el: HTMLElement): CSSProperties {
  const origin = selectionOriginRect.value
  if (origin && originAnimationPhase.value === 'origin') {
    // Start at drag rect position
    return {
      left: `${origin.x}px`,
      top: `${origin.y}px`,
      width: `${origin.width}px`,
      height: `${origin.height}px`,
      transition: `left ${ORIGIN_TRANSITION_MS}ms ease, top ${ORIGIN_TRANSITION_MS}ms ease, width ${ORIGIN_TRANSITION_MS}ms ease, height ${ORIGIN_TRANSITION_MS}ms ease`,
    }
  }
  const base = elementRectStyle(el)
  if (origin) {
    // Transitioning to target — keep transition property
    return {
      ...base,
      transition: `left ${ORIGIN_TRANSITION_MS}ms ease, top ${ORIGIN_TRANSITION_MS}ms ease, width ${ORIGIN_TRANSITION_MS}ms ease, height ${ORIGIN_TRANSITION_MS}ms ease`,
    }
  }
  return base
}
function multiSelectItemStyle(el: HTMLElement, totalCount: number): CSSProperties {
  const r = el.getBoundingClientRect()
  const base: CSSProperties = { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
  if (totalCount <= 1) {
    return { ...base, borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)', backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)' }
  }
  return base
}
function dragHighlightStyle(rect: { x: number; y: number; width: number; height: number }): CSSProperties {
  return { transform: `translate(${rect.x}px, ${rect.y}px)`, width: `${rect.width}px`, height: `${rect.height}px` }
}
function singleOutlineAccentStyle(): CSSProperties {
  return { borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)', backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)' }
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
    // Wire element to inspect — use stored ref or resolve from bounding box
    if (annotation.targetElement) {
      inspectedElement.value = annotation.targetElement
    } else if (actions.editingTargetElement.value) {
      inspectedElement.value = actions.editingTargetElement.value
    }
  }
}

// ─── Toolbar event handlers ──────────────────────────────────────────────────

function handleToolbarToggleDesignMode() {
  exitMeasurementIfActive()
  if (draw.isDrawMode.value) draw.isDrawMode.value = false
  closeOtherPopovers()
  if (pendingAnnotation.value) actions.cancelAnnotation()
  design.toggleDesignMode()
}

function handleToolbarToggleDrawMode() {
  exitMeasurementIfActive()
  if (design.isDesignMode.value) design.closeDesignMode()
  closeOtherPopovers()
  draw.isDrawMode.value = !draw.isDrawMode.value
}

// ─── Design palette handlers (React 3856-3983) ──────────────────────────────

function handleDetectSections() {
  const sections = detectPageSections()
  const existing = design.rearrangeState.value?.sections ?? []
  const existingSelectors = new Set(existing.map(s => s.selector))
  const newSections = sections.filter(s => !existingSelectors.has(s.selector))
  const merged = [...existing, ...newSections]
  const mergedOrder = [
    ...(design.rearrangeState.value?.originalOrder ?? []),
    ...newSections.map(s => s.id),
  ]
  design.rearrangeState.value = {
    sections: merged,
    originalOrder: mergedOrder,
    detectedAt: Date.now(),
  }
}

function handleClearDesignPlacements() {
  design.designClearSignal.value += 1
  design.rearrangeClearSignal.value += 1
  setTimeout(() => {
    design.rearrangeState.value = {
      sections: [],
      originalOrder: [],
      detectedAt: Date.now(),
    }
  }, 200)
}

function handleWireframeStartOver() {
  design.designClearSignal.value += 1
  design.rearrangeState.value = { sections: [], originalOrder: [], detectedAt: Date.now() }
  design.wireframePurpose.value = ''
  design.resetStashes()
  clearWireframeState(pathname)
}

function handlePaletteDragStart(type: string, e: MouseEvent) {
  e.preventDefault()
  const componentType = type as import('../utils/design-mode-types').ComponentType
  const def = DEFAULT_SIZES[componentType]
  let preview: HTMLDivElement | null = null
  let didDrag = false
  const startX = e.clientX
  const startY = e.clientY

  const toolbar = (e.target as HTMLElement).closest('[data-feedback-toolbar]')
  const toolbarTop = toolbar?.getBoundingClientRect().top ?? window.innerHeight

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - startX
    const dy = ev.clientY - startY

    if (!didDrag && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
      didDrag = true
      preview = document.createElement('div')
      preview.className = `${designStyles.dragPreview}${design.blankCanvas.value ? ` ${designStyles.dragPreviewWireframe}` : ''}`
      document.body.appendChild(preview)
    }

    if (!preview) return

    const dist = Math.max(0, toolbarTop - ev.clientY)
    const progress = Math.min(1, dist / 180)
    const eased = 1 - Math.pow(1 - progress, 2)

    const minW = 28
    const minH = 20
    const maxW = Math.min(140, def.width * 0.18)
    const maxH = Math.min(90, def.height * 0.18)
    const w = minW + (maxW - minW) * eased
    const h = minH + (maxH - minH) * eased

    preview.style.width = `${w}px`
    preview.style.height = `${h}px`
    preview.style.left = `${ev.clientX - w / 2}px`
    preview.style.top = `${ev.clientY - h / 2}px`
    preview.style.opacity = `${0.5 + 0.5 * eased}`
    preview.textContent = eased > 0.25 ? type : ''
  }

  const onUp = (ev: MouseEvent) => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    if (preview) document.body.removeChild(preview)

    if (didDrag) {
      const w = def.width
      const h = def.height
      const scrollY = window.scrollY
      const x = Math.max(0, ev.clientX - w / 2)
      const y = Math.max(0, ev.clientY + scrollY - h / 2)
      const placement: DesignPlacementType = {
        id: `dp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: componentType,
        x,
        y,
        width: w,
        height: h,
        scrollY,
        timestamp: Date.now(),
      }
      design.designPlacements.value = [...design.designPlacements.value, placement]
      design.activeDesignComponent.value = null
      designSelectedIds.value = new Set()
      design.designDeselectSignal.value += 1
    }
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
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
      :data-agentation-accent="settings?.annotationColorId"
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
        @toggle-settings="handleToolbarToggleSettings"
        :show-inspect="showInspect"
        :inspected-element="inspectedElement"
        @toggle-inspect="handleToolbarToggleInspect"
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
        :design-placement-count="design.designPlacements.value.length"
        :rearrange-section-count="design.rearrangeState.value?.sections?.length ?? 0"
        :blank-canvas="design.blankCanvas.value"
        :draw-stroke-count="draw.drawStrokes.value.length"
        :version="VERSION"
        :needs-copy-attention="needsCopyAttention"
        :is-measurement-mode="isMeasurementMode"
        :measurement-guide-sub-mode="measurementGuideSubMode"
        @toggle-measurement-mode="toggleMeasurementMode"
        :show-history="showHistory"
        :show-more="showMore"
        :show-measure-shortcuts="showMeasureShortcuts"
        @toggle-history="handleToolbarToggleHistory"
        @toggle-more="handleToolbarToggleMore"
        @toggle-measure-shortcuts="handleToolbarToggleMeasureShortcuts"
        :annotation-history="annotationHistory.history.value"
        :annotation-count="annotations.length"
        @history-copy="annotationHistory.copyFromHistory"
        @history-restore="handleHistoryRestore"
        @history-delete="annotationHistory.deleteHistoryItem"
        @history-clear="annotationHistory.clearHistory"
      >
        <!-- Layout Mode Palette (React 3852-3984) — must be inside toolbar for CSS positioning -->
        <DesignPalette
          :visible="design.isDesignMode.value && isActive"
          :active-type="design.activeDesignComponent.value"
          :is-dark-mode="isDarkMode"
          :toolbar-near-bottom="isToolbarNearBottom"
          :section-count="design.rearrangeState.value?.sections.length ?? 0"
          :placement-count="design.designPlacements.value.length"
          :blank-canvas="design.blankCanvas.value"
          :wireframe-purpose="design.wireframePurpose.value"
          :on-detect-sections="handleDetectSections"
          @select="(type) => {
            design.activeDesignComponent.value =
              design.activeDesignComponent.value === type ? null : type
          }"
          @clear-placements="handleClearDesignPlacements"
          @update:blank-canvas="(on) => design.toggleBlankCanvas(on)"
          @update:wireframe-purpose="(p) => { design.wireframePurpose.value = p }"
          @drag-start="handlePaletteDragStart"
        />

        <!-- Inspect panel slot — forwarded from Agentation's own #inspect-panel slot -->
        <template #inspect-panel>
          <slot name="inspect-panel" :is-open="showInspect" :element="inspectedElement" :close="() => { showInspect = false }" :is-multi-select="pendingMultiSelectElements.length > 0 || !!pendingAnnotation?.isMultiSelect" :toolbar-near-bottom="isToolbarNearBottom" />
        </template>
      </AgentationToolbar>

      <!-- Measurement boxes rendered at same level as DesignMode, not wrapped -->

      <!-- Markers layer (React 4183-4223) — rendered BEFORE overlay, flat sibling -->
      <div :class="toolbarStyles.markersLayer" data-feedback-toolbar>
        <template v-if="markers.markersVisible.value">
          <AnnotationMarker
            v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => !a.isFixed)"
            :key="annotation.id"
            variant="marker"
            :annotation="annotation"
            :global-index="visibleAnnotations.findIndex(a => a.id === annotation.id)"
            :layer-index="layerIdx"
            :layer-size="visibleAnnotations.filter(a => !a.isFixed).length"
            :is-exiting="markers.markersExiting.value"
            :is-clearing="actions.isClearing.value"
            :is-animated="actions.animatedMarkers.value.has(annotation.id)"
            :is-hovered="!markers.markersExiting.value && actions.hoveredMarkerId.value === annotation.id"
            :is-deleting="actions.deletingMarkerId.value === annotation.id"
            :is-editing-any="!!actions.editingAnnotation.value"
            :renumber-from="actions.renumberFrom.value"
            :marker-click-behavior="settings.markerClickBehavior"
            :tooltip-style="markerTooltipStyle(annotation)"
            @hover-enter="handleMarkerHoverFromOverlay"
            @hover-leave="handleMarkerHoverFromOverlay(null)"
            @marker-click="handleMarkerClick"
          />
          <AnnotationMarker
            v-for="annotation in exitingAnnotationsList.filter(a => !a.isFixed)"
            :key="`exit-${annotation.id}`"
            variant="exiting"
            :annotation="annotation"
            :is-multi="annotation.isMultiSelect"
          />
        </template>
      </div>

      <!-- Fixed markers layer (React 4225-4265) -->
      <div :class="toolbarStyles.fixedMarkersLayer" data-feedback-toolbar>
        <template v-if="markers.markersVisible.value">
          <AnnotationMarker
            v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => a.isFixed)"
            :key="annotation.id"
            variant="marker"
            :annotation="annotation"
            :global-index="visibleAnnotations.findIndex(a => a.id === annotation.id)"
            :layer-index="layerIdx"
            :layer-size="visibleAnnotations.filter(a => a.isFixed).length"
            :is-exiting="markers.markersExiting.value"
            :is-clearing="actions.isClearing.value"
            :is-animated="actions.animatedMarkers.value.has(annotation.id)"
            :is-hovered="!markers.markersExiting.value && actions.hoveredMarkerId.value === annotation.id"
            :is-deleting="actions.deletingMarkerId.value === annotation.id"
            :is-editing-any="!!actions.editingAnnotation.value"
            :renumber-from="actions.renumberFrom.value"
            :marker-click-behavior="settings.markerClickBehavior"
            :tooltip-style="markerTooltipStyle(annotation)"
            @hover-enter="handleMarkerHoverFromOverlay"
            @hover-leave="handleMarkerHoverFromOverlay(null)"
            @marker-click="handleMarkerClick"
          />
          <AnnotationMarker
            v-for="annotation in exitingAnnotationsList.filter(a => a.isFixed)"
            :key="`exit-fixed-${annotation.id}`"
            variant="exiting"
            :annotation="annotation"
            :fixed="true"
            :is-multi="annotation.isMultiSelect"
          />
        </template>
      </div>

      <!-- Interactive overlay (React 4268-4278) — NO event handlers, pointer-events:none via CSS -->
      <div
        v-if="isActive"
        :class="toolbarStyles.overlay"
        :style="overlayStyle"
        data-feedback-toolbar
      >
        <div v-if="showHoverHighlight" :class="[toolbarStyles.hoverHighlight, toolbarStyles.enter]" :style="hoverHighlightStyle" />
        <div v-if="hoverInfo && !pendingAnnotation && !isScrolling && !overlayDragging" :class="[toolbarStyles.hoverTooltip, toolbarStyles.enter]" :style="hoverTooltipStyle">
          <div v-if="hoverInfo.vueComponents" :class="toolbarStyles.hoverReactPath">{{ hoverInfo.vueComponents }}</div>
          <div :class="toolbarStyles.hoverElementName">{{ hoverInfo.elementName }}</div>
        </div>
        <template v-for="(item, idx) in pendingMultiSelectElements" :key="`ms-${idx}`">
          <div v-if="isInDocument(item.element)" :class="[pendingMultiSelectElements.length > 1 ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline, toolbarStyles.enter]" :style="multiSelectItemStyle(item.element, pendingMultiSelectElements.length)" />
        </template>
        <template v-if="hoveredAnnotation && !pendingAnnotation">
          <template v-if="hoveredAnnotation.elementBoundingBoxes?.length">
            <template v-if="actions.hoveredTargetElements.value.length > 0">
              <div v-for="(el, idx) in actions.hoveredTargetElements.value.filter(isInDocument)" :key="`hover-live-${idx}`" :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]" :style="elementRectStyle(el)" />
            </template>
            <template v-else>
              <div v-for="(bb, idx) in hoveredAnnotation.elementBoundingBoxes" :key="`hover-stored-${idx}`" :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]" :style="multiBbViewportStyle(bb)" />
            </template>
          </template>
          <template v-else-if="hoveredAnnotation.boundingBox">
            <div :class="[hoveredAnnotation.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline, toolbarStyles.enter]" :style="{ ...(liveRect(actions.hoveredTargetElement.value) ? elementRectStyle(actions.hoveredTargetElement.value!) : bbViewportStyle(hoveredAnnotation.boundingBox, !!hoveredAnnotation.isFixed)), ...(hoveredAnnotation.isMultiSelect ? {} : singleOutlineAccentStyle()) }" />
          </template>
        </template>
        <template v-if="pendingAnnotation">
          <template v-if="pendingAnnotation.multiSelectElements?.length">
            <div v-for="(el, idx) in pendingAnnotation.multiSelectElements.filter(isInDocument)" :key="`pending-multi-${idx}`" :class="[toolbarStyles.multiSelectOutline, actions.pendingExiting.value ? toolbarStyles.exit : toolbarStyles.enter]" :style="pendingMultiSelectStyle(el)" />
          </template>
          <template v-else-if="liveRect(pendingAnnotation.targetElement)">
            <div :class="[toolbarStyles.singleSelectOutline, actions.pendingExiting.value ? toolbarStyles.exit : toolbarStyles.enter]" :style="{ ...elementRectStyle(pendingAnnotation.targetElement!), ...singleOutlineAccentStyle() }" />
          </template>
          <template v-else-if="pendingAnnotation.boundingBox">
            <div :class="[pendingAnnotation.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline, actions.pendingExiting.value ? toolbarStyles.exit : toolbarStyles.enter]" :style="{ ...bbViewportStyle(pendingAnnotation.boundingBox, !!pendingAnnotation.isFixed), ...(pendingAnnotation.isMultiSelect ? {} : singleOutlineAccentStyle()) }" />
          </template>
          <AnnotationMarker variant="pending" :pending-x="pendingAnnotation.x" :pending-y="pendingAnnotation.isFixed ? pendingAnnotation.y : pendingAnnotation.y - scrollY" :is-multi="pendingAnnotation.isMultiSelect" :is-exiting="actions.pendingExiting.value" />
          <AnnotationPopup ref="pendingPopupRef" :element="pendingAnnotation.element" :selected-text="pendingAnnotation.selectedText" :computed-styles="pendingAnnotation.computedStylesObj" :css-changes="props.cssChanges" :placeholder="pendingAnnotation.element === 'Area selection' ? 'What should change in this area?' : pendingAnnotation.isMultiSelect ? 'Feedback for this group of elements...' : 'What should change?'" :is-exiting="actions.pendingExiting.value" :light-mode="!isDarkMode" :accent-color="popupAccentColor(pendingAnnotation.isMultiSelect)" :style="popupStyle(pendingAnnotation.x, pendingAnnotation.y, !!pendingAnnotation.isFixed)" @submit="actions.addAnnotation" @cancel="actions.cancelAnnotation" />
        </template>
        <template v-if="actions.editingAnnotation.value">
          <template v-if="actions.editingAnnotation.value.elementBoundingBoxes?.length">
            <template v-if="actions.editingTargetElements.value.length > 0">
              <div v-for="(el, idx) in actions.editingTargetElements.value.filter(isInDocument)" :key="`edit-live-${idx}`" :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]" :style="elementRectStyle(el)" />
            </template>
            <template v-else>
              <div v-for="(bb, idx) in actions.editingAnnotation.value.elementBoundingBoxes" :key="`edit-multi-${idx}`" :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]" :style="multiBbViewportStyle(bb)" />
            </template>
          </template>
          <template v-else-if="actions.editingAnnotation.value.boundingBox">
            <div :class="[actions.editingAnnotation.value.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline, toolbarStyles.enter]" :style="{ ...(liveRect(actions.editingTargetElement.value) ? elementRectStyle(actions.editingTargetElement.value!) : bbViewportStyle(actions.editingAnnotation.value.boundingBox, !!actions.editingAnnotation.value.isFixed)), ...(actions.editingAnnotation.value.isMultiSelect ? {} : singleOutlineAccentStyle()) }" />
          </template>
          <AnnotationPopup ref="editingPopupRef" :element="actions.editingAnnotation.value.element" :selected-text="actions.editingAnnotation.value.selectedText" :computed-styles="parseComputedStylesString(actions.editingAnnotation.value.computedStyles)" :css-changes="editingCssChanges" :initial-value="actions.editingAnnotation.value.comment" submit-label="Save" placeholder="Edit your feedback..." :show-delete="true" :is-exiting="actions.editExiting.value" :light-mode="!isDarkMode" :accent-color="popupAccentColor(actions.editingAnnotation.value.isMultiSelect)" :style="popupStyle(actions.editingAnnotation.value.x, actions.editingAnnotation.value.y, !!actions.editingAnnotation.value.isFixed)" @submit="actions.updateAnnotation" @cancel="actions.cancelEditAnnotation" @delete="() => actions.editingAnnotation.value && actions.deleteAnnotation(actions.editingAnnotation.value.id)" />
        </template>
        <div v-if="overlayDragging" ref="dragRectRef" :class="toolbarStyles.dragSelection" :style="dragRectCssStyle" />
        <div v-if="overlayDragging" :class="toolbarStyles.highlightsContainer">
          <div v-for="(rect, idx) in dragHighlightRects" :key="`drag-highlight-${idx}`" :class="toolbarStyles.selectedElementHighlight" :style="dragHighlightStyle(rect)" />
        </div>
      </div>

      <!-- Blank canvas backdrop (React 4003-4010) -->
      <div
        v-if="design.isDesignMode.value || design.designOverlayExiting.value"
        :class="[
          designStyles.blankCanvas,
          canvasReady ? designStyles.visible : '',
          designInteracting ? designStyles.gridActive : '',
        ]"
        :style="{ '--canvas-opacity': String(canvasOpacity) } as Record<string, string>"
        data-feedback-toolbar
      />

      <!-- Wireframe hint (React 4012-4045) -->
      <div
        v-if="design.isDesignMode.value && design.blankCanvas.value && canvasReady"
        :class="designStyles.wireframeNotice"
        data-feedback-toolbar
      >
        <div :class="designStyles.wireframeOpacityRow">
          <span :class="designStyles.wireframeOpacityLabel">Toggle Opacity</span>
          <input
            type="range"
            :class="designStyles.wireframeOpacitySlider"
            min="0"
            max="1"
            step="0.01"
            :value="canvasOpacity"
            @input="canvasOpacity = Number(($event.target as HTMLInputElement).value)"
          />
        </div>
        <div :class="designStyles.wireframeNoticeTitleRow">
          <span :class="designStyles.wireframeNoticeTitle">Wireframe Mode</span>
          <span :class="designStyles.wireframeNoticeDivider" />
          <button
            :class="designStyles.wireframeStartOver"
            @click="handleWireframeStartOver"
          >
            Start Over
          </button>
        </div>
        Drag components onto the canvas.<br />Copied output will only include the wireframed layout.
      </div>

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
        @interaction-change="(active: boolean) => { designInteracting = active }"
        @selection-change="handleDesignSelectionChange"
        @drag-move="handleDesignDragMove"
        @drag-end="handleDesignDragEnd"
        @annotate-placement="design.annotatePlacement"
        @clear-placement-annotation="design.clearPlacementAnnotation"
      />

      <!-- Measurement mode — full-viewport overlay with pointer handling -->
      <MeasurementOverlay
        v-if="isMeasurementMode"
        ref="measurementOverlayRef"
        :enabled="isMeasurementMode"
        :tool-mode="measurementMode.toolMode.value"
        :guides-enabled="measurementMode.guidesEnabled.value"
        :alt-pressed="measurementMode.altPressed.value"
        :is-dragging="measurementMode.isDragging.value"
        :displayed-measurements="measurementMode.measurements.value"
        :measurement-edge-visibility="measurementMode.measurementEdgeVisibility.value"
        :active-rect="measurementMode.activeRect.value"
        :active-width="measurementMode.activeWidth.value"
        :active-height="measurementMode.activeHeight.value"
        :hover-rect-to-show="measurementMode.hoverRectToShow.value"
        :hover-edge-visibility="measurementMode.hoverEdgeVisibility.value"
        :guide-preview="measurementMode.guidePreview.value"
        :displayed-selected-measurements="measurementMode.displayedSelectedMeasurements.value"
        :selected-edge-visibility="measurementMode.selectedEdgeVisibility.value"
        :held-distances="measurementMode.heldDistances.value"
        :option-pair-overlay="measurementMode.optionPairOverlay.value"
        :guide-distance-overlay="measurementMode.guideDistanceOverlay.value"
        :option-container-lines="measurementMode.optionContainerLines.value"
        :guides="measurementMode.guides.value"
        :hover-guide="measurementMode.hoverGuide.value"
        :dragging-guide-id="measurementMode.draggingGuideId.value"
        :selected-guide-ids="measurementMode.selectedGuideIds.value"
        @pointerdown="measurementMode.handlePointerDown"
        @pointermove="measurementMode.handlePointerMove"
        @pointerup="measurementMode.handlePointerUp"
        @pointerleave="measurementMode.handlePointerLeave"
        @remove-held-distance="measurementMode.removeHeldDistance"
        @guide-pointerdown="measurementMode.handleGuidePointerDown"
        @guide-pointerup="measurementMode.handleGuidePointerUp"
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
