// =============================================================================
// vue-agentation — Public API
// =============================================================================

// Package version — mirrors React's __VERSION__ build-time injection
export const VERSION = '0.1.0'

// Types
export type { Annotation, AppContext, Session, SessionWithAnnotations, ThreadMessage } from './types'
export type { VueComponentInfo, VueDetectionConfig } from './utils/vue-detection'
export type { OutputDetailLevel, VueComponentMode } from './utils/generate-output'

// Utils
export {
  identifyElement,
  identifyAnimationElement,
  getElementPath,
  getNearbyText,
  getNearbyElements,
  getElementClasses,
  getComputedStylesSnapshot,
  getDetailedComputedStyles,
  getForensicComputedStyles,
  parseComputedStylesString,
  getAccessibilityInfo,
  getFullElementPath,
  // Shadow DOM support
  isInShadowDOM,
  getShadowHost,
  closestCrossingShadow,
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
  getStorageKey,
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
  captureElementWithBands,
  captureRegionPng,
  type ViewportRegion,
  type CaptureWithBandsOpts,
  type CaptureWithBandsResult,
} from './utils/screenshot'

export {
  getSourceLocation,
  findNearestComponentSource,
  formatSourceLocation,
  getSourceLocations,
  getComponentHierarchy,
  checkSourceLocationSupport,
  detectSourceFile,
  detectVueApp,
} from './utils/source-location'
export type { SourceLocation, SourceLocationResult, SourceLocationNotFoundReason } from './utils/source-location'
export { MARKDOWN_SOURCE_ATTR, MARKDOWN_LINES_ATTR, detectMarkdownSource } from './utils/markdown-source'

// Extension API types
export type { AgentationInspector, InspectorResult, AgentationMode } from './extension-api'

// Extension API
export { AGENTATION_MODES } from './extension-api'

// Icons
export * from './components/icons'

// Components
export { default as Agentation } from './components/Agentation.vue'
export { default as AgentationWithInspectPanel } from './components/AgentationWithInspectPanel.vue'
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
export { useInspectPanel } from './composables/use-inspect-panel'
export type { CustomCssProperty, CustomPropertyType, RegisteredEntry } from './composables/use-inspect-panel'

// Types
export type { CssChangeSummary } from './utils/generate-output'

// =============================================================================
// Handoff (DevMode-style box-model + spec card)
// =============================================================================

export {
  HANDOFF_SECTION_TYPES,
  DEFAULT_HANDOFF_PREFERENCES,
  HANDOFF_LIMITS,
} from './handoff/types'
export type {
  HandoffSectionType,
  HandoffSection,
  HandoffSectionProperty,
  HandoffMatchedClass,
  HandoffMatchedToken,
  HandoffBoxSides,
  HandoffComputedStyles,
  HandoffBoxModel,
  HandoffElementContext,
  HandoffNote,
  HandoffPreferences,
  HandoffPacket,
  HandoffPacketViewport,
  BandSet,
  BandTreeNode,
  BandSides,
  BuildBandTreeOpts,
} from './handoff/types'

export {
  computeBandSet,
  detectGapRects,
  buildBandTree,
} from './handoff/bands-geometry'

export { default as HandoffBandsOverlay } from './components/handoff/HandoffBandsOverlay.vue'
export { default as HandoffBandSetLayer } from './components/handoff/HandoffBandSetLayer.vue'

export {
  buildHandoffPacket,
  serializeHandoffPacket,
} from './handoff/packet'
export type { BuildHandoffPacketInput } from './handoff/packet'

export {
  pathnameToHandoffSlug,
  handoffPacketUrlForPathname,
  handoffMarkdownUrlForSlug,
  handoffDocsHrefForPathname,
} from './handoff/prod-paths'

export {
  validateHandoffPacket,
} from './handoff/packet-validation'

export {
  hasProdHandoffDocForPathname,
  loadProdHandoffForPathname,
  loadProdNotesForPathname,
} from './handoff/load-prod-notes'
export type { LoadProdNotesResult } from './handoff/load-prod-notes'

