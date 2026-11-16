<script setup lang="ts">
// =============================================================================
// ControlPanel — Main panel, Agentation-styled, docked to the left edge, full height
// [RT-21] Receives selectedElement prop from host page
// Output handled by Agentation toolbar
// =============================================================================

import { computed, ref, watch } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'
import CssPropertyEditor from './CssPropertyEditor.vue'
import { useCssManipulation } from './composables/use-css-manipulation'
import { useChangeTracker } from './composables/use-change-tracker'
import { identifyElement } from '../utils/element-identification'
import { useDockPage } from '../composables/use-dock-page'

const props = defineProps<{
  element: HTMLElement | null
  isOpen?: boolean
  /** When true, multi-select is active — inspect not supported */
  isMultiSelect?: boolean
}>()

const emit = defineEmits<{
  'close': []
  'change': [property: string, value: string]
}>()

const manipulation = useCssManipulation()
const tracker = useChangeTracker()

function handlePanelMouseDown(e: MouseEvent) {
  // Blur whatever currently has focus outside the panel — e.g. the pending
  // annotation composer's textarea, which auto-focuses itself and (being a
  // real input) otherwise keeps eating every keystroke, including the "E"
  // shortcut meant to exit this panel. A background click on the panel
  // itself doesn't naturally shift focus (it isn't a focusable element), so
  // do it explicitly.
  const panelEl = e.currentTarget as HTMLElement
  const active = document.activeElement as HTMLElement | null
  if (active && active !== document.body && !panelEl.contains(active)) {
    active.blur()
  }
}

// ─── Dock: push the page over instead of covering it ─────────────────────────
// While the panel is open the page's root gets a left margin the width of the
// panel, so every part of the page stays visible beside it.

const DEFAULT_WIDTH = 360
const MIN_WIDTH = 280
const MAX_WIDTH = 640
const WIDTH_KEY = 'agentation-edit-panel-width'

function clampWidth(value: number): number {
  const max = Math.min(MAX_WIDTH, Math.round(window.innerWidth * 0.6))
  return Math.min(Math.max(Math.round(value), MIN_WIDTH), Math.max(MIN_WIDTH, max))
}

function readStoredWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_WIDTH
  try {
    const stored = Number(window.localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(stored) && stored > 0 ? clampWidth(stored) : DEFAULT_WIDTH
  } catch {
    return DEFAULT_WIDTH
  }
}

const panelWidth = ref(readStoredWidth())
const resizing = ref(false)
const { dock, undock, setWidth } = useDockPage(panelWidth.value)

function onResizeStart(e: PointerEvent) {
  if (e.button !== 0) return
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  resizing.value = true
  e.preventDefault()
}

function onResizeMove(e: PointerEvent) {
  if (!resizing.value) return
  panelWidth.value = clampWidth(e.clientX)
  setWidth(panelWidth.value)
}

function onResizeEnd(e: PointerEvent) {
  if (!resizing.value) return
  resizing.value = false
  const handle = e.currentTarget as HTMLElement
  if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId)
  try {
    window.localStorage.setItem(WIDTH_KEY, String(panelWidth.value))
  } catch {
    // Storage unavailable: the width still holds for this session.
  }
}

function onResizeReset() {
  panelWidth.value = DEFAULT_WIDTH
  setWidth(DEFAULT_WIDTH)
  try {
    window.localStorage.removeItem(WIDTH_KEY)
  } catch {
    // Nothing stored to clear.
  }
}

watch(() => props.isOpen, (open) => { open ? dock() : undock() }, { immediate: true })

// Update manipulation selection when element changes
watch(() => props.element, (el) => {
  if (el) {
    manipulation.selectElement(el)
  } else {
    manipulation.deselectElement()
  }
}, { immediate: true })

// Element display name — uses Agentation's smart identification
const elementName = computed(() => {
  if (!props.element) return ''
  return identifyElement(props.element).name
})

// Change count
const changeCount = computed(() => {
  if (!manipulation.selectedPath.value) return 0
  return tracker.getChangeCount(manipulation.selectedPath.value)
})

// Handle undo
function handleUndo() {
  tracker.undo()
}

// Handle redo
function handleRedo() {
  tracker.redo()
}

// Handle reset
function handleReset() {
  if (manipulation.selectedPath.value) {
    tracker.resetChanges(manipulation.selectedPath.value)
  }
}

// Handle close
function handleClose() {
  emit('close')
}

// Handle property change
function handleChange(property: string, value: string) {
  emit('change', property, value)
}
</script>

