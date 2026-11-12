<script setup lang="ts">
// =============================================================================
// DrawStage — the frozen screenshot and every mark, zoomed and panned
// (contract; phase 2 implements)
// =============================================================================
//
// A fixed element right of the layers panel that takes every pointer and
// wheel event while Draw mode is on. One SVG holds a group transformed by the
// view (translate(panX, panY) scale(zoom)); each layer renders through
// DrawLayerView inside it. Overlays that need constant on-screen size (the
// transform box, the marquee) render above the SVG in stage px.
//
// Pointer routing: Space-drag pans and the Zoom tool zooms (handled here);
// everything else goes to session.handlerFor(session.tool) in scene px.
//

import { onMounted, onBeforeUnmount } from 'vue'
import { useDrawContext } from '../../composables/draw/use-draw-session'
import DrawLayerView from './DrawLayerView.vue'
import DrawTransformBox from './DrawTransformBox.vue'
import DrawMarqueeOverlay from './DrawMarqueeOverlay.vue'

const session = useDrawContext()
const { view, scene } = session

let el: HTMLElement | null = null
function setEl(node: unknown) {
  el = node as HTMLElement | null
  view.stageEl.value = el
}
onMounted(() => { view.stageEl.value = el })
onBeforeUnmount(() => { view.stageEl.value = null })
</script>

<template>
  <div :ref="setEl" class="draw-stage" data-agentation-draw-stage>
    <svg class="draw-stage-svg">
      <g :transform="`translate(${view.panX.value} ${view.panY.value}) scale(${view.zoom.value})`">
        <DrawLayerView v-for="layer in scene.layers.value" :key="layer.id" :layer="layer" />
      </g>
    </svg>
    <DrawMarqueeOverlay />
    <DrawTransformBox />
  </div>
</template>

<style scoped>
.draw-stage {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 260px;
  z-index: 100004;
  overflow: hidden;
  background: #e8e8e8;
  touch-action: none;
}
.draw-stage-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
