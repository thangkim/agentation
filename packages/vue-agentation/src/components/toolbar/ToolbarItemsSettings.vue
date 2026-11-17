<script setup lang="ts">
// =============================================================================
// ToolbarItemsSettings — the one Settings sub-page for the toolbar: every item
// with a show checkbox, a drag handle to reorder and its key(s) to rebind.
// Click a key to record a new one; Backspace leaves the action without a key.
// State lives in use-toolbar-pinning.ts and use-shortcut-bindings.ts, so the
// toolbar, Draw mode and every tooltip update live.
// =============================================================================

import { computed, onBeforeUnmount, ref } from 'vue'
import { useToolbarPinning, type ToolbarItemId } from '../../composables/use-toolbar-pinning'
import {
  SHORTCUTS,
  comboFromEvent,
  useShortcutBindings,
  type ShortcutId,
} from '../../composables/use-shortcut-bindings'
import ShortcutKeyControls from './ShortcutKeyControls.vue'
import CheckboxField from '../CheckboxField.vue'
import { IconGrip } from '../icons/draw-icons'

const emit = defineEmits<{
  back: []
}>()

const { orderedItems, isShown, setShown, move } = useToolbarPinning()
const shortcuts = useShortcutBindings()

// The shortcuts each toolbar item owns. Several items own more than one.
const ITEM_SHORTCUTS: Partial<Record<ToolbarItemId, ShortcutId[]>> = {
  feedback: ['feedback'],
  edit: ['edit'],
  draw: ['pen'],
  shapes: ['rect', 'ellipse', 'line', 'arrow'],
  text: ['text'],
  send: ['copy'],
  markers: ['markers'],
  clear: ['clear'],
  layout: ['layout'],
  freeze: ['pause'],
  measure: ['measure'],
  handoff: ['handoff'],
  'inspect-element': ['inspect-element'],
}

function itemKeys(id: ToolbarItemId): ShortcutId[] {
  return ITEM_SHORTCUTS[id] ?? []
}

// Shortcuts with no toolbar item get their own short list below it.
const itemOwned = new Set<ShortcutId>(Object.values(ITEM_SHORTCUTS).flat())
const otherShortcuts = SHORTCUTS.filter((def) => !itemOwned.has(def.id))

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const query = ref('')
const searching = computed(() => query.value.trim() !== '')

function matches(q: string, ...texts: string[]): boolean {
  return texts.some((t) => t.toLowerCase().includes(q))
}

function shortcutMatches(q: string, id: ShortcutId): boolean {
  return matches(q, labelOf(id), shortcuts.label(id))
}

/** Toolbar items that match, each with the shortcuts to list under it. */
const visibleItems = computed(() => {
  const q = query.value.trim().toLowerCase()
  return orderedItems.value
    .map((item) => {
      const all = itemKeys(item.id)
      const itemHit = !q || matches(q, item.label)
      const keys = itemHit ? all : all.filter((id) => shortcutMatches(q, id))
      return { item, keys, show: itemHit || keys.length > 0 }
    })
    .filter((entry) => entry.show)
})

const visibleOthers = computed(() => {
  const q = query.value.trim().toLowerCase()
  return otherShortcuts.filter((def) => !q || shortcutMatches(q, def.id))
})

