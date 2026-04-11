// =============================================================================
// Measurement Types — AI-ready from day 1 (AD-5)
// =============================================================================

export type Rect = {
  left: number
  top: number
  width: number
  height: number
}

export type Measurement = {
  id: string
  rect: Rect
  /** Runtime DOM reference — not serialized */
  elementRef?: HTMLElement

  // [AI-READY] Semantic fields for Phase 7 consumption
  elementType: string
  textContent?: string
  componentPath?: string
  semanticRole?: string
  cssClasses?: string[]
}

export type Guide = {
  id: string
  orientation: 'vertical' | 'horizontal'
  position: number
}

export type Distance = {
  id: string
  fromId: string
  toId: string
  distance: number
  axis: 'x' | 'y'
  /** Line coordinates for rendering */
  line: { x1: number; y1: number; x2: number; y2: number }
}

export type MeasurementState = {
  measurements: Measurement[]
  guides: Guide[]
  distances: Distance[]
}

// Export format for AI consumption (Phase 7)
export type MeasurementExport = {
  version: 1
  timestamp: number
  page: string
  measurements: Array<Omit<Measurement, 'elementRef'>>
  guides: Guide[]
  distances: Array<{ from: string; to: string; distance: number; axis: 'x' | 'y' }>
}

export function toExportFormat(state: MeasurementState, page: string): MeasurementExport {
  return {
    version: 1,
    timestamp: Date.now(),
    page,
    measurements: state.measurements.map(({ elementRef, ...rest }) => rest),
    guides: state.guides,
    distances: state.distances.map(d => ({
      from: d.fromId,
      to: d.toId,
      distance: d.distance,
      axis: d.axis,
    })),
  }
}
