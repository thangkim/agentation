<script setup lang="ts">
// =============================================================================
// DrawLayersPanel — left-docked list of layers
// =============================================================================
//
// One flat list, newest on top; the bottom row is the locked screenshot.
// Fixed to the left edge, DRAW_PANEL_WIDTH wide, full height, styled as a
// sibling of the Edit panel (control-panel/panel.vue).
//
// Click selects, Shift+click toggles, drag the grip to reorder (pointer
// events, one undo step per drop), double-click renames, eye hides, lock
// locks. Delete is handled by the Draw keyboard.
//

import { computed, nextTick, ref, watch } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'
import { useDrawContext } from '../../composables/draw/use-draw-session'
import { layerDisplayName } from '../../composables/draw/use-draw-scene'
import { DRAW_PANEL_WIDTH, type DrawLayer } from '../../composables/draw/types'
import DrawLayerIcon, { type DrawLayerIconName } from './DrawLayerIcon.vue'
import { dropGap, dropTargetIndex } from './layer-reorder'

const session = useDrawContext()
const { scene } = session

const panelWidth = `${DRAW_PANEL_WIDTH}px`

/** Marks, newest first. Row i is scene layer `layers.length - 1 - i`. */
const rows = computed(() => scene.marks.value.slice().reverse())
const selectedIds = computed(() => new Set(scene.selection.value))

function typeIcon(layer: DrawLayer): DrawLayerIconName {
  return layer.type
}

// ─── Focus ───────────────────────────────────────────────────────────────────
// Clicking a row doesn't move focus off a field outside the panel (the li isn't
// focusable), so blur it explicitly — same as the Edit panel.

function onPanelPointerDown(e: PointerEvent) {
  const panelEl = e.currentTarget as HTMLElement
  const active = document.activeElement as HTMLElement | null
  if (active && active !== document.body && !panelEl.contains(active)) active.blur()
}

// ─── Select ──────────────────────────────────────────────────────────────────

function onRowClick(e: MouseEvent, layer: DrawLayer) {
  if (editingId.value === layer.id) return
  scene.select([layer.id], e.shiftKey)
  // Picking a layer here means "work on it": switch to Select so the transform box applies.
  if (scene.selection.value.length > 0 && session.tool.value !== 'select') session.setTool('select')
}

// Keep the row of a layer selected on the canvas in view.
const listEl = ref<HTMLElement | null>(null)
watch(() => scene.selection.value[scene.selection.value.length - 1], async (id) => {
  if (!id) return
  await nextTick()
  const row = listEl.value?.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)
  row?.scrollIntoView({ block: 'nearest' })
})

// ─── Rename ──────────────────────────────────────────────────────────────────

const editingId = ref<string | null>(null)
const draft = ref('')

function startRename(layer: DrawLayer) {
  editingId.value = layer.id
  draft.value = layerDisplayName(layer)
}

function setRenameInput(el: unknown) {
  const input = el as HTMLInputElement | null
  if (input && document.activeElement !== input) {
    input.focus()
    input.select()
  }
}

/** Commit a changed, non-empty name. Clears editing first so the blur that follows Enter is a no-op. */
function commitRename() {
  const id = editingId.value
  if (!id) return
  editingId.value = null
  const layer = scene.getLayer(id)
  const name = draft.value.trim()
  if (layer && name && name !== layerDisplayName(layer)) scene.rename(id, name)
}

function cancelRename() {
  editingId.value = null
}

function onRenameKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    commitRename()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    cancelRename()
  }
}

// ─── Reorder ─────────────────────────────────────────────────────────────────
// Pointer capture on the grip; the drop slot comes from row midpoints measured
// on every move, so scrolling mid-drag stays correct.

const DRAG_THRESHOLD = 4
const AUTO_SCROLL_EDGE = 28
const AUTO_SCROLL_STEP = 8

type Drag = { id: string; fromRow: number; startY: number; pointerId: number }
let drag: Drag | null = null
const draggingId = ref<string | null>(null)
const gap = ref<number | null>(null)

/** Gap to draw the drop line at, or null when dropping there changes nothing. */
const indicatorGap = computed(() => {
  if (!drag || draggingId.value === null || gap.value === null) return null
  return dropTargetIndex(drag.fromRow, gap.value, scene.layers.value.length) === null ? null : gap.value
})

function onGripPointerDown(e: PointerEvent, layer: DrawLayer, row: number) {
  if (e.button !== 0) return
  // Stops text selection and focus while dragging; click still fires afterwards.
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  drag = { id: layer.id, fromRow: row, startY: e.clientY, pointerId: e.pointerId }
}

function onGripPointerMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointerId) return
  if (draggingId.value === null) {
    if (Math.abs(e.clientY - drag.startY) < DRAG_THRESHOLD) return
    draggingId.value = drag.id
  }
  const list = listEl.value
  if (!list) return
  const rect = list.getBoundingClientRect()
  if (e.clientY < rect.top + AUTO_SCROLL_EDGE) list.scrollTop -= AUTO_SCROLL_STEP
  else if (e.clientY > rect.bottom - AUTO_SCROLL_EDGE) list.scrollTop += AUTO_SCROLL_STEP
  const mids = Array.from(list.querySelectorAll<HTMLElement>('[data-layer-row]')).map((el) => {
    const r = el.getBoundingClientRect()
    return r.top + r.height / 2
  })
  gap.value = dropGap(e.clientY, mids)
}

function onGripPointerUp(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointerId) return
  if (draggingId.value !== null && gap.value !== null) {
    const to = dropTargetIndex(drag.fromRow, gap.value, scene.layers.value.length)
    if (to !== null) scene.moveLayer(drag.id, to)
  }
  endDrag()
}

function endDrag() {
  drag = null
  draggingId.value = null
  gap.value = null
}
</script>

<template>
  <AnimatePresence>
    <Motion
      v-if="session.active.value && session.panelShown.value"
      tag="aside"
      class="draw-layers-panel"
      data-agentation-draw-panel
      aria-label="Layers"
      :style="{ width: panelWidth }"
      :initial="{ x: -24, opacity: 0 }"
      :animate="{ x: 0, opacity: 1 }"
      :exit="{ x: -24, opacity: 0 }"
      :transition="{ type: 'spring', visualDuration: 0.25, bounce: 0.05 }"
      @pointerdown.stop="onPanelPointerDown"
      @mousedown.stop
      @click.stop
      @dblclick.stop
      @wheel.stop
    >
      <header class="dlp-header">
        <h2 class="dlp-title">Layers</h2>
        <span class="dlp-count">{{ scene.markCount.value }}</span>
        <button
          type="button"
          class="dlp-toggle dlp-collapse"
          aria-label="Hide layers"
          title="Hide layers"
          @click.stop="session.hidePanel()"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M14.5 7L9.5 12L14.5 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </header>

      <ul ref="listEl" class="dlp-list">
        <li
          v-for="(layer, row) in rows"
          :key="layer.id"
          class="dlp-row"
          :class="{
            'is-selected': selectedIds.has(layer.id),
            'is-hidden': !layer.visible,
            'is-dragging': draggingId === layer.id,
            'drop-before': indicatorGap === row,
            'drop-after': indicatorGap === rows.length && row === rows.length - 1,
          }"
          data-layer-row
          :data-layer-id="layer.id"
          @click="onRowClick($event, layer)"
          @dblclick="startRename(layer)"
        >
          <span
            class="dlp-grip"
            title="Drag to reorder"
            @pointerdown="onGripPointerDown($event, layer, row)"
            @pointermove="onGripPointerMove"
            @pointerup="onGripPointerUp"
            @pointercancel="endDrag"
            @lostpointercapture="endDrag"
          >
            <DrawLayerIcon name="grip" />
          </span>
          <span class="dlp-type">
            <DrawLayerIcon :name="typeIcon(layer)" />
          </span>
          <input
            v-if="editingId === layer.id"
            :ref="setRenameInput"
            v-model="draft"
            class="dlp-rename"
            aria-label="Layer name"
            spellcheck="false"
            @keydown.stop="onRenameKeydown"
            @keyup.stop
            @blur="commitRename"
            @click.stop
            @dblclick.stop
          >
          <button
            v-else
            type="button"
            class="dlp-name"
            :title="layerDisplayName(layer)"
          >
            {{ layerDisplayName(layer) }}
          </button>
          <button
            type="button"
            class="dlp-toggle"
            :class="{ 'is-pinned': !layer.visible }"
            :aria-label="layer.visible ? 'Hide' : 'Show'"
            :title="layer.visible ? 'Hide' : 'Show'"
            @click.stop="scene.setVisible(layer.id, !layer.visible)"
            @dblclick.stop
          >
            <DrawLayerIcon :name="layer.visible ? 'eye' : 'eye-off'" />
          </button>
          <button
            type="button"
            class="dlp-toggle"
            :class="{ 'is-pinned': layer.locked }"
            :aria-label="layer.locked ? 'Unlock' : 'Lock'"
            :title="layer.locked ? 'Unlock' : 'Lock'"
            @click.stop="scene.setLocked(layer.id, !layer.locked)"
            @dblclick.stop
          >
            <DrawLayerIcon :name="layer.locked ? 'lock' : 'unlock'" />
          </button>
        </li>

        <li v-if="rows.length === 0" class="dlp-empty">
          <p>Draw on the screenshot to add layers</p>
        </li>
      </ul>

      <!-- The screenshot: always last, never selectable, draggable or toggled. -->
      <div v-if="scene.screenshot.value" class="dlp-row dlp-screenshot">
        <span class="dlp-grip" aria-hidden="true" />
        <span class="dlp-type">
          <DrawLayerIcon name="image" />
        </span>
        <p class="dlp-name">Screenshot</p>
        <span class="dlp-toggle is-pinned is-static" title="Locked">
          <DrawLayerIcon name="lock" />
        </span>
      </div>
    </Motion>
  </AnimatePresence>
