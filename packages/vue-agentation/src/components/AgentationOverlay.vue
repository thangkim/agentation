<script setup lang="ts">
/**
 * AgentationOverlay — full-viewport transparent interaction layer
 *
 * Renders on top of the page when the toolbar is active (non-design mode).
 * Responsibilities:
 *   - Hover highlight: tracks mouse, shows outline rect on hovered element
 *   - Hover tooltip: shows element name near cursor
 *   - Click-to-annotate: single click or cmd+shift+click multi-select
 *   - Drag selection: click+drag previews detected elements and finalizes a pending annotation
 *   - Pending-annotation highlights and marker pin
 *   - Editing-annotation highlight
 *   - Annotation markers (AnnotationMarker) and popups (AnnotationPopup)
 *   - blockInteractions mode: captures all pointer events (prevents click-through)
 */
import { computed, watch, type CSSProperties } from 'vue'
import type { Annotation } from '../types'
import type { PendingAnnotation } from '../composables/use-annotations'
import type { ToolbarSettings } from '../composables/use-toolbar-state'
import { OUTPUT_TO_VUE_MODE, type VueComponentMode } from '../utils/generate-output'
import { parseComputedStylesString } from '../utils/element-identification'
import { useOverlayInteraction } from '../composables/use-overlay-interaction'
import AnnotationMarker from './AnnotationMarker.vue'
import AnnotationPopup from './AnnotationPopup.vue'
import styles from '../styles/toolbar.module.scss'

// =============================================================================
// Props / Emits
// =============================================================================

interface Props {
  isActive: boolean
  annotations: Annotation[]
  /** Currently hovered element info (null when nothing hovered) */
  hoverInfo?: { rect: DOMRect; elementName: string; vueComponents?: string } | null
  hoverPosition?: { x: number; y: number }
  pendingAnnotation?: PendingAnnotation | null
  /** Whether the pending popup is in its exit animation */
  pendingExiting?: boolean
  editingAnnotation?: Annotation | null
  /** Whether the edit popup is in its exit animation */
  editExiting?: boolean
  markersVisible: boolean
  markersExiting: boolean
  isDarkMode: boolean
  showMarkers: boolean
  scrollY: number
  settings: ToolbarSettings
  isFrozen: boolean
  isDesignMode: boolean
  isDrawMode: boolean
  blockInteractions: boolean
  /** Markers currently playing their delete-exit animation */
  exitingMarkerIds?: Set<string>
  /** Markers whose numbers have been animated in */
  animatedMarkers?: Set<string>
  /** Markers currently deleting */
  deletingMarkerId?: string | null
  /** The marker the user is hovering */
  hoveredMarkerId?: string | null
  /** Index to start renumber animation from */
  renumberFrom?: number | null
  /** Whether any annotation is being edited right now */
  isEditingAny?: boolean
  /** Whether bulk-clear animation is in progress */
  isClearing?: boolean
  hoveredTargetElement?: HTMLElement | null
  hoveredTargetElements?: HTMLElement[]
  editingTargetElement?: HTMLElement | null
  editingTargetElements?: HTMLElement[]
}

const props = withDefaults(defineProps<Props>(), {
  hoverInfo: null,
  pendingAnnotation: null,
  pendingExiting: false,
  editingAnnotation: null,
  editExiting: false,
  exitingMarkerIds: () => new Set(),
  animatedMarkers: () => new Set(),
  deletingMarkerId: null,
  hoveredMarkerId: null,
  renumberFrom: null,
  isEditingAny: false,
  isClearing: false,
  hoveredTargetElement: null,
  hoveredTargetElements: () => [],
  editingTargetElement: null,
  editingTargetElements: () => [],
})

