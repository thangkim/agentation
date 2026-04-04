// =============================================================================
// vue-agentation — Public API
// =============================================================================

// Types
export type { Annotation, Session, SessionWithAnnotations, ThreadMessage } from './types'
export type { VueComponentInfo, VueDetectionConfig } from './utils/vue-detection'
export type { OutputDetailLevel, VueComponentMode } from './utils/generate-output'

// Utils
export {
  identifyElement,
  getElementPath,
  getNearbyText,
  getNearbyElements,
  getElementClasses,
  getComputedStylesSnapshot,
  getDetailedComputedStyles,
  getForensicComputedStyles,
  getAccessibilityInfo,
  getFullElementPath,
} from './utils/element-identification'

export {
  loadAnnotations,
  saveAnnotations,
  clearAnnotations,
  loadAllAnnotations,
  loadDesignPlacements,
  saveDesignPlacements,
  loadSessionId,
  saveSessionId,
} from './utils/storage'

export {
  listSessions,
  createSession,
  getSession,
  syncAnnotation,
  requestAction,
} from './utils/sync'

export {
  freeze,
  unfreeze,
  originalSetTimeout,
  originalSetInterval,
} from './utils/freeze-animations'

export {
  generateOutput,
  OUTPUT_DETAIL_OPTIONS,
  OUTPUT_TO_VUE_MODE,
} from './utils/generate-output'

export {
  getVueComponentChain,
  detectAvailableMethod,
  resetDetectionCache,
  isPropEditingAvailable,
  installDiagnostic,
} from './utils/vue-detection'

export {
  captureDomRegion,
  captureDrawingStrokes,
  isDomCaptureAvailable,
} from './utils/screenshot'

// Extension API types
export type { AgentationInspector, InspectorResult, AgentationMode } from './extension-api'

// Extension API
export { AGENTATION_MODES } from './extension-api'

// Components
export { default as Agentation } from './components/Agentation.vue'
export { default as AnnotationPopup } from './components/AnnotationPopup.vue'
export { default as AnnotationMarker } from './components/AnnotationMarker.vue'
export { default as SettingsPanel } from './components/SettingsPanel.vue'
export { default as AgentationTooltip } from './components/AgentationTooltip.vue'
export { default as CheckboxField } from './components/CheckboxField.vue'
export { default as SwitchControl } from './components/SwitchControl.vue'
export { default as HelpTooltip } from './components/HelpTooltip.vue'

// Composables
export { useToolbarState } from './composables/use-toolbar-state'
export { useAnnotations } from './composables/use-annotations'
export { useAnimationPause } from './composables/use-animation-pause'
export { useMarkerAnimations } from './composables/use-marker-animations'