</template>

<style scoped>
.draw-layers-panel {
  --dlp-surface-hover: rgba(255, 255, 255, 0.06);
  --dlp-selected: rgba(59, 130, 246, 0.22);
  --dlp-selected-hover: rgba(59, 130, 246, 0.3);
  --dlp-accent: #3b82f6;
  --dlp-text-primary: rgba(255, 255, 255, 0.95);
  --dlp-text-secondary: rgba(255, 255, 255, 0.6);
  --dlp-text-tertiary: rgba(255, 255, 255, 0.4);
  --dlp-border: rgba(255, 255, 255, 0.08);
  --dlp-row-height: 28px;

  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 100005;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 12px 0 0;
  background: #1a1a1a;
  border-right: 1px solid var(--dlp-border);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  color: var(--dlp-text-primary);
  font-family: system-ui, -apple-system, 'SF Pro Display', sans-serif;
  font-size: 13px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  user-select: none;
}

.dlp-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 16px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.dlp-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
}

/* Pushes the collapse button to the header's right edge. */
.dlp-toggle.dlp-collapse {
  margin-left: auto;
  opacity: 1;
}

.dlp-count {
  font-size: 12px;
  color: var(--dlp-text-tertiary);
  font-variant-numeric: tabular-nums;
}

.dlp-list {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 6px 8px;
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.dlp-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--dlp-row-height);
  padding: 0 4px 0 2px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.12s;

  &:hover {
    background: var(--dlp-surface-hover);
  }

  &.is-selected {
    background: var(--dlp-selected);
  }

  &.is-selected:hover {
    background: var(--dlp-selected-hover);
  }

  &.is-dragging {
    opacity: 0.45;
  }

  &.is-hidden .dlp-type,
  &.is-hidden .dlp-name {
    opacity: 0.4;
  }

  /* Drop line: 2px accent bar in the gap above or below the row. */
  &.drop-before::before,
  &.drop-after::after {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    height: 2px;
    border-radius: 1px;
    background: var(--dlp-accent);
    pointer-events: none;
  }

  &.drop-before::before {
    top: -1px;
  }

  &.drop-after::after {
    bottom: -1px;
  }
}

.dlp-grip {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 100%;
  flex-shrink: 0;
  color: var(--dlp-text-tertiary);
  cursor: grab;
  touch-action: none;
  transition: color 0.12s;

  & :deep(svg) {
    width: 14px;
    height: 14px;
  }
}

.dlp-row:hover .dlp-grip,
.dlp-row.is-dragging .dlp-grip {
  color: var(--dlp-text-secondary);
}

.dlp-row.is-dragging .dlp-grip {
  cursor: grabbing;
}

.dlp-type {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  flex-shrink: 0;
  color: var(--dlp-text-secondary);
}

.dlp-name {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 4px;
  overflow: hidden;
  border: none;
  background: transparent;
  color: var(--dlp-text-primary);
  font: inherit;
  font-size: 13px;
  line-height: var(--dlp-row-height);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: inherit;

  &:focus-visible {
    outline: none;
    text-decoration: underline;
  }
}

.dlp-rename {
  flex: 1;
  min-width: 0;
  height: 24px;
  margin: 0;
  padding: 0 6px;
  box-sizing: border-box;
  border: 1px solid var(--dlp-accent);
  border-radius: 4px;
  outline: none;
  background: rgba(0, 0, 0, 0.3);
  color: var(--dlp-text-primary);
  font: inherit;
  font-size: 13px;
  user-select: text;
}

.dlp-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dlp-text-secondary);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s, background 0.12s, color 0.12s;

  &:hover {
    background: var(--dlp-surface-hover);
    color: var(--dlp-text-primary);
  }

  &:focus-visible {
    opacity: 1;
    outline: 1px solid var(--dlp-accent);
  }

  &.is-pinned {
    opacity: 1;
  }

  &.is-static {
    color: var(--dlp-text-tertiary);
    cursor: default;

    &:hover {
      background: transparent;
    }
  }
}

.dlp-row:hover .dlp-toggle {
  opacity: 1;
}

.dlp-empty {
  padding: 16px 8px;

  & p {
    margin: 0;
    font-size: 12px;
    color: var(--dlp-text-tertiary);
    text-align: center;
  }
}

/* Screenshot row: pinned below the list, outside the scroll area. */
.dlp-screenshot {
  flex-shrink: 0;
  margin: 0 8px 8px;
  cursor: default;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 0;
  height: calc(var(--dlp-row-height) + 8px);
  padding-top: 8px;

  &:hover {
    background: transparent;
  }

  & .dlp-name {
    color: var(--dlp-text-secondary);
    cursor: default;
  }
}
</style>