const emit = defineEmits<{
  /** Forwarded from hover tracking — null means no element under cursor */
  hover: [info: { rect: DOMRect; elementName: string } | null]
  /** Forwarded mouse position on hover */
  'hover-position': [pos: { x: number; y: number }]
  /** User clicked (or cmd+shift+clicked) an element */
  'click-element': [pending: PendingAnnotation]
  /** Pending popup cancel */
  'cancel-annotation': []
  /** Pending popup submit */
  'submit-annotation': [comment: string]
  /** Edit popup save */
  'edit-annotation': [comment: string]
  /** Edit popup delete */
  'delete-annotation': []
  /** Marker hover enter/leave */
  'marker-hover': [annotation: Annotation | null]
  /** Marker clicked */
  'marker-click': [annotation: Annotation]
  /** Active cmd+shift selection count */
  'pending-multi-select-count-change': [count: number]
}>()

// =============================================================================
// Overlay interaction (hover, drag, click)
// =============================================================================

const {
  isDragging,
  dragRectRef,
  dragHighlightRects,
  isScrolling,
  pendingMultiSelectElements,
  createMultiSelectPendingAnnotation,
  clearPendingMultiSelect,
  handleMouseMove,
  handleMouseDown,
  dragRectStyle,
} = useOverlayInteraction({
  isInteractive: () =>
    props.isActive &&
    !props.isDesignMode &&
    !props.isDrawMode &&
    !props.pendingAnnotation &&
    !props.editingAnnotation,
  getScrollY: () => props.scrollY,
  getVueMode: () => {
    if (!props.settings.vueEnabled) return 'off'
    return OUTPUT_TO_VUE_MODE[props.settings.outputDetail] as 'off' | 'filtered' | 'smart' | 'all'
  },
  onHover: (info) => emit('hover', info),
  onHoverPosition: (x, y) => emit('hover-position', { x, y }),
  onClickElement: (pending) => emit('click-element', pending),
})

watch(
  () => pendingMultiSelectElements.value.length,
  (count) => emit('pending-multi-select-count-change', count),
  { immediate: true },
)

defineExpose({
  createMultiSelectPendingAnnotation,
  clearPendingMultiSelect,
})

// =============================================================================
// Computed
// =============================================================================

/** Annotations rendered as markers (excludes placement/rearrange kinds) */
const visibleAnnotations = computed(() =>
  props.annotations.filter(
    (a) =>
      !props.exitingMarkerIds.has(a.id) &&
      a.kind !== 'placement' &&
      a.kind !== 'rearrange',
  ),
)

const exitingAnnotations = computed(() =>
  props.annotations.filter((a) => props.exitingMarkerIds.has(a.id)),
)

/** Show hover rect only when: active, not pending, not scrolling, not dragging */
const showHoverHighlight = computed(
  () =>
    !!props.hoverInfo?.rect &&
    !props.pendingAnnotation &&
    !isScrolling.value &&
    !isDragging.value,
)

/** Hover highlight rect style */
const hoverHighlightStyle = computed((): CSSProperties => {
  if (!props.hoverInfo?.rect) return {}
  const r = props.hoverInfo.rect
  return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
})

/** Hover tooltip style — clamped to viewport */
const hoverTooltipStyle = computed((): CSSProperties => {
  if (!props.hoverInfo || !props.hoverPosition) return {}
  const offsetY = props.hoverInfo.vueComponents ? 48 : 32
  return {
    left: `${Math.max(8, Math.min(props.hoverPosition.x, window.innerWidth - 100))}px`,
    top: `${Math.max(8, props.hoverPosition.y - offsetY)}px`,
  }
})

/** Popup position style for a given marker X% and Y px (absolute) */
function popupStyle(markerXPct: number, markerYAbs: number, isFixed: boolean): CSSProperties {
  const markerY = isFixed ? markerYAbs : markerYAbs - props.scrollY
  const centeredLeft = Math.max(160, Math.min(window.innerWidth - 160, (markerXPct / 100) * window.innerWidth))
  const posY: CSSProperties =
    markerY > window.innerHeight - 290
      ? { bottom: `${window.innerHeight - markerY + 20}px` }
      : { top: `${markerY + 20}px` }
  return { left: `${centeredLeft}px`, ...posY }
}

