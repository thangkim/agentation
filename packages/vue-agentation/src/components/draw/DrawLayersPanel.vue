<script setup lang="ts">
// =============================================================================
// DrawLayersPanel — left-docked list of layers (contract; phase 4 implements)
// =============================================================================
//
// One flat list, newest on top; the bottom row is the locked screenshot.
// Fixed to the left edge, DRAW_PANEL_WIDTH wide, full height.
//

import { useDrawContext } from '../../composables/draw/use-draw-session'

const session = useDrawContext()
void session
</script>

<template>
  <aside class="draw-layers-panel" data-agentation-draw-panel />
</template>

<style scoped>
.draw-layers-panel {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  width: 260px;
  z-index: 100005;
  background: #1a1a1a;
}
</style>