function labelOf(id: ShortcutId): string {
  return SHORTCUTS.find((d) => d.id === id)?.label ?? id
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

const recordingId = ref<ShortcutId | null>(null)
const error = ref('')
const hasCustom = computed(() => shortcuts.hasCustom())

function removeKey(id: ShortcutId) {
  stopRecording()
  shortcuts.clear(id)
}

function resetKey(id: ShortcutId) {
  stopRecording()
  shortcuts.reset(id)
}

function swallow(e: Event) {
  e.preventDefault()
  e.stopPropagation()
  e.stopImmediatePropagation()
}

function onRecordKeyDown(e: KeyboardEvent) {
  const id = recordingId.value
  if (!id) return
  swallow(e)
  if (e.repeat) return
  if (e.key === 'Escape' || e.key === 'Tab') {
    stopRecording()
    return
  }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    shortcuts.clear(id)
    stopRecording()
    return
  }
  const combo = comboFromEvent(e)
  if (!combo) {
    // A bare modifier is still on its way to a combo; Cmd/Ctrl never is.
    if (e.metaKey || e.ctrlKey) error.value = 'Cmd and Ctrl combos are left to the browser'
    return
  }
  const result = shortcuts.set(id, combo)
  if (result.ok) stopRecording()
  else error.value = result.reason
}

/** Keys pressed while recording must not reach the page, and neither must their release. */
function onRecordKeyUp(e: KeyboardEvent) {
  if (recordingId.value) swallow(e)
}

function onOutsidePointerDown(e: PointerEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest?.(`[data-shortcut-key="${recordingId.value}"]`)) return
  stopRecording()
}

function startRecording(id: ShortcutId) {
  if (recordingId.value === id) return stopRecording()
  stopRecording()
  recordingId.value = id
  shortcuts.recording.value = true
  window.addEventListener('keydown', onRecordKeyDown, true)
  window.addEventListener('keyup', onRecordKeyUp, true)
  window.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('blur', stopRecording)
}

function stopRecording() {
  recordingId.value = null
  error.value = ''
  shortcuts.recording.value = false
  window.removeEventListener('keydown', onRecordKeyDown, true)
  window.removeEventListener('keyup', onRecordKeyUp, true)
  window.removeEventListener('pointerdown', onOutsidePointerDown, true)
  window.removeEventListener('blur', stopRecording)
}

onBeforeUnmount(stopRecording)

function resetAll() {
  stopRecording()
  shortcuts.resetAll()
}

// Reorder by pointer: the grip captures the pointer and the row moves to the
// slot under it as it travels.
const listEl = ref<HTMLElement | null>(null)
const draggingId = ref<ToolbarItemId | null>(null)

