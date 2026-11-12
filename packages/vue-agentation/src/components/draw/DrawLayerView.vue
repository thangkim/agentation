<script setup lang="ts">
// =============================================================================
// DrawLayerView — one layer as SVG, in scene px (contract; phase 3 implements)
// =============================================================================
//
// Images use <image>; rect/ellipse/line/arrow/pen are SVG shapes; text uses
// <text> normally and a <foreignObject> editor while session.editingTextId
// is this layer. Rotation applies about the box centre. Hidden layers render
// nothing.
//

import type { DrawLayer } from '../../composables/draw/types'

const props = defineProps<{ layer: DrawLayer }>()
</script>

<template>
  <g v-if="props.layer.visible" :data-layer-id="props.layer.id">
    <image
      v-if="props.layer.type === 'image'"
      :href="props.layer.src"
      :x="props.layer.x"
      :y="props.layer.y"
      :width="props.layer.width"
      :height="props.layer.height"
      preserveAspectRatio="none"
    />
  </g>
</template>
