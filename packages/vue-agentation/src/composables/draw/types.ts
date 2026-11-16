// =============================================================================
// Draw mode — scene and layer model (shared contract)
// =============================================================================
//
// Coordinates are "scene px": CSS pixels of the viewport at capture time. The
// screenshot layer sits at (0, 0) with width = innerWidth and height =
// innerHeight of the moment it was taken. Its image has natural size
// width × dpr by height × dpr, so pixel work maps scene px through `dpr`.
// Zoom and pan never change stored coordinates.
//
// Geometry of every layer:
//   - (x, y, width, height) is the UNROTATED box, top-left origin, scene px.
//   - rotation is in degrees, clockwise, about the box centre.
//   - Line, arrow and pen points are LOCAL px relative to (x, y). The box is
//     the bounding box of the points (for a curve, of its through-points). Resizing scales points with the box.
//   - Text: the box fits the rendered text; style.fontSize is the font size in
//     scene px. Scaling a text box by a corner scales fontSize with it.
//
// Order: layers[0] is the screenshot (bottom, locked, cannot be removed).
// The last layer is the top one. The layers panel lists them newest on top.
//

export type Point = { x: number; y: number }

export type Box = { x: number; y: number; width: number; height: number }

export type DrawLayerType = 'image' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'text'

/** Shapes offered by the Shapes split button. */
export type DrawShape = 'rect' | 'ellipse' | 'line' | 'arrow'

/** Every tool. Select, marquee and zoom are keyboard-only (V, M, Z). */
export type DrawTool = 'select' | 'marquee' | 'pen' | DrawShape | 'text' | 'zoom'

export type DrawStyle = {
  /** Stroke colour for shapes and pen; text colour for text; fill colour when `fill`. */
  color: string
  /** Stroke width in scene px: 1, 2, 4 or 8. */
  strokeWidth: number
  /** Rectangle and ellipse only: fill with `color` instead of stroking. */
  fill: boolean
  /** Text only, scene px. */
  fontSize: number
}

type LayerBase = {
  id: string
  name: string
  /** True once the user renamed the layer; text layers then stop showing their first words. */
  renamed?: boolean
  x: number
  y: number
  width: number
  height: number
  rotation: number
  visible: boolean
  locked: boolean
  style: DrawStyle
}

/**
 * Raster layer. `role` says where it came from:
 *   - screenshot: layer 0, the frozen viewport
 *   - cut: pixels lifted out of a marquee area (Cmd+X, or dragging it with Select)
 *   - image: pixels pasted (Cmd+V) or copied to a new layer (Cmd+J) from a marquee area
 */
export type ImageLayer = LayerBase & {
  type: 'image'
  role: 'screenshot' | 'cut' | 'image'
  /** PNG data URL. Natural size is width × dpr by height × dpr. */
  src: string
  /** Device pixel ratio the pixels were captured at. */
  dpr: number
}

export type ShapeLayer = LayerBase & { type: 'rect' | 'ellipse' }

export type LineLayer = LayerBase & {
  type: 'line' | 'arrow'
  /**
   * Local px, start first, end last; for arrows the head is at the end. Two
   * points make a straight line. More points make a smooth curve through all
   * of them (added by dragging the dot at the middle of a segment).
   */
  points: Point[]
}

export type PenLayer = LayerBase & {
  type: 'pen'
  /** Smoothed points in local px. */
  points: Point[]
}

export type TextLayer = LayerBase & {
  type: 'text'
  text: string
}

export type DrawLayer = ImageLayer | ShapeLayer | LineLayer | PenLayer | TextLayer

/**
 * Pixel selection (the M tool): one rectangle on one image layer, in scene px
 * (unrotated, axis aligned, snapped to whole image pixels). Only one at a time.
 * It is tied to that layer, survives tool changes, and is part of undo.
 */
export type DrawMarquee = { layerId: string } & Box

/**
 * A tool's pointer handlers. The stage converts each event's position to
 * scene px and calls the handler for the current tool. Space-pan, Z-zoom and
 * wheel zoom are handled by the stage before any tool sees the event.
 */
export type DrawToolHandler = {
  onPointerDown?: (e: PointerEvent, p: Point) => void
  onPointerMove?: (e: PointerEvent, p: Point) => void
  onPointerUp?: (e: PointerEvent, p: Point) => void
  onDoubleClick?: (e: MouseEvent, p: Point) => void
  /** Esc mid-gesture: drop the gesture and restore what it changed. True if one was open. */
  onCancel?: () => boolean
  /** CSS cursor while this tool is active and nothing else overrides it. */
  cursor?: () => string
}

/** Default style for the next mark. Red reads on almost any screenshot. */
export const DEFAULT_DRAW_STYLE: DrawStyle = {
  color: '#ff383c',
  strokeWidth: 4,
  fill: false,
  fontSize: 20,
}

export const STROKE_WIDTHS = [1, 2, 4, 8] as const

/** Swatches offered by the Colour popover. */
export const DRAW_COLORS = [
  '#ff383c', // red
  '#ff8d28', // orange
  '#ffcc00', // yellow
  '#34c759', // green
  '#0088ff', // blue
  '#6155f5', // indigo
  '#cb30e0', // purple
  '#000000',
  '#ffffff',
] as const

export const DRAW_FONT_SIZES = [12, 16, 20, 28, 40, 64] as const

/** Width of the left layers panel, px. */
export const DRAW_PANEL_WIDTH = 260

/** Gap kept between the bottom of the fitted image and the toolbar, px. */
export const DRAW_TOOLBAR_GUTTER = 16

/** Base names used to number new layers: "Rectangle 1", "Arrow 2", "Cut 1". */
export const LAYER_BASE_NAMES: Record<DrawLayerType | 'cut', string> = {
  image: 'Image',
  cut: 'Cut',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  arrow: 'Arrow',
  pen: 'Drawing',
  text: 'Text',
}