/** Tooltip position for a marker (viewport-clamped) */
function markerTooltipStyle(annotation: Annotation): CSSProperties {
  const markerX = (annotation.x / 100) * window.innerWidth
  const markerY = annotation.y
  const tooltipMaxWidth = 200
  const gap = 10

  const result: CSSProperties = {}

  const spaceBelow = window.innerHeight - markerY - 22 - gap
  if (spaceBelow < 80) {
    result.top = 'auto'
    result.bottom = `calc(100% + ${gap}px)`
  }

  const centerX = markerX - tooltipMaxWidth / 2
  if (centerX < 10) {
    result.left = `calc(50% + ${10 - centerX}px)`
  } else if (centerX + tooltipMaxWidth > window.innerWidth - 10) {
    result.left = `calc(50% - ${centerX + tooltipMaxWidth - (window.innerWidth - 10)}px)`
  }

  return result
}

/** Accent color for pending/editing popup */
function popupAccentColor(isMulti?: boolean): string {
  return isMulti ? 'var(--agentation-color-green)' : 'var(--agentation-color-accent)'
}

/** Bounding box rect style in viewport coords */
function bbViewportStyle(
  bb: { x: number; y: number; width: number; height: number },
  isFixed: boolean,
): CSSProperties {
  return {
    left: `${bb.x}px`,
    top: `${isFixed ? bb.y : bb.y - props.scrollY}px`,
    width: `${bb.width}px`,
    height: `${bb.height}px`,
  }
}

/** Multi-select element boxes are stored in document coordinates in React. */
function multiBbViewportStyle(
  bb: { x: number; y: number; width: number; height: number },
): CSSProperties {
  return {
    left: `${bb.x}px`,
    top: `${bb.y - props.scrollY}px`,
    width: `${bb.width}px`,
    height: `${bb.height}px`,
  }
}

/** Returns true when the element is still mounted in the document */
function isInDocument(el: HTMLElement | null | undefined): el is HTMLElement {
  return !!el && document.contains(el)
}

/** Live bounding rect from an element (if still in DOM), null otherwise */
function liveRect(el: HTMLElement | null | undefined): DOMRect | null {
  return isInDocument(el) ? el.getBoundingClientRect() : null
}

/** CSS position style for an element's current bounding rect */
function elementRectStyle(el: HTMLElement): CSSProperties {
  const r = el.getBoundingClientRect()
  return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
}

/**
 * Style for a cmd+shift+click accumulation outline.
 * Uses accent color for single-element preview, green outline for multi.
 */
function multiSelectItemStyle(el: HTMLElement, totalCount: number): CSSProperties {
  const r = el.getBoundingClientRect()
  const base: CSSProperties = { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
  if (totalCount <= 1) {
    return {
      ...base,
      borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)',
      backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)',
    }
  }
  return base
}

function dragHighlightStyle(rect: { x: number; y: number; width: number; height: number }): CSSProperties {
  return {
    transform: `translate(${rect.x}px, ${rect.y}px)`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  }
}

function singleOutlineAccentStyle(): CSSProperties {
  return {
    borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)',
  }
}

const hoveredAnnotation = computed(() =>
  props.hoveredMarkerId
    ? props.annotations.find((annotation) => annotation.id === props.hoveredMarkerId) ?? null
    : null,
)

