<script setup lang="ts">
/**
 * Design layer — blank canvas backdrop, wireframe notice, layout-mode overlay,
 * and rearrange overlay. Extracted from Agentation.vue. Behavior unchanged.
 */
import DesignMode from '../DesignMode.vue'
import RearrangeOverlay from '../RearrangeOverlay.vue'
import type {
  ComponentType,
  DesignPlacement,
  RearrangeState,
} from '../../utils/design-mode-types'

interface Props {
  isDesignMode: boolean
  designOverlayExiting: boolean
  isDarkMode: boolean

  /* Blank canvas */
  canvasReady: boolean
  canvasOpacity: number
  designInteracting: boolean
  blankCanvas: boolean

  /* Design mode */
  designPlacements: DesignPlacement[]
  activeDesignComponent: ComponentType | null
  designDeselectSignal: number
  designClearSignal: number

  /* Rearrange */
  rearrangeState: RearrangeState | null
  rearrangeDeselectSignal: number
  rearrangeClearSignal: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:canvas-opacity': [value: number]
  'wireframe-start-over': []

  /* Design mode events */
  'update:placements': [placements: DesignPlacement[]]
  'update:active-component': [type: ComponentType | null]
  'design-interaction-change': [active: boolean]
  'design-selection-change': [ids: Set<string>, isShift: boolean]
  'design-drag-move': [dx: number, dy: number]
  'design-drag-end': [dx: number, dy: number, committed: boolean]
  'annotate-placement': [id: string, comment: string]
  'clear-placement-annotation': [id: string]

  /* Rearrange events */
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
      'adl-blank-canvas',
      canvasReady ? 'adl-visible' : '',
      designInteracting ? 'adl-grid-active' : '',
    ]"
    :style="{ '--canvas-opacity': String(canvasOpacity) } as Record<string, string>"
    data-feedback-toolbar
  />

  <!-- Wireframe notice -->
  <div
    v-if="isDesignMode && blankCanvas && canvasReady"
    class="adl-wireframe-notice"
    data-feedback-toolbar
  >
    <div class="adl-wireframe-opacity-row">
      <span class="adl-wireframe-opacity-label">Toggle Opacity</span>
      <input
        type="range"
        class="adl-wireframe-opacity-slider"
        min="0"
        max="1"
        step="0.01"
        :value="canvasOpacity"
        @input="onCanvasOpacityInput"
      />
    </div>
    <div class="adl-wireframe-notice-title-row">
      <span class="adl-wireframe-notice-title">Wireframe Mode</span>
      <span class="adl-wireframe-notice-divider" />
      <button
        class="adl-wireframe-start-over"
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

<style scoped>
/* =============================================================================
   Blank Canvas Backdrop
   ============================================================================= */

.adl-blank-canvas {
  position: fixed;
  inset: 0;
  z-index: 99994; /* below overlay but above page */
  background: #fff;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.25s ease;

  &.adl-visible {
    opacity: var(--canvas-opacity, 1);
    pointer-events: auto;
  }

  /* Dot grid — subtle when idle, brighter when interacting */
  &::after {
    content: "";
    position: absolute;
    inset: 0;
    background-image:
      radial-gradient(circle, rgba(0, 0, 0, 0.08) 1px, transparent 1px);
    background-size: 24px 24px;
    background-position: 12px 12px;
    pointer-events: none;
    transition: opacity 0.2s ease;
  }

  &.adl-grid-active::after {
    opacity: 1;
    background-image:
      radial-gradient(circle, rgba(0, 0, 0, 0.22) 1px, transparent 1px);
  }
}

/* =============================================================================
   Wireframe Notice (bottom-left hint)
   ============================================================================= */

.adl-wireframe-notice {
  position: fixed;
  bottom: 16px;
  left: 24px;
  z-index: 99995;
  font-size: 9.5px;
  font-weight: 400;
  color: rgba(0, 0, 0, 0.4);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: auto;
  animation: adl-overlay-fade-in 0.3s ease;
  line-height: 1.5;
  max-width: 280px;
}

.adl-wireframe-opacity-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.adl-wireframe-opacity-label {
  font-size: 9px;
  font-weight: 500;
  color: rgba(0, 0, 0, 0.32);
  letter-spacing: 0.02em;
  white-space: nowrap;
  user-select: none;
}

.adl-wireframe-opacity-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 56px;
  height: 4px;
  background: rgba(0, 0, 0, 0.08);
  border-radius: 2px;
  outline: none;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease;

  &:hover {
    background: rgba(0, 0, 0, 0.13);
  }

  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #f97316;
    cursor: pointer;
    transition: background 0.15s ease;
  }

  /* CSS relative color syntax replaces color.adjust(#f97316, $lightness: -8%) */
  &::-webkit-slider-thumb:hover {
    background: hsl(from #f97316 h s calc(l - 8%));
  }

  &::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #f97316;
    border: none;
    cursor: pointer;
  }

  &::-moz-range-track {
    background: rgba(0, 0, 0, 0.08);
    height: 4px;
    border-radius: 2px;
  }
}

.adl-wireframe-notice-title-row {
  display: flex;
  align-items: center;
  gap: 0;
  margin-bottom: 2px;
}

.adl-wireframe-notice-title {
  font-weight: 600;
  color: rgba(0, 0, 0, 0.55);
}

.adl-wireframe-notice-divider {
  width: 1px;
  height: 8px;
  background: rgba(0, 0, 0, 0.12);
  margin: 0 8px;
  flex-shrink: 0;
}

.adl-wireframe-start-over {
  font-size: 9.5px;
  font-weight: 500;
  color: rgba(0, 0, 0, 0.35);
  cursor: pointer;
  background: none;
  border: none;
  padding: 0;
  font-family: inherit;
  text-decoration: none;
  transition: color 0.12s ease;
  white-space: nowrap;

  &:hover {
    color: rgba(0, 0, 0, 0.6);
  }
}

/* =============================================================================
   Animations
   ============================================================================= */

@keyframes adl-overlay-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}
</style>
