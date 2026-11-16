<script setup lang="ts">
// =============================================================================
// DrawTransformBox — selection outline and handles
// =============================================================================
//
// Shapes, pen paths and images: 8 resize handles and a rotate handle. Text: a
// dashed box with 4 corner handles and a rotate handle. Several selected
// layers: one box around all of them (move only). Also the box-select rubber
// band and a hover outline under the Select tool. Renders in stage px so
// handles keep their size at any zoom.
//
// A selected or hovered line or arrow shows its points instead: a solid dot per
// point and a lighter one at the middle of each segment. Dragging a middle dot
// adds a point there and bends the line through it (tools do the hit testing).
//
// Visual only: the stage routes every pointer event to the tools, which
// hit-test these handles themselves (geometry.hitHandle).
//

import { computed } from 'vue'
import type { Box, Point } from '../../composables/draw/types'
import { useDrawContext } from '../../composables/draw/use-draw-session'
import { HANDLE_DIR, HANDLE_SIZE, ROTATE_HANDLE_OFFSET } from '../../composables/draw/geometry'

const session = useDrawContext()
const { view, tools, scene } = session

function stageBox(b: Box, rotation = 0): Record<string, string> {
  const z = view.zoom.value
  const style: Record<string, string> = {
    left: `${b.x * z + view.panX.value}px`,
    top: `${b.y * z + view.panY.value}px`,
    width: `${b.width * z}px`,
    height: `${b.height * z}px`,
  }
  if (rotation) style.transform = `rotate(${rotation}deg)`
  return style
}

const selection = computed(() => {
  const f = tools.frame.value
  if (!f || f.bare) return null
  return {
    style: stageBox(f.box, f.rotation),
    dashed: f.dashed,
    rotate: f.rotate && !tools.gesturing.value,
    handles: tools.gesturing.value
      ? []
      : f.handles.map(h => {
          const { hx, hy } = HANDLE_DIR[h]
          return { id: h, style: { left: `${((1 + hx) / 2) * 100}%`, top: `${((1 + hy) / 2) * 100}%` } }
        }),
  }
})

const hover = computed(() => {
  const id = tools.hoverId.value
  if (!id || session.tool.value !== 'select' || tools.gesturing.value) return null
  const layer = scene.getLayer(id)
  if (!layer || !layer.visible || scene.selection.value.includes(id)) return null
  if (layer.type === 'line' || layer.type === 'arrow') return null
  return stageBox(layer, layer.rotation)
})

const dots = computed(() => {
  const d = tools.lineDots.value
  if (!d) return null
  const z = view.zoom.value
  const at = (p: Point) => ({ left: `${p.x * z + view.panX.value}px`, top: `${p.y * z + view.panY.value}px` })
  return { mids: d.mids.map(at), points: d.points.map(at) }
})

const band = computed(() => (tools.band.value ? stageBox(tools.band.value) : null))

const handleVars = {
  '--draw-handle': `${HANDLE_SIZE}px`,
  '--draw-rotate-offset': `${ROTATE_HANDLE_OFFSET}px`,
}
</script>

<template>
  <div class="draw-transform-box" :style="handleVars">
    <div v-if="hover" class="draw-hover-outline" :style="hover" />
    <div
      v-if="selection"
      class="draw-selection"
      :class="{ 'is-dashed': selection.dashed }"
      :style="selection.style"
    >
      <template v-if="selection.rotate">
        <span class="draw-rotate-stem" />
        <span class="draw-rotate-handle" />
      </template>
      <span
        v-for="h in selection.handles"
        :key="h.id"
        class="draw-handle"
        :style="h.style"
      />
    </div>
    <template v-if="dots">
      <span v-for="(style, i) in dots.mids" :key="`mid-${i}`" class="draw-mid-dot" :style="style" />
      <span v-for="(style, i) in dots.points" :key="`point-${i}`" class="draw-point-dot" :style="style" />
    </template>
    <div v-if="band" class="draw-band" :style="band" />
  </div>
</template>

<style scoped>
.draw-transform-box {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.draw-selection,
.draw-hover-outline,
.draw-band {
  position: absolute;
  box-sizing: border-box;
  transform-origin: center;
  pointer-events: none;
}
.draw-selection {
  outline: 1px solid #3c82f7;
}
.draw-selection.is-dashed {
  outline-style: dashed;
}
.draw-hover-outline {
  outline: 1px solid rgba(60, 130, 247, 0.7);
}
.draw-band {
  border: 1px solid #3c82f7;
  background: rgba(60, 130, 247, 0.08);
}
.draw-handle {
  position: absolute;
  width: var(--draw-handle);
  height: var(--draw-handle);
  box-sizing: border-box;
  transform: translate(-50%, -50%);
  background: #ffffff;
  border: 1px solid #3c82f7;
  border-radius: 1px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08);
}
.draw-point-dot,
.draw-mid-dot {
  position: absolute;
  box-sizing: border-box;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  pointer-events: none;
}
.draw-point-dot {
  width: var(--draw-handle);
  height: var(--draw-handle);
  background: #ffffff;
  border: 1px solid #3c82f7;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08);
}
.draw-mid-dot {
  width: calc(var(--draw-handle) - 2px);
  height: calc(var(--draw-handle) - 2px);
  background: rgba(60, 130, 247, 0.35);
  border: 1px solid rgba(60, 130, 247, 0.9);
}
.draw-rotate-stem {
  position: absolute;
  left: 50%;
  top: calc(var(--draw-rotate-offset) * -1);
  width: 1px;
  height: var(--draw-rotate-offset);
  transform: translateX(-50%);
  background: #3c82f7;
}
.draw-rotate-handle {
  position: absolute;
  left: 50%;
  top: calc(var(--draw-rotate-offset) * -1);
  width: calc(var(--draw-handle) + 2px);
  height: calc(var(--draw-handle) + 2px);
  box-sizing: border-box;
  transform: translate(-50%, -50%);
  background: #ffffff;
  border: 1px solid #3c82f7;
  border-radius: 50%;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08);
}
</style>
