<script setup lang="ts">
// =============================================================================
// HandoffOverlay — renders the live handoff layer:
//   - HandoffMarker per note (numbered, tinted by dominant section type)
//   - HandoffConnector per note (dashed line + element-edge dot)
//   - Target outline on marker hover / composer active (matches annotation
//     marker UX — outline only appears while the user is interacting)
//   - HandoffComposerPopup (reused) anchored next to the selected element
//
// Mode wiring (entering/exiting handoff mode) is owned by Agentation.vue.
// =============================================================================

import { computed, ref, onUnmounted } from 'vue'
import type { CSSProperties } from 'vue'
import type { HandoffNote } from '../../handoff/types'
import { dominantSectionTone } from '../../handoff/section-tone'
import type { UseHandoffModeReturn } from '../../composables/use-handoff-mode'
import type { UseHandoffElementTrackingReturn } from '../../composables/use-handoff-element-tracking'
import { register } from '../../measurement/composables/use-live-element-tracking'
import type { Rect } from '../../measurement/types'

import HandoffMarker from './HandoffMarker.vue'
import HandoffConnector, { type ConnectorPoint } from './HandoffConnector.vue'
import HandoffComposerPopup from './HandoffComposerPopup.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  handoff: UseHandoffModeReturn
  tracking: UseHandoffElementTrackingReturn
}>()

// ---------------------------------------------------------------------------
// Marker geometry — sits to the right of the element's top-right corner.
// Flips to the left when the right side would overflow the viewport.
// ---------------------------------------------------------------------------

const MARKER_SIZE = 22
const MARKER_GAP = 10

type MarkerPlacement = {
  /** Marker center x in viewport coords. */
  cx: number
  /** Marker center y in viewport coords. */
  cy: number
  /** Side of the element the marker sits on. */
  side: 'right' | 'left'
}

function placementFor(noteId: string): MarkerPlacement | null {
  const r = props.tracking.rects.get(noteId)
  if (!r) return null
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024

  // Prefer right side; flip to left when the marker would overflow.
  let cx = r.left + r.width + MARKER_GAP + MARKER_SIZE / 2
  let side: 'right' | 'left' = 'right'
  if (cx + MARKER_SIZE / 2 > vw - 4) {
    cx = r.left - MARKER_GAP - MARKER_SIZE / 2
    side = 'left'
  }
  // Vertically align with the element's top, offset down half marker size so
  // it sits on the top corner rather than above it.
  const cy = r.top + MARKER_SIZE / 2
  return { cx, cy, side }
}

/**
 * Connector endpoints: a point on the element edge (gets the anchor dot) and
 * a point on the marker side (where the dashed line terminates).
 */
function connectorPointsFor(
  noteId: string,
): { from: ConnectorPoint; to: ConnectorPoint } | null {
  const r = props.tracking.rects.get(noteId)
  const p = placementFor(noteId)
  if (!r || !p) return null
  const elementEdgeX = p.side === 'right' ? r.left + r.width : r.left
  const markerEdgeX = p.side === 'right' ? p.cx - MARKER_SIZE / 2 : p.cx + MARKER_SIZE / 2
  return {
    from: { x: elementEdgeX, y: p.cy },
    to: { x: markerEdgeX, y: p.cy },
  }
}

function highlightStyleFor(noteId: string): CSSProperties | null {
  const r = props.tracking.rects.get(noteId)
  if (!r) return null
  return {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  }
}

// ---------------------------------------------------------------------------
// Composer anchor — popup placed next to the selected element's right edge.
// ---------------------------------------------------------------------------

const POPUP_WIDTH = 360
const POPUP_OFFSET = 12
const VIEWPORT_PADDING = 8

const composerAnchorRect = ref<Rect | null>(null)
const COMPOSER_ANCHOR_ID = 'handoff-composer-anchor'

const unregisterComposerAnchor = register(
  COMPOSER_ANCHOR_ID,
  () => (props.handoff.composerOpen.value ? props.handoff.selectedElement.value : null),
  (r) => { composerAnchorRect.value = r },
)

onUnmounted(() => {
  unregisterComposerAnchor?.()
})

const composerStyle = computed<CSSProperties>(() => {
  const el = props.handoff.selectedElement.value
  if (!el) return { display: 'none' }
  const r: Rect = composerAnchorRect.value ?? (() => {
    const d = el.getBoundingClientRect()
    return { left: d.left, top: d.top, width: d.width, height: d.height }
  })()
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768

  // PopupShell hardcodes `transform: translateX(-50%)` so its `left` style
  // refers to the popup's HORIZONTAL CENTER, not the left edge. We compute the
  // intended left edge, then offset by +width/2 to compensate.
  let leftEdge = r.left + r.width + POPUP_OFFSET
  if (leftEdge + POPUP_WIDTH > vw - VIEWPORT_PADDING) {
    leftEdge = r.left - POPUP_WIDTH - POPUP_OFFSET
  }
  leftEdge = Math.max(VIEWPORT_PADDING, leftEdge)
  const centerX = leftEdge + POPUP_WIDTH / 2

  const top = Math.max(VIEWPORT_PADDING, Math.min(r.top, vh - 120))
  const maxHeight = vh - top - VIEWPORT_PADDING

  return {
    position: 'fixed',
    left: `${centerX}px`,
    top: `${top}px`,
    width: `${POPUP_WIDTH}px`,
    maxHeight: `${maxHeight}px`,
    zIndex: '100002',
  }
})

