<script setup lang="ts">
// =============================================================================
// RearrangeOverlay — Drag-to-reorder page sections overlay
// =============================================================================
//
// Renders detected page sections as draggable/reorderable blocks. Supports:
//   - Drag-to-reorder sections vertically
//   - Click-to-select (single + multi-select with Shift/Cmd)
//   - Click-to-capture additional elements from page
//   - Delete captured sections
//   - Reset to original positions
//   - Visual feedback: ghost element, drop indicators, section labels, moved badge
//
// Ported from React design-mode/rearrange.tsx (1060 lines).
//

import {
  ref,
  computed,
  watch,
  onMounted,
  onUnmounted,
  type CSSProperties,
} from 'vue'
import type { DetectedSection, RearrangeState } from '../utils/design-mode-types'
import { detectPageSections, captureElement } from '../utils/design-mode-section-detection'
import { originalSetTimeout } from '../utils/freeze-animations'
import styles from '../styles/design-mode.module.scss'

// =============================================================================
// Props / Emits
// =============================================================================

interface Props {
  /** Whether rearrange mode is active */
  isActive: boolean
  /** Whether the overlay should be in light mode */
  isLight: boolean
  /** Current page scroll offset */
  scrollY: number
  /** External clear signal — bump to reset all sections */
  clearSignal?: number
  /** External deselect signal — bump to deselect all */
  deselectSignal?: number
}

const props = withDefaults(defineProps<Props>(), {
  clearSignal: 0,
  deselectSignal: 0,
})

const emit = defineEmits<{
  /** Emitted whenever the sections order changes (for annotation sync) */
  'sections-changed': [sections: DetectedSection[]]
  /** Emitted when rearrange state should be saved */
  'save-state': [state: RearrangeState]
  /** Rearrange mode closed (e.g. user clicks outside) */
  close: []
}>()

// =============================================================================
// State
// =============================================================================

/** Detected/captured sections (in current display order) */
const sections = ref<DetectedSection[]>([])

/** Original order of section IDs (before any rearranging) */
const originalOrder = ref<string[]>([])

/** Timestamp when sections were last detected */
const detectedAt = ref(0)

/** Selected section IDs */
const selectedIds = ref<Set<string>>(new Set())

/** ID of section currently being dragged */
const draggingId = ref<string | null>(null)

/** Current drag Y position (viewport coords) */
const dragY = ref(0)

/** Drop indicator target index (where dragged item would land) */
const dropIndex = ref<number | null>(null)

/** Whether click-to-capture mode is active */
const isCapturing = ref(false)

/** Hover highlight rect for capture mode */
const captureHoverRect = ref<DOMRect | null>(null)

/** Element under cursor in capture mode */
const captureHoverEl = ref<HTMLElement | null>(null)

/** Whether overlay is entering exit animation */
const isExiting = ref(false)

/** Track which sections have been moved from original position */
const movedIds = computed(() => {
  const current = sections.value.map(s => s.id)
  const original = originalOrder.value
  const moved = new Set<string>()
  current.forEach((id, idx) => {
    const origIdx = original.indexOf(id)
    if (origIdx !== -1 && origIdx !== idx) moved.add(id)
  })
  return moved
})

// =============================================================================
// Section Detection
// =============================================================================

function detect() {
  const detected = detectPageSections()
  sections.value = detected
  originalOrder.value = detected.map(s => s.id)
  detectedAt.value = Date.now()
  selectedIds.value = new Set()
}

// Detect on mount when active
onMounted(() => {
  if (props.isActive) {
    originalSetTimeout(detect, 50)
  }
})

watch(
  () => props.isActive,
  (active) => {
    if (active) {
      originalSetTimeout(detect, 50)
    } else {
      // Reset on deactivate
      draggingId.value = null
      dropIndex.value = null
      isCapturing.value = false
      captureHoverRect.value = null
      captureHoverEl.value = null
    }
  },
)

// =============================================================================
// Clear / Deselect signals
// =============================================================================

