<script setup lang="ts">
// =============================================================================
// ToolbarDrawColor — Draw mode Colour popover: swatches, plus a Fill toggle
// when the selection (or the current tool) is a rectangle or ellipse.
// =============================================================================

import { DRAW_COLORS } from '../../composables/draw/types'

defineProps<{
  color: string
  fill: boolean
  showFill: boolean
}>()

const emit = defineEmits<{
  pick: [color: string]
  fill: [fill: boolean]
}>()

const COLOR_NAMES: Record<string, string> = {
  '#ff383c': 'Red',
  '#ff8d28': 'Orange',
  '#ffcc00': 'Yellow',
  '#34c759': 'Green',
  '#0088ff': 'Blue',
  '#6155f5': 'Indigo',
  '#cb30e0': 'Purple',
  '#000000': 'Black',
  '#ffffff': 'White',
}
</script>

<template>
  <div class="draw-color" data-agentation-root data-ag-pointer-gestures>
    <p class="draw-color-title">Colour</p>
    <div class="draw-color-swatches" role="listbox" aria-label="Colour">
      <button
        v-for="c in DRAW_COLORS"
        :key="c"
        type="button"
        role="option"
        :aria-selected="color.toLowerCase() === c"
        :title="COLOR_NAMES[c]"
        :class="['draw-color-swatch', color.toLowerCase() === c ? 'selected' : '']"
        :style="{ '--swatch': c }"
        @click.stop="emit('pick', c)"
      />
    </div>
    <label v-if="showFill" class="draw-color-fill">
      <span>Fill shape</span>
      <span class="draw-switch">
        <input
          type="checkbox"
          class="draw-switch-input"
          :checked="fill"
          @change="emit('fill', ($event.target as HTMLInputElement).checked)"
        />
        <span class="draw-switch-thumb" />
      </span>
    </label>
  </div>
</template>

<style scoped>
.draw-color {
  padding: 0 var(--ag-space-4, 16px);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.draw-color-title {
  margin: 0 0 6px;
  font-size: 12px;
  line-height: 20px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.draw-color-swatches {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
}

.draw-color-swatch {
  position: relative;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: var(--swatch);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.2);
  cursor: pointer;
  transition: transform 0.15s ease;

  &:hover {
    transform: scale(1.1);
  }

  &.selected {
    box-shadow:
      0 0 0 2px #1a1a1a,
      0 0 0 3.5px var(--swatch),
      inset 0 0 0 1px rgb(255 255 255 / 0.2);
  }

  [data-agentation-theme="light"] & {
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15);

    &.selected {
      box-shadow:
        0 0 0 2px #fff,
        0 0 0 3.5px var(--swatch),
        inset 0 0 0 1px rgb(0 0 0 / 0.15);
    }
  }
}

/* White on the white light-theme ring would vanish. */
[data-agentation-theme="light"] .draw-color-swatch.selected[style*="#ffffff"] {
  box-shadow:
    0 0 0 2px #fff,
    0 0 0 3.5px rgb(0 0 0 / 0.3);
}

.draw-color-fill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  min-height: 24px;
  font-size: 13px;
  color: rgb(255 255 255 / 0.5);
  cursor: pointer;

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.draw-switch {
  display: flex;
  align-items: center;
  position: relative;
  padding: 2px;
  width: 24px;
  height: 16px;
  border-radius: 8px;
  background-color: #484848;
  transition: background-color 0.15s;

  [data-agentation-theme="light"] & {
    background-color: #cdcdcd;
  }

  &:has(.draw-switch-input:checked) {
    background-color: var(--agentation-color-blue);
  }
}

.draw-switch-input {
  position: absolute;
  z-index: 1;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.draw-switch-thumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background-color: #fff;
  transition: transform 0.15s;

  .draw-switch:has(.draw-switch-input:checked) & {
    transform: translateX(8px);
  }
}
</style>