<template>
  <AnimatePresence>
    <Motion
      v-if="isOpen"
      tag="div"
      :class="['control-panel-root', 'panel', { 'is-resizing': resizing }]"
      :style="{ width: `${panelWidth}px` }"
      data-control-panel
      :initial="{ x: -24, opacity: 0 }"
      :animate="{ x: 0, opacity: 1 }"
      :exit="{ x: -24, opacity: 0 }"
      :transition="{ type: 'spring', visualDuration: 0.25, bounce: 0.05 }"
      @click.stop
      @mousedown.stop
      @pointerdown.stop
    >
      <div
        class="panel-inner"
        @mousedown="handlePanelMouseDown"
      >
        <!-- Header -->
        <div class="panel-header">
          <span class="panel-title">{{ elementName || 'Edit' }}</span>
          <div class="panel-actions">
            <!-- Undo -->
            <button
              class="panel-action-button"
              :disabled="!tracker.canUndo.value"
              title="Undo (Cmd+Z)"
              @click="handleUndo"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 10h10a5 5 0 0 1 5 5v2" />
                <path d="M3 10l4-4M3 10l4 4" />
              </svg>
            </button>
            <!-- Redo -->
            <button
              class="panel-action-button"
              :disabled="!tracker.canRedo.value"
              title="Redo (Cmd+Shift+Z)"
              @click="handleRedo"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 10H11a5 5 0 0 0-5 5v2" />
                <path d="M21 10l-4-4M21 10l-4 4" />
              </svg>
            </button>
            <!-- Reset -->
            <button
              class="panel-action-button"
              :disabled="changeCount === 0"
              title="Reset all changes"
              @click="handleReset"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
            <!-- Close -->
            <button
              class="panel-action-button"
              title="Close panel"
              @click="handleClose"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <!-- CSS Property Editor or empty state -->
        <CssPropertyEditor
          v-if="element"
          :element="element"
          @change="handleChange"
        />
        <p v-else style="font-size: 13px; color: rgba(255,255,255,0.4); text-align: center; padding: 24px 0;">
          {{ isMultiSelect ? 'Edit only supports single element selection' : 'Click an element on the page to edit' }}
        </p>
      </div>

      <div
        class="panel-resize-handle"
        data-ag-pointer-gestures
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Edit panel"
        title="Drag to resize, double-click to reset"
        @pointerdown="onResizeStart"
        @pointermove="onResizeMove"
        @pointerup="onResizeEnd"
        @pointercancel="onResizeEnd"
        @dblclick="onResizeReset"
      />
    </Motion>
  </AnimatePresence>
</template>

<style scoped>
/* Design tokens — scoped to the root element */
.control-panel-root {
  --cp-surface: rgba(255, 255, 255, 0.03);
  --cp-surface-hover: rgba(255, 255, 255, 0.06);
  --cp-surface-active: rgba(255, 255, 255, 0.08);
  --cp-text-root: #FFFFFF;
  --cp-text-section: rgba(255, 255, 255, 0.5);
  --cp-text-label: rgba(255, 255, 255, 0.5);
  --cp-text-primary: rgba(255, 255, 255, 0.95);
  --cp-text-secondary: rgba(255, 255, 255, 0.6);
  --cp-text-tertiary: rgba(255, 255, 255, 0.4);
  --cp-border: rgba(255, 255, 255, 0.08);
  --cp-border-hover: rgba(255, 255, 255, 0.15);
  --cp-glass-bg: #1a1a1a;
  --cp-backdrop-blur: 20px;
  --cp-radius: 6px;
  --cp-row-height: 28px;
  --cp-accent: #3b82f6;
  --cp-shadow: 0 4px 20px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.08);
  font-family: system-ui, -apple-system, 'SF Pro Display', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Panel container — docked to the left edge, full viewport height */
.panel {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  width: 360px;
  z-index: 2147483000;
}

.panel.is-resizing {
  user-select: none;
}

/* Grab strip on the panel's right edge; straddles the border so it is easy to hit */
.panel-resize-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  right: -3px;
  width: 7px;
  cursor: col-resize;
  touch-action: none;
  z-index: 1;
}

.panel-resize-handle::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 1px;
  background: var(--cp-accent);
  opacity: 0;
  transition: opacity 0.15s;
}

.panel-resize-handle:hover::after,
.is-resizing .panel-resize-handle::after {
  opacity: 1;
}

.panel-inner {
  background: var(--cp-glass-bg);
  border: 1px solid var(--cp-border);
  border-width: 0 1px 0 0;
  border-radius: 0;
  backdrop-filter: blur(var(--cp-backdrop-blur));
  -webkit-backdrop-filter: blur(var(--cp-backdrop-blur));
  padding: 12px 0 0;
  transform: translateZ(0);
  /* Fills the dock; only the sections scroll (see CssPropertyEditor .edit-scroll). */
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  width: 100%;
  box-shadow: var(--cp-shadow);
  overscroll-behavior: none;
  -webkit-overflow-scrolling: touch;

  &::-webkit-scrollbar {
    display: none;
  }
  -ms-overflow-style: none;
  scrollbar-width: none;
}

/* Panel header — stays put; only the sections scroll */
.panel-header {
  flex-shrink: 0;
  padding: 0 16px 10px;
  margin: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  background: var(--cp-glass-bg);
}

.panel-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cp-text-root);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}

.panel-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.panel-action-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  color: var(--cp-text-label);
  transition: background 0.15s, color 0.15s;

  &:hover {
    background: var(--cp-surface-hover);
    color: var(--cp-text-primary);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  & svg {
    width: 16px;
    height: 16px;
  }
}
</style>
