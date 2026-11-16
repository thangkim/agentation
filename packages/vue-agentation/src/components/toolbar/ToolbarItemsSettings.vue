<script setup lang="ts">
// =============================================================================
// ToolbarItemsSettings — Settings sub-page listing every toolbar item with a
// show checkbox and a drag handle to reorder. Reads and writes the shared
// state in use-toolbar-pinning.ts, so the toolbar updates live.
// =============================================================================

import { ref } from 'vue'
import { useToolbarPinning, type ToolbarItemId } from '../../composables/use-toolbar-pinning'
import { useShortcutBindings, type ShortcutId } from '../../composables/use-shortcut-bindings'
import CheckboxField from '../CheckboxField.vue'
import { IconGrip } from '../icons/draw-icons'

const emit = defineEmits<{
  back: []
}>()

const { orderedItems, isShown, setShown, move } = useToolbarPinning()
const shortcuts = useShortcutBindings()

// The keys shown beside each item follow Settings → Shortcuts.
const ITEM_SHORTCUTS: Partial<Record<ToolbarItemId, { ids: ShortcutId[]; joiner: string }>> = {
  feedback: { ids: ['feedback'], joiner: '' },
  edit: { ids: ['edit'], joiner: '' },
  draw: { ids: ['pen'], joiner: '' },
  shapes: { ids: ['rect', 'ellipse', 'line', 'arrow'], joiner: ' ' },
  text: { ids: ['text'], joiner: '' },
  send: { ids: ['send', 'copy'], joiner: ' / ' },
  markers: { ids: ['markers'], joiner: '' },
  clear: { ids: ['clear'], joiner: '' },
  layout: { ids: ['layout'], joiner: '' },
  freeze: { ids: ['pause'], joiner: '' },
  measure: { ids: ['measure'], joiner: '' },
  handoff: { ids: ['handoff'], joiner: '' },
  'inspect-element': { ids: ['inspect-element'], joiner: '' },
}

function itemShortcut(id: ToolbarItemId): string {
  const entry = ITEM_SHORTCUTS[id]
  if (!entry) return ''
  return entry.ids.map((s) => shortcuts.label(s)).filter(Boolean).join(entry.joiner)
}

// Reorder by pointer: the grip captures the pointer and the row moves to the
// slot under it as it travels. Rows share one height, so the slot is a division.
const listEl = ref<HTMLElement | null>(null)
const draggingId = ref<ToolbarItemId | null>(null)

function onGripDown(e: PointerEvent, id: ToolbarItemId) {
  if (e.button !== 0) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  draggingId.value = id
}

function onGripMove(e: PointerEvent) {
  const id = draggingId.value
  const list = listEl.value
  if (!id || !list) return
  const rows = list.children
  if (rows.length === 0) return
  const top = list.getBoundingClientRect().top
  const rowHeight = (rows[0] as HTMLElement).offsetHeight || 28
  const index = Math.max(0, Math.min(rows.length - 1, Math.floor((e.clientY - top) / rowHeight)))
  move(id, index)
}

function onGripUp(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  draggingId.value = null
}

function onGripKey(e: KeyboardEvent, id: ToolbarItemId, index: number) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  move(id, index + (e.key === 'ArrowUp' ? -1 : 1))
}
</script>

<template>
  <div class="toolbar-items" data-agentation-settings-panel>
    <button type="button" class="toolbar-items-back" @click="emit('back')">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M8.5 3.5L4 8L8.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>Toolbar items</span>
    </button>

    <div class="toolbar-items-divider" />

    <ul ref="listEl" class="toolbar-items-list">
      <li
        v-for="(item, index) in orderedItems"
        :key="item.id"
        :class="['toolbar-items-row', draggingId === item.id ? 'dragging' : '']"
      >
        <button
          type="button"
          class="toolbar-items-grip"
          :aria-label="`Reorder ${item.label}`"
          @pointerdown="(e) => onGripDown(e, item.id)"
          @pointermove="onGripMove"
          @pointerup="onGripUp"
          @pointercancel="onGripUp"
          @keydown="(e) => onGripKey(e, item.id, index)"
        >
          <IconGrip :size="16" />
        </button>
        <!-- Labelled mode: bare mode doesn't forward `checked` to the input. -->
        <CheckboxField
          class="toolbar-items-check"
          :label="item.label"
          :checked="isShown(item.id)"
          @change="(checked: boolean) => setShown(item.id, checked)"
        />
        <span v-if="itemShortcut(item.id)" class="toolbar-items-key">{{ itemShortcut(item.id) }}</span>
      </li>
    </ul>

    <p class="toolbar-items-note">Settings and Close always show at the end.</p>
  </div>
</template>

<style scoped>
.toolbar-items {
  min-width: 100%;
  padding-bottom: 2px;
  animation: toolbar-items-in 0.2s ease-out;
}

@keyframes toolbar-items-in {
  from { opacity: 0; transform: translateX(24px); }
  to { opacity: 1; transform: translateX(0); }
}

.toolbar-items-back {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  letter-spacing: -0.15px;
  color: #fff;
  cursor: pointer;

  & svg {
    opacity: 0.4;
    transition: opacity 0.15s ease;
  }

  &:hover svg {
    opacity: 1;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.85);
  }
}

.toolbar-items-divider {
  margin-block: 8px;
  width: 100%;
  height: 1px;
  background-color: rgb(255 255 255 / 0.07);

  [data-agentation-theme="light"] & {
    background-color: rgb(26 26 26 / 0.07);
  }
}

.toolbar-items-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.toolbar-items-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  border-radius: 6px;

  &.dragging {
    background: rgb(255 255 255 / 0.06);

    [data-agentation-theme="light"] & {
      background: rgb(0 0 0 / 0.04);
    }
  }
}

.toolbar-items-grip {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 22px;
  padding: 0;
  border: none;
  background: transparent;
  color: rgb(255 255 255 / 0.3);
  cursor: grab;
  touch-action: none;

  &:hover,
  &:focus-visible {
    color: rgb(255 255 255 / 0.7);
  }

  .dragging & {
    cursor: grabbing;
  }

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.3);

    &:hover,
    &:focus-visible {
      color: rgb(0 0 0 / 0.7);
    }
  }
}

.toolbar-items-check {
  flex: 1;
  min-width: 0;
}

.toolbar-items-key {
  flex-shrink: 0;
  font-size: 11px;
  color: rgb(255 255 255 / 0.3);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.3);
  }
}

.toolbar-items-note {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 16px;
  color: rgb(255 255 255 / 0.35);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.35);
  }
}
</style>
