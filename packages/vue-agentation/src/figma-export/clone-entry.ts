// =============================================================================
// Figma export — Clone-only public entry (vue-agentation/figma-export/clone)
//
// The single import surface the standalone browser extension consumes. Exposes
// the clone build path + the shared packet contract (types, validator, limits,
// clipboard) WITHOUT pulling Vue, component-detection, or the HDS component map
// into the extension bundle.
//
// `@holistics/configs` (the token dictionary, via `recognizeTokensWithHds`) IS
// reachable from here by design — token recognition is kept so Figma variables
// still bind when the extension captures HDS-built pages. The extension chooses
// whether to inject it. The import-graph purity assertion permits
// `@holistics/configs` but forbids Vue / component-detection / hds-component-map.
// =============================================================================

// Packet contract (shared with the walker + the Figma plugin)
export type {
  FigmaExportPacket,
  FigmaExportNode,
  ComputedStyles,
  BoxSides,
  TokenRef,
  MappingHint,
  InstanceSize,
  NestedOverride,
  SlotOverride,
  RichTextContent,
  TextSegment,
  TextLine,
  TextLineItem,
} from './types'

export { FIGMA_EXPORT_LIMITS } from './limits'

export { validateFigmaExportPacket } from './packet-validation'
export type { ValidationResult as FigmaExportValidationResult } from './packet-validation'

export { writeFigmaExportToClipboard, formatFigmaExportClipboard } from './clipboard'

// Clone build path + the hook types the extension injects.
export { buildCloneExportPacket } from './clone-packet-builder'
export type {
  BuildCloneExportPacketInput,
  BuildCloneExportPacketResult,
} from './clone-packet-builder'
export type { RecognizeTokens, FetchExternalSvg } from './walk-dom'

// The HDS token recognizer (pulls `@holistics/configs`). The extension may
// inject this so HDS-built target sites still bind Figma variables; arbitrary
// sites simply yield empty tokens. Allowed in this entry by user decision.
export { recognizeTokensWithHds } from './token-recognition'