watch(
  () => props.clearSignal,
  (sig, prev) => {
    if (sig !== prev) {
      isExiting.value = true
      originalSetTimeout(() => {
        sections.value = []
        originalOrder.value = []
        selectedIds.value = new Set()
        isExiting.value = false
      }, 200)
    }
  },
)

watch(
  () => props.deselectSignal,
  (sig, prev) => {
    if (sig !== prev) {
      selectedIds.value = new Set()
    }
  },
)

// =============================================================================
// Selection
// =============================================================================

function selectSection(id: string, event: MouseEvent) {
  if (isCapturing.value) return

  if (event.shiftKey || event.metaKey || event.ctrlKey) {
    // Multi-select: toggle this section
    const next = new Set(selectedIds.value)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    selectedIds.value = next
  } else {
    // Single select: deselect all others, select this one
    if (selectedIds.value.has(id) && selectedIds.value.size === 1) {
      // Clicking already-selected single item deselects
      selectedIds.value = new Set()
    } else {
      selectedIds.value = new Set([id])
    }
  }
}

function deselectAll() {
  selectedIds.value = new Set()
}

// =============================================================================
// Delete sections
// =============================================================================

function deleteSection(id: string, event: MouseEvent) {
  event.stopPropagation()
  sections.value = sections.value.filter(s => s.id !== id)
  const next = new Set(selectedIds.value)
  next.delete(id)
  selectedIds.value = next
  emitSectionsChanged()
}

function deleteSelected() {
  const ids = selectedIds.value
  sections.value = sections.value.filter(s => !ids.has(s.id))
  selectedIds.value = new Set()
  emitSectionsChanged()
}

// =============================================================================
// Reset
// =============================================================================

function resetOrder() {
  // Restore original detection order
  const original = originalOrder.value
  const byId = new Map(sections.value.map(s => [s.id, s]))
  const reordered: DetectedSection[] = []
  for (const id of original) {
    const s = byId.get(id)
    if (s) reordered.push(s)
  }
  sections.value = reordered
  selectedIds.value = new Set()
  emitSectionsChanged()
}

function emitSectionsChanged() {
  emit('sections-changed', sections.value)
  emit('save-state', {
    sections: sections.value,
    originalOrder: originalOrder.value,
    detectedAt: detectedAt.value,
  })
}

// =============================================================================
// Drag-to-reorder
// =============================================================================

/** Y-offset from pointer to section top when drag started */
let dragOffsetY = 0

function startDrag(id: string, event: MouseEvent) {
  if (isCapturing.value) return
  // Ignore right-click
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()

  const section = sections.value.find(s => s.id === id)
  if (!section) return

  // Compute offset so the block doesn't jump to cursor origin
  const rectY = section.currentRect.y - props.scrollY
  dragOffsetY = event.clientY - rectY

  draggingId.value = id
  dragY.value = event.clientY

  // Select the dragged section
  if (!selectedIds.value.has(id)) {
    selectedIds.value = new Set([id])
  }

  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragEnd)
}

function onDragMove(event: MouseEvent) {
  if (!draggingId.value) return
  dragY.value = event.clientY
  updateDropIndex(event.clientY)
}

function onDragEnd(_event: MouseEvent) {
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)

  if (draggingId.value && dropIndex.value !== null) {
    reorder(draggingId.value, dropIndex.value)
  }

  draggingId.value = null
  dropIndex.value = null
}

/**
 * Compute the drop index based on current drag Y position.
 * Drop index is where the dragged item would be inserted.
 */
function updateDropIndex(clientY: number) {
  const id = draggingId.value
  if (!id) return

  const draggedIdx = sections.value.findIndex(s => s.id === id)
  if (draggedIdx === -1) return

  let targetIdx = draggedIdx

  // Check each section midpoint to find insertion index
  for (let i = 0; i < sections.value.length; i++) {
    if (sections.value[i].id === id) continue
    const rect = sections.value[i].currentRect
    const viewportY = rect.y - props.scrollY
    const midY = viewportY + rect.height / 2
    if (clientY < midY) {
      targetIdx = i
      break
    } else {
      targetIdx = i + 1
    }
  }

  dropIndex.value = targetIdx
}

