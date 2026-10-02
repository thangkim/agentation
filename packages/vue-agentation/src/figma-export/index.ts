// =============================================================================
// Figma export — Public surface
// =============================================================================

export type {
  FigmaExportPacket,
  FigmaExportNode,
  ComputedStyles,
  BoxSides,
  TokenRef,
  MappingHint,
  NestedOverride,
  SlotOverride,
  RichTextContent,
  TextSegment,
  TextLine,
  TextLineItem,
} from './types'

export { FIGMA_EXPORT_LIMITS } from './limits'

export {
  validateFigmaExportPacket,
} from './packet-validation'
export type { ValidationResult as FigmaExportValidationResult } from './packet-validation'

export { findRegisteredMapping, HDS_COMPONENT_MAP } from './hds-component-map'
export type { ComponentMapEntry, PropMapping } from './hds-component-map'
export { HDS_ICON_LIBRARY } from './hds-icon-library'
export { HDS_ICON_NAME_ALIASES } from './hds-icon-name-aliases'

// The walker, packet-builder, and clipboard helpers are implementation details
// of `useFigmaExport` (source side) and are not re-exported from this barrel.
// Re-exporting them would drag `handoff/` into the Figma plugin's typecheck
// graph for no consumer benefit.
