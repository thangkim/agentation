<script setup lang="ts">
// =============================================================================
// DrawLayerView — one layer as SVG, in scene px
// =============================================================================
//
// Images use <image>; rect/ellipse/line/arrow/pen are SVG shapes; text uses
// <text> normally and a <foreignObject> editor while session.editingTextId
// is this layer. Rotation applies about the box centre. Hidden layers render
// nothing.
//
// The editor is a <textarea> (marked data-draw-text-editor) rather than a
// contenteditable: its value keeps newlines exactly, including a trailing one,
// and native undo works while typing.
//

import { computed, onBeforeUnmount } from 'vue'
import type { DrawLayer } from '../../composables/draw/types'
import { useDrawContext } from '../../composables/draw/use-draw-session'
import { measureTextLayout } from '../../composables/draw/use-draw-tools'
import { TEXT_FONT_FAMILY, TEXT_LINE_HEIGHT, arrowGeometry, smoothPath } from '../../composables/draw/geometry'

const props = defineProps<{ layer: DrawLayer }>()

const session = useDrawContext()
const { tools } = session

const transform = computed(() => {
  const l = props.layer
  if (!l.rotation) return undefined
  return `rotate(${l.rotation} ${l.x + l.width / 2} ${l.y + l.height / 2})`
})

const strokeAttrs = computed(() => ({
  fill: 'none',
  stroke: props.layer.style.color,
  'stroke-width': props.layer.style.strokeWidth,
  'stroke-linecap': 'round' as const,
  'stroke-linejoin': 'round' as const,
}))

const shapePaint = computed(() =>
  props.layer.style.fill
    ? { fill: props.layer.style.color, stroke: 'none' }
    : { ...strokeAttrs.value, 'stroke-linecap': 'butt' as const },
)

const penPath = computed(() => (props.layer.type === 'pen' ? smoothPath(props.layer.points) : ''))

const arrow = computed(() => {
  const l = props.layer
  if (l.type !== 'arrow') return null
  const g = arrowGeometry(l.points[0], l.points[1], l.style.strokeWidth)
  return { shaftEnd: g.shaftEnd, head: g.head.map(p => `${p.x},${p.y}`).join(' ') }
})

const editing = computed(() => session.editingTextId.value === props.layer.id)

const textLayout = computed(() =>
  props.layer.type === 'text' ? measureTextLayout(props.layer.text, props.layer.style.fontSize) : null,
)

const editorStyle = computed(() => ({
  width: `${props.layer.width + props.layer.style.fontSize}px`,
  height: `${props.layer.height + 2}px`,
  color: props.layer.style.color,
  fontSize: `${props.layer.style.fontSize}px`,
  fontFamily: TEXT_FONT_FAMILY,
  lineHeight: String(TEXT_LINE_HEIGHT),
}))

// The editor mounts during the pointerdown that placed the box; the browser
// moves focus after that event, so focus on the next frame.
let focusFrame = 0
let focused = false
function setEditor(node: unknown): void {
  const el = node as HTMLTextAreaElement | null
  if (!el) return
  cancelAnimationFrame(focusFrame)
  focusFrame = requestAnimationFrame(() => {
    if (!el.isConnected) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  })
}
onBeforeUnmount(() => cancelAnimationFrame(focusFrame))

function onInput(e: Event): void {
  tools.onEditorInput(props.layer.id, (e.target as HTMLTextAreaElement).value)
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    tools.commit()
  }
}

function onFocus(): void {
  focused = true
}

// Focus leaving for the toolbar or layers panel ends editing; the window
// losing focus (app switch) does not.
function onBlur(): void {
  if (!focused) return
  focused = false
  if (!document.hasFocus()) return
  if (session.editingTextId.value === props.layer.id) tools.finishEditing()
}
</script>

<template>
  <g v-if="props.layer.visible" :data-layer-id="props.layer.id" :transform="transform">
    <image
      v-if="props.layer.type === 'image'"
      :href="props.layer.src"
      :x="props.layer.x"
      :y="props.layer.y"
      :width="props.layer.width"
      :height="props.layer.height"
      preserveAspectRatio="none"
    />
    <rect
      v-else-if="props.layer.type === 'rect'"
      :x="props.layer.x"
      :y="props.layer.y"
      :width="props.layer.width"
      :height="props.layer.height"
      v-bind="shapePaint"
      stroke-linejoin="miter"
    />
    <ellipse
      v-else-if="props.layer.type === 'ellipse'"
      :cx="props.layer.x + props.layer.width / 2"
      :cy="props.layer.y + props.layer.height / 2"
      :rx="props.layer.width / 2"
      :ry="props.layer.height / 2"
      v-bind="shapePaint"
    />
    <g v-else-if="props.layer.type === 'line'" :transform="`translate(${props.layer.x} ${props.layer.y})`">
      <line
        :x1="props.layer.points[0].x"
        :y1="props.layer.points[0].y"
        :x2="props.layer.points[1].x"
        :y2="props.layer.points[1].y"
        v-bind="strokeAttrs"
      />
    </g>
    <g v-else-if="props.layer.type === 'arrow' && arrow" :transform="`translate(${props.layer.x} ${props.layer.y})`">
      <line
        :x1="props.layer.points[0].x"
        :y1="props.layer.points[0].y"
        :x2="arrow.shaftEnd.x"
        :y2="arrow.shaftEnd.y"
        v-bind="strokeAttrs"
      />
      <polygon
        :points="arrow.head"
        :fill="props.layer.style.color"
        :stroke="props.layer.style.color"
        stroke-width="1"
        stroke-linejoin="round"
      />
    </g>
    <path
      v-else-if="props.layer.type === 'pen'"
      :d="penPath"
      :transform="`translate(${props.layer.x} ${props.layer.y})`"
      v-bind="strokeAttrs"
    />
    <template v-else-if="props.layer.type === 'text'">
      <foreignObject
        v-if="editing"
        class="draw-text-editor-host"
        data-draw-text-editor
        :x="props.layer.x"
        :y="props.layer.y"
        :width="props.layer.width + props.layer.style.fontSize"
        :height="props.layer.height + 2"
      >
        <textarea
          :ref="setEditor"
          class="draw-text-editor"
          data-draw-text-editor
          :value="props.layer.text"
          :style="editorStyle"
          wrap="off"
          spellcheck="false"
          autocomplete="off"
          aria-label="Text"
          @input="onInput"
          @keydown="onKeyDown"
          @focus="onFocus"
          @blur="onBlur"
        />
      </foreignObject>
      <text
        v-else-if="textLayout"
        class="draw-text"
        :fill="props.layer.style.color"
        :font-size="props.layer.style.fontSize"
        :font-family="TEXT_FONT_FAMILY"
      >
        <tspan
          v-for="(line, i) in textLayout.lines"
          :key="i"
          :x="props.layer.x"
          :y="props.layer.y + textLayout.baseline + i * textLayout.lineHeight"
        >{{ line }}</tspan>
      </text>
    </template>
  </g>
</template>

<style scoped>
.draw-text-editor-host {
  overflow: visible;
  pointer-events: auto;
}
.draw-text-editor {
  display: block;
  box-sizing: content-box;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  resize: none;
  overflow: hidden;
  white-space: pre;
  font-weight: 400;
  letter-spacing: normal;
  caret-color: currentColor;
  pointer-events: auto;
}
.draw-text {
  white-space: pre;
  font-weight: 400;
}
</style>