/**
 * Move the section at `fromId` to `toIndex` in the array.
 */
function reorder(fromId: string, toIndex: number) {
  const arr = [...sections.value]
  const fromIndex = arr.findIndex(s => s.id === fromId)
  if (fromIndex === -1) return

  const [item] = arr.splice(fromIndex, 1)
  // Adjust target index after removal
  const adjustedTarget = fromIndex < toIndex ? toIndex - 1 : toIndex
  arr.splice(adjustedTarget, 0, item)

  sections.value = arr
  emitSectionsChanged()
}

// =============================================================================
// Click-to-capture additional elements
// =============================================================================

function enableCapture() {
  isCapturing.value = true
}

function disableCapture() {
  isCapturing.value = false
  captureHoverRect.value = null
  captureHoverEl.value = null
}

function onCaptureMouseMove(event: MouseEvent) {
  if (!isCapturing.value) return

  // Find element under cursor, skipping the overlay itself
  const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
  if (!el || el.closest('[data-feedback-toolbar]')) {
    captureHoverRect.value = null
    captureHoverEl.value = null
    return
  }

  captureHoverEl.value = el
  captureHoverRect.value = el.getBoundingClientRect()
}

function onCaptureClick(event: MouseEvent) {
  if (!isCapturing.value) return
  event.preventDefault()
  event.stopPropagation()

  const el = captureHoverEl.value
  if (!el || el.closest('[data-feedback-toolbar]')) return

  const captured = captureElement(el)
  sections.value = [...sections.value, captured]
  originalOrder.value = [...originalOrder.value, captured.id]
  emitSectionsChanged()

  disableCapture()
}

// =============================================================================
// Section style computation
// =============================================================================

/**
 * Compute the viewport-relative CSS style for a section outline.
 * Fixed sections use viewport Y directly; scrolling sections subtract scrollY.
 */
