// =============================================================================
// Toolbar icons for Feedback / Draw mode
// =============================================================================
// Stroke icons on a 24px viewBox, currentColor, 1.5 stroke — the same style
// as the inline icons in AgentationToolbar.vue.

import { defineComponent, h, type PropType } from 'vue'
import type { DrawShape } from '../../composables/draw/types'

const stroke = { stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const

function icon(name: string, children: () => ReturnType<typeof h>[]) {
  return defineComponent({
    name,
    props: { size: { type: Number, default: 24 } },
    setup(props) {
      return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, children())
    },
  })
}

export const IconFeedback = icon('IconFeedback', () => [
  h('path', { d: 'M5 7.25C5 6.01 6.01 5 7.25 5H16.75C17.99 5 19 6.01 19 7.25V14C19 15.24 17.99 16.25 16.75 16.25H12L8.25 19.25V16.25H7.25C6.01 16.25 5 15.24 5 14V7.25Z', ...stroke }),
])

export const IconPen = icon('IconPen', () => [
  h('path', { d: 'M15.25 5.75L18.25 8.75L9.5 17.5L5.5 18.5L6.5 14.5L15.25 5.75Z', ...stroke }),
  h('path', { d: 'M13.25 7.75L16.25 10.75', ...stroke }),
])

export const IconRectangle = icon('IconRectangle', () => [
  h('rect', { x: 5, y: 6.5, width: 14, height: 11, rx: 1.75, ...stroke }),
])

export const IconEllipse = icon('IconEllipse', () => [
  h('circle', { cx: 12, cy: 12, r: 6.75, ...stroke }),
])

export const IconLine = icon('IconLine', () => [
  h('path', { d: 'M6.5 17.5L17.5 6.5', ...stroke }),
])

export const IconArrow = icon('IconArrow', () => [
  h('path', { d: 'M6.5 17.5L17.5 6.5', ...stroke }),
  h('path', { d: 'M10.75 6.5H17.5V13.25', ...stroke }),
])

export const IconText = icon('IconText', () => [
  h('path', { d: 'M6.5 7.5V6H17.5V7.5', ...stroke }),
  h('path', { d: 'M12 6V18', ...stroke }),
  h('path', { d: 'M9.75 18H14.25', ...stroke }),
])

export const IconLayers = icon('IconLayers', () => [
  h('path', { d: 'M12 5L19 8.75L12 12.5L5 8.75L12 5Z', ...stroke }),
  h('path', { d: 'M5 12.25L12 16L19 12.25', ...stroke }),
  h('path', { d: 'M5 15.75L12 19.5L19 15.75', ...stroke }),
])

export const IconUndo = icon('IconUndo', () => [
  h('path', { d: 'M9.25 6.5L5.5 10.25L9.25 14', ...stroke }),
  h('path', { d: 'M5.5 10.25H14.25C16.6 10.25 18.5 12.15 18.5 14.5C18.5 16.85 16.6 18.75 14.25 18.75H11.5', ...stroke }),
])

export const IconRedo = icon('IconRedo', () => [
  h('path', { d: 'M14.75 6.5L18.5 10.25L14.75 14', ...stroke }),
  h('path', { d: 'M18.5 10.25H9.75C7.4 10.25 5.5 12.15 5.5 14.5C5.5 16.85 7.4 18.75 9.75 18.75H12.5', ...stroke }),
])

/**
 * Thickness. Without props: three lines of growing weight. With `width`: one
 * line drawn at that stroke width, so the button shows the chosen thickness
 * (the way the Shapes button shows the chosen shape). With `label`: that text
 * instead, for font sizes.
 */
export const IconThickness = defineComponent({
  name: 'IconThickness',
  props: {
    size: { type: Number, default: 24 },
    width: { type: Number, default: undefined },
    label: { type: String, default: undefined },
  },
  setup(props) {
    return () => {
      const svg = (children: ReturnType<typeof h>[]) =>
        h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, children)
      if (props.label) {
        return svg([
          h('text', {
            x: 12,
            y: 15.75,
            'text-anchor': 'middle',
            'font-size': props.label.length > 2 ? 10.5 : 12.5,
            'font-weight': 600,
            'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            fill: 'currentColor',
          }, props.label),
        ])
      }
      if (props.width) {
        return svg([
          h('path', { d: 'M5.5 12H18.5', stroke: 'currentColor', 'stroke-width': String(Math.min(props.width, 10)), 'stroke-linecap': 'round' }),
        ])
      }
      return svg([
        h('path', { d: 'M5.5 7H18.5', stroke: 'currentColor', 'stroke-width': '1', 'stroke-linecap': 'round' }),
        h('path', { d: 'M5.5 12H18.5', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }),
        h('path', { d: 'M5.5 17.25H18.5', stroke: 'currentColor', 'stroke-width': '3.5', 'stroke-linecap': 'round' }),
      ])
    }
  },
})

/** Six dots: the drag handle of a reorderable row. */
export const IconGrip = icon('IconGrip', () =>
  [7, 12, 17].flatMap((cy) => [
    h('circle', { cx: 9.5, cy, r: 1.25, fill: 'currentColor' }),
    h('circle', { cx: 14.5, cy, r: 1.25, fill: 'currentColor' }),
  ]),
)

/** Small chevron for the ▾ part of split buttons (10px viewBox). */
export const IconChevronDown = defineComponent({
  name: 'IconChevronDown',
  props: { size: { type: Number, default: 10 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 10 10', fill: 'none' }, [
      h('path', { d: 'M2.75 4L5 6.25L7.25 4', ...stroke }),
    ])
  },
})

/** Filled dot in the current draw colour, ringed so black and white still read. */
export const IconColorDot = defineComponent({
  name: 'IconColorDot',
  props: {
    size: { type: Number, default: 24 },
    color: { type: String, required: true },
  },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('circle', { cx: 12, cy: 12, r: 6.5, fill: props.color, stroke: 'currentColor', 'stroke-opacity': '0.35', 'stroke-width': '1.5' }),
    ])
  },
})

const SHAPE_ICONS = {
  rect: IconRectangle,
  ellipse: IconEllipse,
  line: IconLine,
  arrow: IconArrow,
} as const

/** The icon of a shape tool. */
export const IconShape = defineComponent({
  name: 'IconShape',
  props: {
    size: { type: Number, default: 24 },
    shape: { type: String as PropType<DrawShape>, required: true },
  },
  setup(props) {
    return () => h(SHAPE_ICONS[props.shape] ?? IconRectangle, { size: props.size })
  },
})