// ---------------------------------------------------------------------------
// Hover + active tracking — matches annotation marker UX. Outline appears only
// while a marker is hovered or while its composer is open.
// ---------------------------------------------------------------------------

const hoveredNoteId = ref<string | null>(null)

const editingNoteId = computed(() => props.handoff.editingNoteId.value)
const composerOpen = computed(() => props.handoff.composerOpen.value)

function isComposerForNote(note: HandoffNote): boolean {
  return composerOpen.value && editingNoteId.value === note.id
}

/** Notes whose target should currently show an outline. */
const highlightedNotes = computed<HandoffNote[]>(() => {
  const ids = new Set<string>()
  if (hoveredNoteId.value) ids.add(hoveredNoteId.value)
  if (composerOpen.value && editingNoteId.value) ids.add(editingNoteId.value)
  if (ids.size === 0) return []
  return props.handoff.notes.value.filter((n) => ids.has(n.id))
})

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function onMarkerClick(note: HandoffNote): void {
  const el = document.querySelector(note.element.cssSelector) as HTMLElement | null
  if (!el) return
  props.handoff.openComposer(el, note.id)
}

function onMarkerHoverStart(note: HandoffNote): void {
  hoveredNoteId.value = note.id
}

function onMarkerHoverEnd(): void {
  hoveredNoteId.value = null
}

function onSave(note: HandoffNote): void {
  props.handoff.saveNote(note.sections)
}

function onCancel(): void {
  props.handoff.closeComposer()
}

function onDelete(): void {
  const id = editingNoteId.value
  if (!id) return
  props.handoff.deleteNote(id)
}
</script>

<template>
  <Teleport to="body">
    <div class="handoff-overlay" data-handoff-overlay data-agentation-root>
      <!-- Target outline — only while marker is hovered or composer is open
           for that note. Mirrors AnnotationOverlay's single-select-outline UX. -->
      <template v-for="note in highlightedNotes" :key="`hl-${note.id}`">
        <div
          v-if="highlightStyleFor(note.id)"
          class="handoff-target-outline"
          :class="{ active: isComposerForNote(note) }"
          :style="{
            ...highlightStyleFor(note.id),
            '--handoff-tone': dominantSectionTone(note),
          } as CSSProperties"
        />
      </template>

      <!-- Connectors — dashed leader line from element edge to marker -->
      <template v-for="note in handoff.notes.value" :key="`conn-${note.id}`">
        <HandoffConnector
          v-if="connectorPointsFor(note.id)"
          :from="connectorPointsFor(note.id)!.from"
          :to="connectorPointsFor(note.id)!.to"
          :tone="dominantSectionTone(note)"
          :dashed="!isComposerForNote(note)"
        />
      </template>

      <!-- Markers — hidden when target element is detached from the DOM. -->
      <template v-for="(note, i) in handoff.notes.value" :key="`mk-${note.id}`">
        <HandoffMarker
          v-if="placementFor(note.id)"
          :note="note"
          :index="i"
          :x="placementFor(note.id)!.cx"
          :y="placementFor(note.id)!.cy"
          :active="isComposerForNote(note)"
          @marker-click="onMarkerClick"
          @hover-start="onMarkerHoverStart"
          @hover-end="onMarkerHoverEnd"
        />
      </template>

      <!-- Composer popup -->
      <HandoffComposerPopup
        v-if="handoff.composerOpen.value && handoff.elementContext.value"
        :show="handoff.composerOpen.value"
        :context="handoff.elementContext.value"
        :initial="handoff.editingNote.value ?? undefined"
        :preferences="handoff.preferences"
        :style="composerStyle"
        @save="onSave"
        @cancel="onCancel"
        @delete="onDelete"
      />
    </div>
  </Teleport>
</template>

<style scoped>
.handoff-target-outline {
  position: fixed;
  pointer-events: none;
  border-radius: 4px;
  z-index: 99999;
  border: 1.5px solid color-mix(in srgb, var(--handoff-tone, var(--agentation-color-accent)) 60%, transparent);
  background: color-mix(in srgb, var(--handoff-tone, var(--agentation-color-accent)) 6%, transparent);
  transition:
    border-color var(--ag-duration-fast, 150ms) ease,
    background-color var(--ag-duration-fast, 150ms) ease;
  animation: handoff-outline-in 0.12s ease-out;
}

.handoff-target-outline.active {
  border-width: 2px;
  border-color: color-mix(in srgb, var(--handoff-tone, var(--agentation-color-accent)) 85%, transparent);
  background: color-mix(in srgb, var(--handoff-tone, var(--agentation-color-accent)) 10%, transparent);
}

@keyframes handoff-outline-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
</style>