function sectionStyle(section: DetectedSection, isDragging: boolean): CSSProperties {
  const rect = section.currentRect
  const viewportY = section.isFixed ? rect.y : rect.y - props.scrollY

  // During drag: show ghost at cursor position
  const top = isDragging
    ? dragY.value - dragOffsetY
    : viewportY

  return {
    left: `${rect.x}px`,
    top: `${top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    zIndex: isDragging ? '99998' : undefined,
    opacity: isDragging ? '0.85' : undefined,
    // Color-code by section type
    borderColor: sectionBorderColor(section),
    backgroundColor: sectionBgColor(section),
  }
}

const SECTION_COLORS: Record<string, { border: string; bg: string }> = {
  nav: { border: 'rgba(59,130,246,0.5)', bg: 'rgba(59,130,246,0.06)' },
  header: { border: 'rgba(59,130,246,0.5)', bg: 'rgba(59,130,246,0.06)' },
  footer: { border: 'rgba(107,114,128,0.4)', bg: 'rgba(107,114,128,0.04)' },
  main: { border: 'rgba(34,197,94,0.4)', bg: 'rgba(34,197,94,0.04)' },
  section: { border: 'rgba(139,92,246,0.4)', bg: 'rgba(139,92,246,0.04)' },
  article: { border: 'rgba(239,68,68,0.35)', bg: 'rgba(239,68,68,0.04)' },
  aside: { border: 'rgba(245,158,11,0.4)', bg: 'rgba(245,158,11,0.04)' },
}

function sectionBorderColor(section: DetectedSection): string {
  if (selectedIds.value.has(section.id)) return 'rgba(59,130,246,0.8)'
  return SECTION_COLORS[section.tagName]?.border ?? 'rgba(150,150,150,0.4)'
}

function sectionBgColor(section: DetectedSection): string {
  if (selectedIds.value.has(section.id)) return 'rgba(59,130,246,0.08)'
  return SECTION_COLORS[section.tagName]?.bg ?? 'rgba(150,150,150,0.04)'
}

/**
 * CSS for the label badge color (matches border color).
 */
function labelBgColor(section: DetectedSection): string {
  const border = SECTION_COLORS[section.tagName]?.border ?? 'rgba(150,150,150,0.5)'
  if (selectedIds.value.has(section.id)) return 'rgba(59,130,246,0.8)'
  // Make label slightly more opaque than the border
  return border.replace(/[\d.]+\)$/, '0.7)')
}

// =============================================================================
// Drop indicator position
// =============================================================================

/**
 * Compute viewport Y for the drop indicator line.
 * The line appears above the section at dropIndex.
 */
const dropIndicatorStyle = computed((): CSSProperties | null => {
  if (draggingId.value === null || dropIndex.value === null) return null

  const idx = dropIndex.value
  const nonDragging = sections.value.filter(s => s.id !== draggingId.value)

  let y: number
  if (nonDragging.length === 0) {
    y = 0
  } else if (idx >= nonDragging.length) {
    // After last
    const last = nonDragging[nonDragging.length - 1]
    y = (last.isFixed ? last.currentRect.y : last.currentRect.y - props.scrollY) + last.currentRect.height
  } else {
    const target = nonDragging[Math.max(0, idx)]
    y = target.isFixed ? target.currentRect.y : target.currentRect.y - props.scrollY
  }

  return {
    position: 'fixed',
    left: '0',
    right: '0',
    top: `${y}px`,
    height: '3px',
    background: 'rgba(59,130,246,0.7)',
    borderRadius: '2px',
    zIndex: '99999',
    pointerEvents: 'none',
    boxShadow: '0 0 6px rgba(59,130,246,0.4)',
  }
})

// =============================================================================
// Capture hover highlight style
// =============================================================================

const captureHoverStyle = computed((): CSSProperties | null => {
  if (!captureHoverRect.value) return null
  const r = captureHoverRect.value
  return {
    position: 'fixed',
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    border: '2px dashed rgba(59,130,246,0.5)',
    borderRadius: '4px',
    background: 'rgba(59,130,246,0.06)',
    pointerEvents: 'none',
    zIndex: '99996',
  }
})

// =============================================================================
// Overlay class
// =============================================================================

const overlayClass = computed(() => [
  styles.rearrangeOverlay,
  props.isLight ? styles.light : undefined,
  isExiting.value ? styles.overlayExiting : undefined,
])

// =============================================================================
// Computed section lists
// =============================================================================

const visibleSections = computed(() =>
  sections.value.filter(s => s.id !== draggingId.value),
)

const draggingSection = computed(() =>
  draggingId.value ? sections.value.find(s => s.id === draggingId.value) ?? null : null,
)

const hasMovedSections = computed(() => movedIds.value.size > 0)

// =============================================================================
// Keyboard: Delete selected on Backspace/Delete, Escape to cancel/deselect
// =============================================================================

function onKeyDown(event: KeyboardEvent) {
  if (!props.isActive) return
  if (event.key === 'Backspace' || event.key === 'Delete') {
    if (selectedIds.value.size > 0) {
      event.preventDefault()
      deleteSelected()
    }
  }
  if (event.key === 'Escape') {
    if (isCapturing.value) {
      disableCapture()
    } else {
      deselectAll()
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  // Clean up any in-progress drag listeners
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
})
</script>

<template>
  <!-- Render only when rearrange mode is active -->
  <div
    v-if="isActive"
    :class="overlayClass"
    data-feedback-toolbar
    :style="isCapturing ? { cursor: 'crosshair', pointerEvents: 'auto' } as CSSProperties : {}"
    @mousemove="onCaptureMouseMove"
    @click="onCaptureClick"
  >

    <!-- ── Capture hover highlight (shown when capture mode is on) ──────────── -->
    <div
      v-if="isCapturing && captureHoverStyle"
      :style="captureHoverStyle"
    />

    <!-- ── Drop indicator line (shows where section will land during drag) ──── -->
    <div
      v-if="draggingId && dropIndicatorStyle"
      :style="dropIndicatorStyle"
    />

    <!-- ── Dragging ghost (section following cursor during drag) ────────────── -->
    <div
      v-if="draggingSection"
      :class="[styles.sectionOutline, styles.dragging]"
      :style="sectionStyle(draggingSection, true)"
      data-feedback-toolbar
    >
      <div
        :class="styles.sectionLabel"
        :style="{ background: labelBgColor(draggingSection) }"
      >
        {{ draggingSection.label }}
      </div>
    </div>

    <!-- ── Section outlines ─────────────────────────────────────────────────── -->
    <template v-for="section in visibleSections" :key="section.id">
      <div
        :class="[
          styles.sectionOutline,
          selectedIds.has(section.id) ? styles.selected : undefined,
          movedIds.has(section.id) ? styles.settled : undefined,
          isExiting ? styles.exiting : undefined,
        ]"
        :style="sectionStyle(section, false)"
        data-feedback-toolbar
        @mousedown="startDrag(section.id, $event)"
        @click.stop="selectSection(section.id, $event)"
      >
        <!-- Section label badge (top-left, color-coded by tag type) -->
        <div
          :class="styles.sectionLabel"
          :style="{ background: labelBgColor(section) }"
        >
          {{ section.label }}
          <template v-if="section.isFixed"> · fixed</template>
        </div>

        <!-- "MOVED" badge — visible when section is not in original position -->
        <div
          :class="[styles.movedBadge, movedIds.has(section.id) ? styles.badgeVisible : undefined]"
        >
          MOVED
        </div>

        <!-- Section dimensions readout (bottom-right) -->
        <div :class="styles.sectionDimensions">
          {{ Math.round(section.currentRect.width) }} × {{ Math.round(section.currentRect.height) }}
        </div>

        <!-- Delete button — visible when selected (hover also triggers via CSS) -->
        <button
          :style="{
            position: 'absolute',
            top: '4px',
            right: '4px',
            width: '20px',
            height: '20px',
            borderRadius: '4px',
            border: 'none',
            background: 'rgba(239,68,68,0.15)',
            color: 'rgba(239,68,68,0.8)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '14px',
            lineHeight: '1',
            fontFamily: 'inherit',
            padding: '0',
            opacity: selectedIds.has(section.id) ? '1' : '0',
            transition: 'opacity 0.15s ease, background 0.12s ease',
            pointerEvents: 'auto',
          } as CSSProperties"
          title="Remove section"
          @click.stop="deleteSection(section.id, $event)"
          @mouseenter="($event.currentTarget as HTMLElement).style.opacity = '1'"
          @mouseleave="($event.currentTarget as HTMLElement).style.opacity = selectedIds.has(section.id) ? '1' : '0'"
        >
          ×
        </button>

        <!-- Drag handle grip (top-center pill indicator) -->
        <div
          :style="{
            position: 'absolute',
            top: '6px',
            left: '50%',
            transform: 'translateX(-50%)',
            width: '32px',
            height: '4px',
            borderRadius: '2px',
            background: 'rgba(255,255,255,0.25)',
            pointerEvents: 'none',
          } as CSSProperties"
        />
      </div>
    </template>

    <!-- ── Original position outlines (ghost showing where section was) ──────── -->
    <template
      v-for="section in visibleSections.filter(s => movedIds.has(s.id))"
      :key="`orig-${section.id}`"
    >
      <div
        :class="styles.originalOutline"
        :style="{
          left: `${section.originalRect.x}px`,
          top: `${section.isFixed
            ? section.originalRect.y
            : section.originalRect.y - scrollY}px`,
          width: `${section.originalRect.width}px`,
          height: `${section.originalRect.height}px`,
        } as CSSProperties"
        data-feedback-toolbar
      >
        <div :class="styles.originalLabel">original position</div>
      </div>
    </template>

    <!-- ── Controls bar (section count, reset, capture, delete selected) ─────── -->
    <div
      v-if="sections.length > 0"
      :style="{
        position: 'fixed',
        bottom: '72px',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        zIndex: '99999',
        pointerEvents: 'auto',
        background: isLight ? 'rgba(255,255,255,0.95)' : 'rgba(20,20,20,0.95)',
        border: isLight ? '1px solid rgba(0,0,0,0.12)' : '1px solid rgba(255,255,255,0.1)',
        borderRadius: '8px',
        padding: '6px 10px',
        boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
        backdropFilter: 'blur(8px)',
        fontSize: '11px',
        fontFamily: '-apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif',
        userSelect: 'none',
        whiteSpace: 'nowrap',
      } as CSSProperties"
      data-feedback-toolbar
    >
      <!-- Section count chip -->
      <span
        :style="{
          color: isLight ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)',
          fontSize: '10px',
          paddingRight: '4px',
        }"
      >
        {{ sections.length }} section{{ sections.length !== 1 ? 's' : '' }}
      </span>

      <!-- Separator -->
      <div
        :style="{
          width: '1px',
          height: '16px',
          background: isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)',
          flexShrink: '0',
        }"
      />

      <!-- Reset order button (only when sections have been moved) -->
      <button
        v-if="hasMovedSections"
        :style="{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'rgba(239,68,68,0.8)',
          fontSize: '11px',
          padding: '2px 4px',
          borderRadius: '4px',
          fontFamily: 'inherit',
        }"
        title="Reset to original order"
        @click.stop="resetOrder"
      >
        Reset order
      </button>

      <!-- Capture element button -->
      <button
        :style="{
          background: isCapturing ? 'rgba(59,130,246,0.15)' : 'none',
          border: isCapturing ? '1px solid rgba(59,130,246,0.4)' : '1px solid transparent',
          cursor: 'pointer',
          color: isCapturing
            ? 'rgba(59,130,246,0.9)'
            : isLight ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)',
          fontSize: '11px',
          padding: '2px 6px',
          borderRadius: '4px',
          fontFamily: 'inherit',
          transition: 'background 0.12s, border-color 0.12s, color 0.12s',
        } as CSSProperties"
        :title="isCapturing ? 'Click an element to capture it (Esc to cancel)' : 'Click to capture additional element'"
        @click.stop="isCapturing ? disableCapture() : enableCapture()"
      >
        {{ isCapturing ? '↩ Capturing...' : '+ Capture' }}
      </button>

      <!-- Delete selected button (only when there is a selection) -->
      <button
        v-if="selectedIds.size > 0"
        :style="{
          background: 'rgba(239,68,68,0.1)',
          border: '1px solid rgba(239,68,68,0.3)',
          cursor: 'pointer',
          color: 'rgba(239,68,68,0.9)',
          fontSize: '11px',
          padding: '2px 6px',
          borderRadius: '4px',
          fontFamily: 'inherit',
        } as CSSProperties"
        :title="`Remove ${selectedIds.size} selected section${selectedIds.size !== 1 ? 's' : ''}`"
        @click.stop="deleteSelected"
      >
        Remove ({{ selectedIds.size }})
      </button>
    </div>

    <!-- ── Empty state hint ──────────────────────────────────────────────────── -->
    <div
      v-if="sections.length === 0"
      :style="{
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        textAlign: 'center',
        pointerEvents: 'none',
        fontFamily: '-apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif',
        color: isLight ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.4)',
        fontSize: '13px',
        lineHeight: '1.6',
        zIndex: '99999',
      } as CSSProperties"
      data-feedback-toolbar
    >
      No sections detected.
      <br />
      <span :style="{ fontSize: '11px', opacity: '0.7' }">
        Use the Capture button to add elements manually.
      </span>
    </div>
  </div>
</template>
