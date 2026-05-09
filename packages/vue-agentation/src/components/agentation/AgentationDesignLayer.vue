<script setup lang="ts">
/**
 * Design layer — blank canvas backdrop, wireframe notice, layout-mode overlay,
 * and rearrange overlay. Extracted from Agentation.vue. Behavior unchanged.
 */
import DesignMode from '../DesignMode.vue'
import RearrangeOverlay from '../RearrangeOverlay.vue'
import designStyles from '../../styles/design-mode.module.scss'
import type {
  ComponentType,
  DesignPlacement,
  RearrangeState,
} from '../../utils/design-mode-types'

interface Props {
  isDesignMode: boolean
  designOverlayExiting: boolean
  isDarkMode: boolean

  // Blank canvas
  canvasReady: boolean
  canvasOpacity: number
  designInteracting: boolean
  blankCanvas: boolean

  // Design mode
  designPlacements: DesignPlacement[]
  activeDesignComponent: ComponentType | null
  designDeselectSignal: number
  designClearSignal: number

  // Rearrange
  rearrangeState: RearrangeState | null
  rearrangeDeselectSignal: number
  rearrangeClearSignal: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:canvas-opacity': [value: number]
  'wireframe-start-over': []

  // Design mode events
  'update:placements': [placements: DesignPlacement[]]
  'update:active-component': [type: ComponentType | null]
  'design-interaction-change': [active: boolean]
  'design-selection-change': [ids: Set<string>, isShift: boolean]
  'design-drag-move': [dx: number, dy: number]
  'design-drag-end': [dx: number, dy: number, committed: boolean]
  'annotate-placement': [id: string, comment: string]
  'clear-placement-annotation': [id: string]

  // Rearrange events
  'update:rearrange-state': [state: RearrangeState]
  'rearrange-selection-change': [ids: Set<string>, isShift: boolean]
  'rearrange-drag-move': [dx: number, dy: number]
  'rearrange-drag-end': [dx: number, dy: number, committed: boolean]
}>()

function onCanvasOpacityInput(e: Event) {
  emit('update:canvas-opacity', Number((e.target as HTMLInputElement).value))
}
</script>

<template>
  <!-- Blank canvas backdrop -->
  <div
    v-if="isDesignMode || designOverlayExiting"
    :class="[
      designStyles.blankCanvas,
      canvasReady ? designStyles.visible : '',
      designInteracting ? designStyles.gridActive : '',
    ]"
    :style="{ '--canvas-opacity': String(canvasOpacity) } as Record<string, string>"
    data-feedback-toolbar
  />

  <!-- Wireframe notice -->
  <div
    v-if="isDesignMode && blankCanvas && canvasReady"
    :class="designStyles.wireframeNotice"
    data-feedback-toolbar
  >
    <div :class="designStyles.wireframeOpacityRow">
      <span :class="designStyles.wireframeOpacityLabel">Toggle Opacity</span>
      <input
        type="range"
        :class="designStyles.wireframeOpacitySlider"
        min="0"
        max="1"
        step="0.01"
        :value="canvasOpacity"
        @input="onCanvasOpacityInput"
      />
    </div>
    <div :class="designStyles.wireframeNoticeTitleRow">
      <span :class="designStyles.wireframeNoticeTitle">Wireframe Mode</span>
      <span :class="designStyles.wireframeNoticeDivider" />
      <button
        :class="designStyles.wireframeStartOver"
        @click="emit('wireframe-start-over')"
      >
        Start Over
      </button>
    </div>
    Drag components onto the canvas.<br />Copied output will only include the wireframed layout.
  </div>

  <!-- Layout mode overlay -->
  <DesignMode
    v-if="isDesignMode || designOverlayExiting"
    :placements="designPlacements"
    :active-component="designOverlayExiting ? null : activeDesignComponent"
    :is-dark-mode="isDarkMode"
    :exiting="designOverlayExiting"
    :passthrough="!activeDesignComponent"
    :extra-snap-rects="rearrangeState?.sections.map(s => s.currentRect)"
    :deselect-signal="designDeselectSignal"
    :clear-signal="designClearSignal"
    :wireframe="blankCanvas"
    @update:placements="(p: DesignPlacement[]) => emit('update:placements', p)"
    @update:active-component="(t: ComponentType | null) => emit('update:active-component', t)"
    @interaction-change="(active: boolean) => emit('design-interaction-change', active)"
    @selection-change="(ids: Set<string>, isShift: boolean) => emit('design-selection-change', ids, isShift)"
    @drag-move="(dx: number, dy: number) => emit('design-drag-move', dx, dy)"
    @drag-end="(dx: number, dy: number, c: boolean) => emit('design-drag-end', dx, dy, c)"
    @annotate-placement="(id: string, comment: string) => emit('annotate-placement', id, comment)"
    @clear-placement-annotation="(id: string) => emit('clear-placement-annotation', id)"
  />

  <!-- Rearrange overlay -->
  <RearrangeOverlay
    v-if="(isDesignMode || designOverlayExiting) && rearrangeState"
    :rearrange-state="rearrangeState"
    :is-dark-mode="isDarkMode"
    :exiting="designOverlayExiting"
    :blank-canvas="blankCanvas"
    :extra-snap-rects="designPlacements.map(p => ({ x: p.x, y: p.y, width: p.width, height: p.height }))"
    :deselect-signal="rearrangeDeselectSignal"
    :clear-signal="rearrangeClearSignal"
    @change="(state: RearrangeState) => emit('update:rearrange-state', state)"
    @selection-change="(ids: Set<string>, isShift: boolean) => emit('rearrange-selection-change', ids, isShift)"
    @drag-move="(dx: number, dy: number) => emit('rearrange-drag-move', dx, dy)"
    @drag-end="(dx: number, dy: number, c: boolean) => emit('rearrange-drag-end', dx, dy, c)"
  />
</template>