function onGripDown(e: PointerEvent, id: ToolbarItemId) {
  if (e.button !== 0 || searching.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  draggingId.value = id
}

function onGripMove(e: PointerEvent) {
  const id = draggingId.value
  const list = listEl.value
  if (!id || !list) return
  const rows = Array.from(list.children) as HTMLElement[]
  if (rows.length === 0) return
  // Rows differ in height (shortcut sub-rows), so find the slot by position.
  let index = rows.findIndex((row) => e.clientY < row.getBoundingClientRect().bottom)
  if (index === -1) index = rows.length - 1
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
    <div class="toolbar-items-head">
    <button type="button" class="toolbar-items-back" @click="emit('back')">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M8.5 3.5L4 8L8.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>Toolbar &amp; shortcuts</span>
    </button>
    <button type="button" class="toolbar-items-reset-all" :disabled="!hasCustom" @click="resetAll">
      Reset keys
    </button>
    </div>

    <input
      v-model="query"
      type="search"
      class="toolbar-items-search"
      placeholder="Search toolbar items and shortcuts"
      aria-label="Search toolbar items and shortcuts"
      autocomplete="off"
      spellcheck="false"
    />

    <div class="toolbar-items-scroll">
      <ul ref="listEl" class="toolbar-items-list">
        <li
          v-for="({ item, keys }, index) in visibleItems"
          :key="item.id"
          :class="['toolbar-items-item', draggingId === item.id ? 'dragging' : '']"
        >
          <div class="toolbar-items-row">
            <button
              type="button"
              class="toolbar-items-grip"
              :disabled="searching"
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
            <ShortcutKeyControls
              v-if="itemKeys(item.id).length === 1"
              :id="itemKeys(item.id)[0]"
              :label="labelOf(itemKeys(item.id)[0])"
              :recording="recordingId === itemKeys(item.id)[0]"
              @record="startRecording(itemKeys(item.id)[0])"
              @remove="removeKey(itemKeys(item.id)[0])"
              @reset="resetKey(itemKeys(item.id)[0])"
            />
          </div>
          <ul v-if="itemKeys(item.id).length > 1" class="toolbar-items-sub">
            <li v-for="id in keys" :key="id" class="toolbar-items-row toolbar-items-row-sub">
              <span class="toolbar-items-label">{{ labelOf(id) }}</span>
              <ShortcutKeyControls
                :id="id"
                :label="labelOf(id)"
                :recording="recordingId === id"
                @record="startRecording(id)"
                @remove="removeKey(id)"
                @reset="resetKey(id)"
              />
            </li>
          </ul>
        </li>
      </ul>

      <template v-if="visibleOthers.length > 0">
        <h3 class="toolbar-items-group-title">Other shortcuts</h3>
        <ul class="toolbar-items-list">
          <li v-for="def in visibleOthers" :key="def.id" class="toolbar-items-row toolbar-items-row-plain">
            <span class="toolbar-items-label">{{ def.label }}</span>
            <ShortcutKeyControls
              :id="def.id"
              :label="def.label"
              :recording="recordingId === def.id"
              @record="startRecording(def.id)"
              @remove="removeKey(def.id)"
              @reset="resetKey(def.id)"
            />
          </li>
        </ul>
      </template>

      <p v-if="visibleItems.length === 0 && visibleOthers.length === 0" class="toolbar-items-empty">Nothing matches</p>
    </div>

    <p v-if="error" class="toolbar-items-error">{{ error }}</p>
    <p v-else class="toolbar-items-note">Click a key, then press the new one. Shift and Option can be added. Settings and Close always show at the end.</p>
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

.toolbar-items-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 24px;
}

.toolbar-items-reset-all {
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  line-height: 20px;
  color: rgb(255 255 255 / 0.5);
  cursor: pointer;
  transition: color 0.15s ease;

  &:hover:not(:disabled) {
    color: #fff;
  }

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.5);

    &:hover:not(:disabled) {
      color: rgba(0, 0, 0, 0.85);
    }
  }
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
}

.toolbar-items-row-sub {
  height: 24px;
  padding-left: 44px;
}

.toolbar-items-sub {
  margin: 0;
  padding: 0;
  list-style: none;
}

.toolbar-items-search {
  box-sizing: border-box;
  width: 100%;
  height: 28px;
  margin-top: 8px;
  padding: 0 8px;
  border: 1px solid rgb(255 255 255 / 0.12);
  border-radius: 6px;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  color: #fff;
  outline: none;
  transition: border-color 0.15s ease;

  &::placeholder {
    color: rgb(255 255 255 / 0.35);
  }

  &:focus {
    border-color: rgb(255 255 255 / 0.3);
  }

  [data-agentation-theme="light"] & {
    border-color: rgb(0 0 0 / 0.12);
    color: rgba(0, 0, 0, 0.85);

    &::placeholder {
      color: rgba(0, 0, 0, 0.35);
    }

    &:focus {
      border-color: rgb(0 0 0 / 0.3);
    }
  }
}

.toolbar-items-scroll {
  max-height: 320px;
  margin-top: 6px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.toolbar-items-group-title {
  margin: 10px 0 2px;
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.35);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.4);
  }
}

.toolbar-items-empty {
  margin: 12px 0;
  font-size: 12px;
  color: rgb(255 255 255 / 0.4);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.4);
  }
}

.toolbar-items-grip:disabled {
  opacity: 0.3;
  cursor: default;
}

.toolbar-items-item {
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

.toolbar-items-row-plain {
  padding-left: 0;
}

.toolbar-items-label {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 18px;
  color: rgb(255 255 255 / 0.85);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.8);
  }
}

.toolbar-items-error {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 16px;
  color: var(--agentation-color-red, #ff3b30);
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
