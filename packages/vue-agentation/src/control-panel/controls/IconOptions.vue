<script setup lang="ts">
// =============================================================================
// IconOptions — boxed field: label left, a row of icon buttons right.
// Used for flex direction, justify and align, plus text alignment.
// =============================================================================

import { computed } from 'vue'

type GlyphKind = 'justify' | 'align' | 'direction' | 'text-align'

const props = defineProps<{
  label: string
  modelValue: string
  options: string[]
  kind: GlyphKind
  /** Flex main axis: justify/align glyphs transpose for column layouts */
  column?: boolean
  edited?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

interface Bar { x: number; y: number; w: number; h: number }

const BAR_W = 2
const JUSTIFY_X: Record<string, number[]> = {
  'flex-start': [2, 5.5, 9],
  'start': [2, 5.5, 9],
  'center': [3.5, 7, 10.5],
  'flex-end': [5, 8.5, 12],
  'end': [5, 8.5, 12],
  'space-between': [1, 7, 13],
  'space-around': [1.67, 7, 12.33],
  'space-evenly': [2.5, 7, 11.5],
}
const ITEM_HEIGHTS = [10, 6, 8]

function justifyBars(value: string): Bar[] {
  const xs = JUSTIFY_X[value] ?? JUSTIFY_X['flex-start']
  return xs.map((x, i) => ({ x, y: (16 - ITEM_HEIGHTS[i]) / 2, w: BAR_W, h: ITEM_HEIGHTS[i] }))
}

function alignBars(value: string): Bar[] {
  const xs = [3, 7, 11]
  const heights = [9, 5, 7]
  return xs.map((x, i) => {
    switch (value) {
      case 'stretch': return { x, y: 2, w: BAR_W, h: 12 }
      case 'center': return { x, y: (16 - heights[i]) / 2, w: BAR_W, h: heights[i] }
      case 'flex-end':
      case 'end': return { x, y: 14 - heights[i], w: BAR_W, h: heights[i] }
      case 'baseline': return { x, y: 9 - heights[i] * 0.6, w: BAR_W, h: heights[i] }
      default: return { x, y: 2, w: BAR_W, h: heights[i] }
    }
  })
}

const DIRECTION_ARROWS: Record<string, string> = {
  'row': 'M3 8h10M9.5 4.5 13 8l-3.5 3.5',
  'column': 'M8 3v10M4.5 9.5 8 13l3.5-3.5',
  'row-reverse': 'M13 8H3M6.5 4.5 3 8l3.5 3.5',
  'column-reverse': 'M8 13V3M4.5 6.5 8 3l3.5 3.5',
}

const TEXT_ALIGN_LINES: Record<string, number[][]> = {
  left: [[2, 14], [2, 10], [2, 12]],
  center: [[2, 14], [4, 12], [3, 13]],
  right: [[2, 14], [6, 14], [4, 14]],
  justify: [[2, 14], [2, 14], [2, 14]],
}

const bars = (value: string) => (props.kind === 'justify' ? justifyBars(value) : alignBars(value))

const transpose = computed(() => props.column && (props.kind === 'justify' || props.kind === 'align'))

function titleFor(value: string) {
  return value.replace('flex-', '').replace('space-', 'space ').replace('-', ' ')
}
</script>

<template>
  <div class="icon-options" :data-edited="edited || undefined">
    <span class="icon-options-label">{{ label }}</span>
    <div class="icon-options-buttons" role="group" :aria-label="label">
      <button
        v-for="option in options"
        :key="option"
        type="button"
        class="icon-option"
        :title="titleFor(option)"
        :aria-label="titleFor(option)"
        :aria-pressed="modelValue === option"
        :data-active="modelValue === option"
        @click="emit('update:modelValue', option)"
      >
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" :style="transpose ? { transform: 'rotate(90deg) scaleY(-1)' } : undefined">
          <template v-if="kind === 'justify' || kind === 'align'">
            <rect
              v-for="(bar, i) in bars(option)"
              :key="i"
              :x="bar.x"
              :y="bar.y"
              :width="bar.w"
              :height="bar.h"
              rx="0.6"
              fill="currentColor"
            />
          </template>
          <path
            v-else-if="kind === 'direction'"
            :d="DIRECTION_ARROWS[option]"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <template v-else>
            <line
              v-for="(line, i) in TEXT_ALIGN_LINES[option] ?? TEXT_ALIGN_LINES.left"
              :key="i"
              :x1="line[0]"
              :x2="line[1]"
              :y1="4.5 + i * 3.5"
              :y2="4.5 + i * 3.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </template>
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.icon-options {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  height: var(--cp-row-height);
  padding: 0 4px 0 10px;
  min-width: 0;
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);

  &[data-edited]::before {
    content: '';
    position: absolute;
    left: 3px;
    top: 50%;
    width: 4px;
    height: 4px;
    margin-top: -2px;
    border-radius: 50%;
    background: var(--cp-accent);
  }
}

.icon-options-label {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  white-space: nowrap;
}

.icon-options-buttons {
  display: flex;
  flex: 1;
  justify-content: flex-end;
  gap: 2px;
  min-width: 0;
}

.icon-option {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  max-width: 36px;
  min-width: 20px;
  height: 20px;
  padding: 0;
  color: var(--cp-text-secondary);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;

  & svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    color: var(--cp-text-primary);
  }

  &[data-active="true"] {
    color: #fff;
    background: var(--cp-surface-active);
  }
}
</style>
