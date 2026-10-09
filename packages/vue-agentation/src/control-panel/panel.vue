<script setup lang="ts">
// =============================================================================
// ControlPanel — Main panel, Agentation-styled, slides from right
// [RT-21] Receives selectedElement prop from host page
// Output handled by Agentation toolbar
// =============================================================================

import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'
import CssPropertyEditor from './CssPropertyEditor.vue'
import { useCssManipulation } from './composables/use-css-manipulation'
import { useChangeTracker } from './composables/use-change-tracker'
import { useFloatingDrag } from '../composables/use-floating-drag'
import { usePopupPair } from '../composables/use-popup-pair'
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
}>()

const emit = defineEmits<{
  'close': []
  'change': [property: string, value: string]
}>()

const manipulation = useCssManipulation()
const tracker = useChangeTracker()
const drag = useFloatingDrag()
const pair = usePopupPair()

// Snap back to the anchored position each time the panel opens fresh.
watch(() => props.isOpen, (open) => { if (open) drag.reset() })

// ─── Pairing with the feedback popup ─────────────────────────────────────────
// Popover mode docks above the toolbar. While a feedback popup is open the
// panel docks beside it instead — left by default, right when the left lacks
// room — and both share one drag (see use-popup-pair.ts). The toolbar stays.

const PANEL_WIDTH = 332
const PAIR_GAP = 8
const EDGE_MARGIN = 16
/** Below this the panel stops shrinking to keep the edges aligned and
 *  shifts to stay on screen instead. */
const PAIRED_MIN_HEIGHT = 360

const innerRef = ref<HTMLElement | null>(null)
const panelHeight = ref(0)
const viewport = ref({ width: 0, height: 0 })
let resizeObserver: ResizeObserver | null = null

function handleWindowResize() {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}

onMounted(() => {
  handleWindowResize()
  window.addEventListener('resize', handleWindowResize)
})

watch(innerRef, (el, prev) => {
  resizeObserver ??= new ResizeObserver(() => {
    panelHeight.value = innerRef.value?.offsetHeight ?? 0
  })
  if (prev) resizeObserver.unobserve(prev)
  if (el) resizeObserver.observe(el)
}, { immediate: true, flush: 'post' })

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleWindowResize)
  resizeObserver?.disconnect()
  pair.shiftX.value = 0
})

const isPaired = computed(() => !!props.popover && !!props.isOpen && !!pair.owner.value && !!pair.anchor.value)

// Placement from the popup's anchored box (before drag and shift), so the
// chosen side and shift stay put while the pair is dragged.
const pairLayout = computed(() => {
  const anchor = pair.anchor.value
  if (!isPaired.value || !anchor) return null
  const { width, height } = pair.size.value
  const vw = viewport.value.width
  const vh = viewport.value.height

  const popupLeft = anchor.centerX - width / 2
  const popupRight = popupLeft + width
  const popupTop = anchor.top ?? vh - (anchor.bottom ?? 0) - height
  const needed = PANEL_WIDTH + PAIR_GAP
  const roomLeft = popupLeft - EDGE_MARGIN
  const roomRight = vw - EDGE_MARGIN - popupRight

  // Neither side fits: take the roomier one and push the popup away from it.
  let side: 'left' | 'right'
  let shift = 0
  if (roomLeft >= needed) side = 'left'
  else if (roomRight >= needed) side = 'right'
  else if (roomLeft >= roomRight) {
    side = 'left'
    shift = Math.min(needed - roomLeft, Math.max(0, roomRight))
  } else {
    side = 'right'
    shift = -Math.min(needed - roomRight, Math.max(0, roomLeft))
  }

  const left = side === 'left' ? popupLeft + shift - needed : popupRight + shift + PAIR_GAP
  // Tops line up; bottoms when the popup opens upward. The panel shrinks to
  // the room on that side (its tab panels scroll), then keeps on screen.
  const opensUp = anchor.bottom !== undefined
  const room = opensUp ? popupTop + height - EDGE_MARGIN : vh - EDGE_MARGIN - popupTop
  const maxHeight = Math.min(vh - 2 * EDGE_MARGIN, Math.max(PAIRED_MIN_HEIGHT, room))
  const ownHeight = Math.min(panelHeight.value, maxHeight)
  const alignedTop = opensUp ? popupTop + height - ownHeight : popupTop
  const top = Math.max(EDGE_MARGIN, Math.min(vh - EDGE_MARGIN - ownHeight, alignedTop))
  return { left, top, shift, maxHeight }
})

watch(() => pairLayout.value?.shift ?? 0, (shift) => { pair.shiftX.value = shift }, { immediate: true })
watch(isPaired, () => drag.reset())

const rootStyle = computed(() => {
  const layout = pairLayout.value
  if (layout) {
    const offset = pair.drag.offset.value
    return {
      left: `${layout.left + offset.x}px`,
      top: `${layout.top + offset.y}px`,
      right: 'auto',
      bottom: 'auto',
    }
  }
  if (!props.popover) return { top: '16px', right: '16px' }
  return props.toolbarNearBottom ? { bottom: 'auto', top: 'calc(100% + 0.5rem)' } : undefined
})

const activeDrag = computed(() => isPaired.value ? pair.drag : drag)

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

  activeDrag.value.handleMouseDown(e)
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
      :class="['control-panel-root', popover ? 'panel-popover' : 'panel', { 'panel-paired': isPaired, 'pair-dragging': isPaired && pair.drag.isDragging.value }]"
      data-control-panel
      :initial="popover ? { y: toolbarNearBottom ? -10 : 10, opacity: 0, scale: 0.96 } : { x: 300, opacity: 0 }"
      :animate="popover ? { y: 0, opacity: 1, scale: 1 } : { x: 0, opacity: 1 }"
      :exit="popover ? { y: toolbarNearBottom ? -10 : 10, opacity: 0, scale: 0.96 } : { x: 300, opacity: 0 }"
      :transition="{ type: 'spring', visualDuration: 0.25, bounce: 0.05 }"
      :style="rootStyle"
      @click.stop
      @mousedown.stop
      @pointerdown.stop
    >
      <div
        ref="innerRef"
        class="panel-inner"
        :class="{ 'is-dragging': activeDrag.isDragging.value }"
        :style="pairLayout ? { maxHeight: `${pairLayout.maxHeight}px` } : { transform: `translate(${drag.offset.value.x}px, ${drag.offset.value.y}px)` }"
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
  width: 332px;
  bottom: calc(100% + 0.5rem);
  z-index: 1;
  overflow: visible;
}

/* Popover docked beside the feedback popup — left/top come from pairLayout.
   Left/top ease like the popup's retarget slide, except mid-drag. */
.panel-paired {
  position: fixed;
  transition: left 180ms cubic-bezier(0.4, 0, 0.2, 1), top 180ms cubic-bezier(0.4, 0, 0.2, 1);

  &.pair-dragging {
    transition: none;
  }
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