// Drag rect CSS (via direct ref manipulation for 60fps, but also expose for initial render)
const dragRectCssStyle = computed((): CSSProperties => {
  const r = dragRectStyle()
  return { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` }
})

// =============================================================================
// Overlay pointer-events
// =============================================================================

const overlayStyle = computed((): CSSProperties => {
  // When a popup is open, raise z-index so popup sits above everything
  const zIndex = props.pendingAnnotation || props.editingAnnotation ? 99999 : undefined
  // blockInteractions: switch overlay from pointer-events:none to auto so clicks don't pass through
  const pointerEvents = props.blockInteractions ? 'auto' : undefined
  return { ...(zIndex ? { zIndex } : {}), ...(pointerEvents ? { pointerEvents } : {}) }
})
</script>

<template>
  <!-- Render when active (markers and popups should show in design mode too) -->
  <div
    v-if="isActive"
    :class="styles.overlay"
    :style="overlayStyle"
    data-feedback-toolbar
    @mousemove="handleMouseMove"
    @mousedown="handleMouseDown"
  >
    <!-- ── Hover highlight rect ─────────────────────────────────────────── -->
    <div
      v-if="showHoverHighlight"
      :class="[styles.hoverHighlight, styles.enter]"
      :style="hoverHighlightStyle"
    />

    <!-- ── Hover tooltip (element name near cursor) ──────────────────────── -->
    <div
      v-if="hoverInfo && !pendingAnnotation && !isScrolling && !isDragging"
      :class="[styles.hoverTooltip, styles.enter]"
      :style="hoverTooltipStyle"
    >
      <div v-if="hoverInfo.vueComponents" :class="styles.hoverReactPath">
        {{ hoverInfo.vueComponents }}
      </div>
      <div :class="styles.hoverElementName">{{ hoverInfo.elementName }}</div>
    </div>

    <!-- ── Cmd+shift+click accumulation outlines ─────────────────────────── -->
    <template v-for="(item, idx) in pendingMultiSelectElements" :key="`ms-${idx}`">
      <div
        v-if="isInDocument(item.element)"
        :class="[
          pendingMultiSelectElements.length > 1 ? styles.multiSelectOutline : styles.singleSelectOutline,
          styles.enter,
        ]"
        :style="multiSelectItemStyle(item.element, pendingMultiSelectElements.length)"
      />
    </template>

    <!-- ── Hovered marker outline ──────────────────────────────────────────── -->
    <template v-if="hoveredAnnotation && !pendingAnnotation">
      <template v-if="hoveredAnnotation.elementBoundingBoxes?.length">
        <template v-if="hoveredTargetElements.length > 0">
          <div
            v-for="(el, idx) in hoveredTargetElements.filter(isInDocument)"
            :key="`hover-live-${idx}`"
            :class="[styles.multiSelectOutline, styles.enter]"
            :style="elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in hoveredAnnotation.elementBoundingBoxes"
            :key="`hover-stored-${idx}`"
            :class="[styles.multiSelectOutline, styles.enter]"
            :style="multiBbViewportStyle(bb)"
          />
        </template>
      </template>

      <template v-else-if="hoveredAnnotation.boundingBox">
        <div
          :class="[
            hoveredAnnotation.isMultiSelect ? styles.multiSelectOutline : styles.singleSelectOutline,
            styles.enter,
          ]"
          :style="{
            ...(liveRect(hoveredTargetElement)
              ? elementRectStyle(hoveredTargetElement!)
              : bbViewportStyle(hoveredAnnotation.boundingBox, !!hoveredAnnotation.isFixed)),
            ...(hoveredAnnotation.isMultiSelect ? {} : singleOutlineAccentStyle()),
          }"
        />
      </template>
    </template>

    <!-- ── Pending annotation ─────────────────────────────────────────────── -->
    <template v-if="pendingAnnotation">
      <!-- Outline: multi-select elements (live rects) -->
      <template v-if="pendingAnnotation.multiSelectElements?.length">
        <div
          v-for="(el, idx) in pendingAnnotation.multiSelectElements.filter(isInDocument)"
          :key="`pending-multi-${idx}`"
          :class="[styles.multiSelectOutline, pendingExiting ? styles.exit : styles.enter]"
          :style="elementRectStyle(el)"
        />
      </template>

      <!-- Outline: single element — live rect when element still in DOM -->
      <template v-else-if="liveRect(pendingAnnotation.targetElement)">
        <div
          :class="[styles.singleSelectOutline, pendingExiting ? styles.exit : styles.enter]"
          :style="{
            ...elementRectStyle(pendingAnnotation.targetElement!),
            ...singleOutlineAccentStyle(),
          }"
        />
      </template>

      <!-- Outline: drag-select fallback (stored bounding box) -->
      <template v-else-if="pendingAnnotation.boundingBox">
        <div
          :class="[
            pendingAnnotation.isMultiSelect ? styles.multiSelectOutline : styles.singleSelectOutline,
            pendingExiting ? styles.exit : styles.enter,
          ]"
          :style="{
            ...bbViewportStyle(pendingAnnotation.boundingBox, !!pendingAnnotation.isFixed),
            ...(pendingAnnotation.isMultiSelect ? {} : singleOutlineAccentStyle()),
          }"
        />
      </template>

      <!-- Pending marker pin -->
      <AnnotationMarker
        variant="pending"
        :pending-x="pendingAnnotation.x"
        :pending-y="pendingAnnotation.isFixed
          ? pendingAnnotation.y
          : pendingAnnotation.y - scrollY"
        :is-multi="pendingAnnotation.isMultiSelect"
        :is-exiting="pendingExiting"
      />

      <!-- Pending popup -->
      <AnnotationPopup
        :element="pendingAnnotation.element"
        :selected-text="pendingAnnotation.selectedText"
        :computed-styles="pendingAnnotation.computedStylesObj"
        :placeholder="
          pendingAnnotation.element === 'Area selection'
            ? 'What should change in this area?'
            : pendingAnnotation.isMultiSelect
              ? 'Feedback for this group of elements...'
              : 'What should change?'
        "
        :is-exiting="pendingExiting"
        :light-mode="!isDarkMode"
        :accent-color="popupAccentColor(pendingAnnotation.isMultiSelect)"
        :style="popupStyle(pendingAnnotation.x, pendingAnnotation.y, !!pendingAnnotation.isFixed)"
        @submit="(text) => emit('submit-annotation', text)"
        @cancel="emit('cancel-annotation')"
      />
    </template>

    <!-- ── Editing annotation ─────────────────────────────────────────────── -->
    <template v-if="editingAnnotation">
      <!-- Outline: multi-select (live rects) -->
      <template v-if="editingAnnotation.elementBoundingBoxes?.length">
        <template v-if="editingTargetElements.length > 0">
          <div
            v-for="(el, idx) in editingTargetElements.filter(isInDocument)"
            :key="`edit-live-${idx}`"
            :class="[styles.multiSelectOutline, styles.enter]"
            :style="elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in editingAnnotation.elementBoundingBoxes"
            :key="`edit-multi-${idx}`"
            :class="[styles.multiSelectOutline, styles.enter]"
            :style="multiBbViewportStyle(bb)"
          />
        </template>
      </template>

      <!-- Outline: single element -->
      <template v-else-if="editingAnnotation.boundingBox">
        <div
          :class="[
            editingAnnotation.isMultiSelect ? styles.multiSelectOutline : styles.singleSelectOutline,
            styles.enter,
          ]"
          :style="{
            ...(liveRect(editingTargetElement)
              ? elementRectStyle(editingTargetElement!)
              : bbViewportStyle(editingAnnotation.boundingBox, !!editingAnnotation.isFixed)),
            ...(editingAnnotation.isMultiSelect ? {} : singleOutlineAccentStyle()),
          }"
        />
      </template>

      <!-- Edit popup -->
      <AnnotationPopup
        :element="editingAnnotation.element"
        :selected-text="editingAnnotation.selectedText"
        :computed-styles="parseComputedStylesString(editingAnnotation.computedStyles)"
        :initial-value="editingAnnotation.comment"
        submit-label="Save"
        placeholder="Edit your feedback..."
        :is-exiting="editExiting"
        :light-mode="!isDarkMode"
        :accent-color="popupAccentColor(editingAnnotation.isMultiSelect)"
        :style="popupStyle(editingAnnotation.x, editingAnnotation.y, !!editingAnnotation.isFixed)"
        @submit="(text) => emit('edit-annotation', text)"
        @cancel="emit('cancel-annotation')"
        @delete="emit('delete-annotation')"
      />
    </template>

    <!-- ── Drag selection box ─────────────────────────────────────────────── -->
    <div
      v-if="isDragging"
      ref="dragRectRef"
      :class="styles.dragSelection"
      :style="dragRectCssStyle"
    />
    <div v-if="isDragging" :class="styles.highlightsContainer">
      <div
        v-for="(rect, idx) in dragHighlightRects"
        :key="`drag-highlight-${idx}`"
        :class="styles.selectedElementHighlight"
        :style="dragHighlightStyle(rect)"
      />
    </div>

    <!-- ── Annotation markers (scrolling) ────────────────────────────────── -->
    <div :class="styles.markersLayer" data-feedback-toolbar>
      <template v-if="markersVisible && showMarkers">
        <AnnotationMarker
          v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => !a.isFixed)"
          :key="annotation.id"
          variant="marker"
          :annotation="annotation"
          :global-index="visibleAnnotations.findIndex(a => a.id === annotation.id)"
          :layer-index="layerIdx"
          :layer-size="visibleAnnotations.filter(a => !a.isFixed).length"
          :is-exiting="markersExiting"
          :is-clearing="isClearing"
          :is-animated="animatedMarkers.has(annotation.id)"
          :is-hovered="!markersExiting && hoveredMarkerId === annotation.id"
          :is-deleting="deletingMarkerId === annotation.id"
          :is-editing-any="isEditingAny"
          :renumber-from="renumberFrom"
          :marker-click-behavior="settings.markerClickBehavior"
          :tooltip-style="markerTooltipStyle(annotation)"
          @hover-enter="(a) => emit('marker-hover', a)"
          @hover-leave="emit('marker-hover', null)"
          @marker-click="(a) => emit('marker-click', a)"
        />
        <!-- Exiting (delete animation) markers -->
        <AnnotationMarker
          v-for="annotation in exitingAnnotations.filter(a => !a.isFixed)"
          :key="`exit-${annotation.id}`"
          variant="exiting"
          :annotation="annotation"
          :is-multi="annotation.isMultiSelect"
        />
      </template>
    </div>

    <!-- ── Annotation markers (fixed/sticky) ─────────────────────────────── -->
    <div :class="styles.fixedMarkersLayer" data-feedback-toolbar>
      <template v-if="markersVisible && showMarkers">
        <AnnotationMarker
          v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => a.isFixed)"
          :key="annotation.id"
          variant="marker"
          :annotation="annotation"
          :global-index="visibleAnnotations.findIndex(a => a.id === annotation.id)"
          :layer-index="layerIdx"
          :layer-size="visibleAnnotations.filter(a => a.isFixed).length"
          :is-exiting="markersExiting"
          :is-clearing="isClearing"
          :is-animated="animatedMarkers.has(annotation.id)"
          :is-hovered="!markersExiting && hoveredMarkerId === annotation.id"
          :is-deleting="deletingMarkerId === annotation.id"
          :is-editing-any="isEditingAny"
          :renumber-from="renumberFrom"
          :marker-click-behavior="settings.markerClickBehavior"
          :tooltip-style="markerTooltipStyle(annotation)"
          @hover-enter="(a) => emit('marker-hover', a)"
          @hover-leave="emit('marker-hover', null)"
          @marker-click="(a) => emit('marker-click', a)"
        />
        <AnnotationMarker
          v-for="annotation in exitingAnnotations.filter(a => a.isFixed)"
          :key="`exit-fixed-${annotation.id}`"
          variant="exiting"
          :annotation="annotation"
          :fixed="true"
          :is-multi="annotation.isMultiSelect"
        />
      </template>
    </div>
  </div>
</template>
