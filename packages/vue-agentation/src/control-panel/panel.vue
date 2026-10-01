<script setup lang="ts">
// =============================================================================
// ControlPanel — Main panel, Agentation-styled, slides from right
// [RT-21] Receives selectedElement prop from host page
// Output handled by Agentation toolbar
// =============================================================================

import { computed, watch } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'
import CssPropertyEditor from './CssPropertyEditor.vue'
import { useCssManipulation } from './composables/use-css-manipulation'
import { useChangeTracker } from './composables/use-change-tracker'
import { useFloatingDrag } from '../composables/use-floating-drag'
import { identifyElement } from '../utils/element-identification'

const props = defineProps<{
  element: HTMLElement | null
  isOpen?: boolean
  /** When true, panel uses absolute positioning relative to parent (toolbar popover mode) */
  popover?: boolean
  /** When true, multi-select is active — inspect not supported */
  isMultiSelect?: boolean
  /** When true, panel flips below toolbar instead of above */
  toolbarNearBottom?: boolean
  /** Popover mode only: the panel is anchored to the toolbar, so dragging it
   *  should move the toolbar (keeping the pair together) instead of the
   *  panel alone. Falls back to an independent local drag when absent. */
  dragToolbar?: (e: MouseEvent) => void
  /** Live drag state from the toolbar, for the grabbing-cursor affordance while `dragToolbar` is in use. */
  isDraggingToolbar?: boolean
}>()

const emit = defineEmits<{
  'close': []
  'change': [property: string, value: string]
}>()

const manipulation = useCssManipulation()
const tracker = useChangeTracker()
const drag = useFloatingDrag()

// Snap back to the anchored position each time the panel opens fresh.
watch(() => props.isOpen, (open) => { if (open) drag.reset() })

// Popover mode: the panel is anchored to the toolbar, so dragging it should
// drag the toolbar (and the panel comes along for free, still anchored) —
// otherwise the two visually detach. Standalone/fixed mode has no toolbar to
// anchor to, so it keeps the local offset-based drag.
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

  if (props.popover && props.dragToolbar) {
    props.dragToolbar(e)
  } else {
    drag.handleMouseDown(e)
  }
}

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
      :class="['control-panel-root', popover ? 'panel-popover' : 'panel']"
      data-control-panel
      :initial="popover ? { y: toolbarNearBottom ? -10 : 10, opacity: 0, scale: 0.96 } : { x: 300, opacity: 0 }"
      :animate="popover ? { y: 0, opacity: 1, scale: 1 } : { x: 0, opacity: 1 }"
      :exit="popover ? { y: toolbarNearBottom ? -10 : 10, opacity: 0, scale: 0.96 } : { x: 300, opacity: 0 }"
      :transition="{ type: 'spring', visualDuration: 0.25, bounce: 0.05 }"
      :style="!popover ? { top: '16px', right: '16px' } : toolbarNearBottom ? { bottom: 'auto', top: 'calc(100% + 0.5rem)' } : undefined"
      @click.stop
      @mousedown.stop
      @pointerdown.stop
    >
      <div
        class="panel-inner"
        :class="{ 'is-dragging': (popover && dragToolbar) ? isDraggingToolbar : drag.isDragging.value }"
        :style="(popover && dragToolbar) ? undefined : { transform: `translate(${drag.offset.value.x}px, ${drag.offset.value.y}px)` }"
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
  --cp-row-height: 26px;
  --cp-shadow: 0 4px 20px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.08);
  font-family: system-ui, -apple-system, 'SF Pro Display', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Panel container — default: fixed (standalone page usage) */
.panel {
  position: fixed;
  z-index: 9999;
  max-height: calc(100vh - 32px);
  overflow: visible;

  & .panel-inner {
    width: 300px;
  }
}

/* Panel container — popover: absolute (toolbar-embedded usage) */
.panel-popover {
  position: absolute;
  right: 0;
  left: 0;
  bottom: calc(100% + 0.5rem);
  z-index: 1;
  overflow: visible;
}

.panel-inner {
  background: var(--cp-glass-bg);
  border: 1px solid var(--cp-border);
  border-radius: 16px;
  backdrop-filter: blur(var(--cp-backdrop-blur));
  -webkit-backdrop-filter: blur(var(--cp-backdrop-blur));
  padding: 12px 16px 14px 16px;
  transform: translateZ(0);
  transform-origin: top right;
  /* Height follows the tallest tab (see CssPropertyEditor .tab-panels), capped
     by the space above the toolbar; only the tab panels scroll past that. */
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 120px);
  overflow: hidden;
  width: 100%;
  box-shadow: var(--cp-shadow);
  overscroll-behavior: none;
  -webkit-overflow-scrolling: touch;
  cursor: grab;

  &::-webkit-scrollbar {
    display: none;
  }
  -ms-overflow-style: none;
  scrollbar-width: none;

  &.is-dragging {
    cursor: grabbing;
    user-select: none;
  }
}

/* Panel header — stays put; only the tab panels scroll */
.panel-header {
  flex-shrink: 0;
  padding: 0 0 10px 0;
  margin: 0 0 10px 0;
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
