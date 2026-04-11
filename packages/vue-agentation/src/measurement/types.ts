// =============================================================================
// Measurement Types — Ported from mesurer with AI-ready extensions (AD-5)
// =============================================================================

// =============================================================================
// Core Geometry Types
// =============================================================================

export type Point = {
  x: number
  y: number
}

export type Rect = {
  left: number
  top: number
  width: number
  height: number
}

export type NormalizedRect = {
  left: number
  top: number
  width: number
  height: number
}

export type BoxEdges = {
  top: number
  right: number
  bottom: number
  left: number
}

// =============================================================================
// Measurement Types
// =============================================================================

export type Measurement = {
  id: string
  rect: Rect
  normalizedRect: NormalizedRect
  elementRef?: HTMLElement | null
  originRect?: Rect
  deltaX: number
  deltaY: number
  snapped?: boolean
}

export type InspectMeasurement = {
  id: string
  rect: Rect
  paddingRect: Rect
  marginRect: Rect
  padding: BoxEdges
  margin: BoxEdges
  label: string
  elementRef?: HTMLElement | null
  originRect?: Rect
}

// =============================================================================
// Guide Types
// =============================================================================

export type Guide = {
  id: string
  orientation: 'vertical' | 'horizontal'
  position: number
}

export type GuidePreview = {
  orientation: 'vertical' | 'horizontal'
  position: number
}

// =============================================================================
// Distance Types
// =============================================================================

export type DistanceOverlay = {
  id: string
  rectA: Rect
  rectB: Rect
  normalizedRectA: NormalizedRect
  normalizedRectB: NormalizedRect
  elementRefA?: HTMLElement | null
  elementRefB?: HTMLElement | null
  horizontal: {
    x1: number
    x2: number
    y: number
    value: number
  } | null
  vertical: {
    y1: number
    y2: number
    x: number
    value: number
  } | null
  connectors: Array<{
    x1: number
    y1: number
    x2: number
    y2: number
  }>
}

export type OptionContainerLines = {
  top: { y1: number; y2: number; x: number; value: number }
  bottom: { y1: number; y2: number; x: number; value: number }
  left: { x1: number; x2: number; y: number; value: number }
  right: { x1: number; x2: number; y: number; value: number }
}

// Legacy Distance type (for backwards compatibility with export format)
export type Distance = {
  id: string
  fromId: string
  toId: string
  distance: number
  axis: 'x' | 'y'
  line: { x1: number; y1: number; x2: number; y2: number }
}

// =============================================================================
// Option/Target Types
// =============================================================================

export type OptionTarget = {
  rect: Rect
  element?: HTMLElement | null
  guideId?: string
}

export type ToolMode = 'none' | 'select' | 'guides'

// =============================================================================
// State Types
// =============================================================================

export type MeasurementState = {
  measurements: InspectMeasurement[]
  guides: Guide[]
  distances: Distance[]
}

// =============================================================================
// AI-Ready Export Types (Phase 7)
// =============================================================================

export type MeasurementExport = {
  version: 1
  timestamp: number
  page: string
  measurements: Array<{
    id: string
    rect: Rect
    elementType: string
    textContent?: string
    componentPath?: string
    semanticRole?: string
    cssClasses?: string[]
  }>
  guides: Guide[]
  distances: Array<{ from: string; to: string; distance: number; axis: 'x' | 'y' }>
}

export function toExportFormat(state: MeasurementState, page: string): MeasurementExport {
  return {
    version: 1,
    timestamp: Date.now(),
    page,
    measurements: state.measurements.map(m => ({
      id: m.id,
      rect: m.rect,
      elementType: m.elementRef?.tagName.toLowerCase() || 'unknown',
      textContent: m.elementRef?.textContent?.trim().slice(0, 100) || undefined,
      componentPath: m.label,
      semanticRole: m.elementRef?.getAttribute('role') || undefined,
      cssClasses: m.elementRef?.className
        ? String(m.elementRef.className).split(/\s+/).filter(Boolean).slice(0, 5)
        : undefined,
    })),
    guides: state.guides,
    distances: state.distances.map(d => ({
      from: d.fromId,
      to: d.toId,
      distance: d.distance,
      axis: d.axis,
    })),
  }
}
