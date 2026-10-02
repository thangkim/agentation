// =============================================================================
// Figma export — Validation limits
//
// Hard caps applied by packet-validation.ts on the source side, and mirrored
// by the Figma plugin on the destination side. Both surfaces ship together;
// if these change, the plugin republishes in the same change.
// =============================================================================

export const FIGMA_EXPORT_LIMITS = {
  nodesMax: 2000,
  depthMax: 32,
  textMax: 1500,
  imageBytesMax: 2_000_000,
  // Workflow diagrams + dashboard illustrations easily run 200–500 KB once
  // the SVG contains many paths. Cap at 1MB to leave room for those while
  // still bounding pathological packets.
  svgMax: 1_000_000,
  packetBytesMax: 16_000_000,
} as const