export {
  loadDraft as loadHandoffDraft,
  saveDraft as saveHandoffDraft,
  clearDraft as clearHandoffDraft,
  getStorageKey as getHandoffStorageKey,
  HandoffStorageQuotaError,
} from './handoff/storage'
export type { HandoffDraft } from './handoff/storage'

export { useHandoffDraft } from './composables/use-handoff-draft'
export type {
  AddHandoffNoteInput,
  ScreenshotMeta as HandoffScreenshotMeta,
  UseHandoffDraftReturn,
} from './composables/use-handoff-draft'

export { matchTailwindClasses } from './handoff/tailwind-match'
export { recognizeSemanticTokens } from './handoff/design-system-context'
export { detectComponent, extractComponentProps } from './handoff/component-detection'
export { getHandoffBoxModel } from './handoff/box-model'
export { getElementContext } from './handoff/element-context'
export type { GetElementContextOptions } from './handoff/element-context'

// =============================================================================
// Figma export — packet contract travelling from source pipeline to plugin
// =============================================================================

export {
  FIGMA_EXPORT_LIMITS,
  validateFigmaExportPacket,
  HDS_ICON_LIBRARY,
  HDS_ICON_NAME_ALIASES,
} from './figma-export'
export type {
  FigmaExportPacket,
  FigmaExportNode,
  ComputedStyles as FigmaExportComputedStyles,
  BoxSides as FigmaExportBoxSides,
  TokenRef as FigmaExportTokenRef,
  MappingHint as FigmaExportMappingHint,
  SlotOverride as FigmaExportSlotOverride,
  FigmaExportValidationResult,
} from './figma-export'

// =============================================================================
// Adapter API (Phase 03A — Cloudflare D1 + Pages Functions)
// =============================================================================

// Composables (Phase 03B — production feedback)
export { useAgentationClient } from './composables/use-agentation-client'
export { useReviewer } from './composables/use-reviewer'
export {
  useAgentationContext,
  captureAnnotationContext,
  captureAnnotationScreenshot,
  captureAppContext,
} from './composables/use-annotation-context'
export type {
  AnnotationContextSnapshot,
  CaptureAnnotationContextInput,
  CaptureScreenshotInput,
  CaptureScreenshotResult,
} from './composables/use-annotation-context'
export { useFeedbackPolling } from './composables/use-feedback-polling'
export { useAuthReplay } from './composables/use-auth-replay'

// Figma export — copy DOM subtrees as FigmaExportPackets for paste into the
// Holistics Design Figma plugin.
export { useFigmaExport } from './composables/use-figma-export'
export type {
  FigmaExportPreferences,
  UseFigmaExportOptions,
  UseFigmaExportReturn,
} from './composables/use-figma-export'

// Components (Phase 03B — production feedback)
export { default as FeedbackOverlay } from './components/feedback/FeedbackOverlay.vue'
export { default as LoginModal } from './components/feedback/LoginModal.vue'
export { default as AnnotationContextChip } from './components/feedback/AnnotationContextChip.vue'

export { createAgentationClient } from './sync/client-factory'
export { CloudflareAdapter } from './sync/adapters/cloudflare-adapter'
export {
  AdapterNotConfigured,
  AuthRequiredError,
  PermissionDeniedError,
  RemixNotSupported,
} from './sync/adapter-types'
export type {
  AdapterKind,
  AgentationClient,
  AgentationClientConfig,
  AnnotationFilter,
  AuthAdapter,
  FeedbackStatus,
  LoginCredentials,
  PersistenceAdapter,
  RemixDispatchResult,
  RemixRequest,
  Reviewer,
  RoleId,
  SessionContext,
  SessionKey,
  SessionRecord,
  Unsubscribe,
} from './sync/adapter-types'

// Inspect panel (tabs, HDS token dropdowns)
export * from './control-panel/exports'
