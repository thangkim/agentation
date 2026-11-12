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

import { computed, ref, onUnmounted, watch } from 'vue'
import type { CSSProperties } from 'vue'
import type { HandoffNote } from '../../handoff/types'
import { dominantSectionTone, SECTION_TONE_COLORS } from '../../handoff/section-tone'
import type { UseHandoffModeReturn } from '../../composables/use-handoff-mode'
import type { UseHandoffElementTrackingReturn } from '../../composables/use-handoff-element-tracking'
import { register } from '../../measurement/composables/use-live-element-tracking'
import type { Rect } from '../../measurement/types'
import { querySelectorDeep } from '../../utils/frame-pierce'

import HandoffMarker from './HandoffMarker.vue'
import HandoffReadCard from './HandoffReadCard.vue'
import HandoffConnector, { type ConnectorPoint } from './HandoffConnector.vue'
import HandoffComposerPopup from './HandoffComposerPopup.vue'
import HandoffBandsOverlay from './HandoffBandsOverlay.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = withDefaults(
  defineProps<{
    handoff: UseHandoffModeReturn
    tracking: UseHandoffElementTrackingReturn
    /**
     * Prod / read-only mount. When true:
     *   - HandoffComposerPopup never renders
     *   - Marker click no longer opens the composer; the hover-driven read
     *     card remains the only surface (no extra wiring needed since the
     *     click target is the same as the hover target).
     *   - Sub-mode is forced to 'read' so the HandoffReadCard appears on hover
     *     for any reviewer.
     * Consumer wiring (app.vue prod path) lands in a later session — phase 9
     * here only ships the toggle so the prod toolbar work can flip it later.
     */
    readOnly?: boolean
    isDarkMode?: boolean
  }>(),
  { readOnly: false, isDarkMode: true },
)

// Sync sub-mode to 'read' whenever readOnly is on. Restoring it on the way
// out is intentional: if the consumer later unmounts and remounts with
// readOnly=false, the designer's compose default is back in effect.
watch(
  () => props.readOnly,
  (isReadOnly) => {
    if (isReadOnly) props.handoff.setHandoffSubMode('read')
  },
  { immediate: true },
)

// ---------------------------------------------------------------------------
// Marker + read-card geometry.
//
// Three coordinated pieces (right side; mirror for left):
//
//                  ┌──────────────┐    ┌──────────────────────────┐
//   element ▶─ ─ ─•│ marker (idx) │    │ read card (on hover)     │
//                  └──────────────┘    │ identity                  │
//                  ↑                   │ sections …                │
//          marker.x = r.right          │                          │
//             + MARKER_GAP             └──────────────────────────┘
//                                       ↑
//                              cardAnchorX = marker.right
//                                            + CARD_GAP
//
// - Connector terminates at marker NEAR edge (short line at marker y).
// - Read card's element-facing edge sits one CARD_GAP past the marker FAR
//   edge. On left-flip, card uses translateX(-100%) so its right edge lands
//   at cardAnchorX — connector-card alignment stays exact regardless of how
//   wide the card actually renders inside its max-width cap.
// ---------------------------------------------------------------------------

const MARKER_SIZE = 22
const MARKER_GAP = 10
const CARD_GAP = 8
/** Card width used for left-side anchoring math. Matches the card's max-width
 *  so the card sits its `CARD_GAP` away from the marker's near edge. */
const CARD_WIDTH_CAP = 320

type Placement = {
  /** Marker center x in viewport coords. */
  cx: number
  /** Marker center y in viewport coords. */
  cy: number
  /**
   * X at which the read card's element-facing edge sits. On `side: 'right'`
   * this is the card's LEFT edge; on `'left'` it's the card's RIGHT edge
   * (the card uses translateX(-100%) to flip).
   */
  cardAnchorX: number
  /** Top y for the card (element top). */
  cardTop: number
  /** Side of the element the marker + card sit on. */
  side: 'right' | 'left'
}

/**
 * Fraction of `a`'s area covered by `b` (0..1). Cheap intersection test.
 * Used to decide when two markers would crowd each other and need offset.
 */
function rectAreaOverlap(a: Rect, b: Rect): number {
  const left = Math.max(a.left, b.left)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const top = Math.max(a.top, b.top)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  if (right <= left || bottom <= top) return 0
  const inter = (right - left) * (bottom - top)
  const aArea = a.width * a.height
  if (aArea <= 0) return 0
  return inter / aArea
}

const OVERLAP_THRESHOLD = 0.5
const CASCADE_STEP = 12
const CASCADE_CAP = 3

/**
 * Cascading offset for a note's marker when its target rect overlaps a prior
 * note's target rect. Walks earlier notes (display order) and counts hits;
 * each hit pushes the marker by (CASCADE_STEP, CASCADE_STEP). Capped at
 * CASCADE_CAP so a tall stack doesn't drift the marker off-screen.
 *
 * Note: "same element" can't happen — useHandoffMode.findNoteForElement
 * already redirects a duplicate-target click to edit the existing note.
 */
function cascadeOffsetFor(noteId: string): { dx: number; dy: number } {
  const notes = props.handoff.notes.value
  const idx = notes.findIndex((n) => n.id === noteId)
  if (idx <= 0) return { dx: 0, dy: 0 }
  const myRect = props.tracking.rects.get(noteId)
  if (!myRect) return { dx: 0, dy: 0 }
  let stacks = 0
  for (let i = 0; i < idx; i++) {
    if (stacks >= CASCADE_CAP) break
    const other = notes[i]
    const otherRect = props.tracking.rects.get(other.id)
    if (!otherRect) continue
    if (rectAreaOverlap(myRect, otherRect) >= OVERLAP_THRESHOLD) stacks++
  }
  return { dx: stacks * CASCADE_STEP, dy: stacks * CASCADE_STEP }
}

function placementFor(noteId: string): Placement | null {
  const r = props.tracking.rects.get(noteId)
  if (!r) return null
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768

  // Off-screen guard — when the element rect is fully outside the viewport
  // we hide the marker/connector entirely. Mirrors feedback-annotation
  // behaviour and avoids the marker hovering against a viewport edge with
  // nothing to anchor to.
  if (r.top + r.height < 0 || r.top > vh) return null
  if (r.left + r.width < 0 || r.left > vw) return null

  // Decide which side first by checking if the right-side marker + card
  // chain would overflow. Worst case extent on the right:
  //   r.right + MARKER_GAP + MARKER_SIZE + CARD_GAP + CARD_WIDTH_CAP
  const rightExtent =
    r.left + r.width + MARKER_GAP + MARKER_SIZE + CARD_GAP + CARD_WIDTH_CAP
  let side: 'right' | 'left' = rightExtent > vw - 8 ? 'left' : 'right'

  let cx: number
  let cardAnchorX: number
  if (side === 'right') {
    // Marker just outside element's right edge.
    cx = r.left + r.width + MARKER_GAP + MARKER_SIZE / 2
    // Card sits past the marker's far edge.
    cardAnchorX = cx + MARKER_SIZE / 2 + CARD_GAP
  } else {
    cx = r.left - MARKER_GAP - MARKER_SIZE / 2
    cardAnchorX = cx - MARKER_SIZE / 2 - CARD_GAP
  }

  const cy = r.top + MARKER_SIZE / 2

  // Apply overlap cascade — pushes the whole marker/card chain diagonally.
  const offset = cascadeOffsetFor(noteId)
  return {
    cx: cx + offset.dx,
    cy: cy + offset.dy,
    cardAnchorX: cardAnchorX + offset.dx,
    cardTop: r.top + offset.dy,
    side,
  }
}

/**
 * Connector endpoints — element edge → marker NEAR edge, both at marker y.
 * Short clean horizontal line that visibly seats the marker on the element.
 */
function connectorPointsFor(
  noteId: string,
): { from: ConnectorPoint; to: ConnectorPoint } | null {
  const r = props.tracking.rects.get(noteId)
  const p = placementFor(noteId)
  if (!r || !p) return null
  const elementEdgeX = p.side === 'right' ? r.left + r.width : r.left
  const markerNearEdgeX = p.side === 'right' ? p.cx - MARKER_SIZE / 2 : p.cx + MARKER_SIZE / 2
  return {
    from: { x: elementEdgeX, y: p.cy },
    to: { x: markerNearEdgeX, y: p.cy },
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

/** Below this much vertical space the "anchor at element top" position runs
 *  out of useful room — flip the popup upward so it extends from element
 *  bottom toward the top of the viewport instead. */
const MIN_USEFUL_POPUP_HEIGHT = 220

const composerStyle = computed<CSSProperties>(() => {
  const el = props.handoff.selectedElement.value
  if (!el) return { display: 'none' }
  const r: Rect = composerAnchorRect.value ?? (() => {
    const d = el.getBoundingClientRect()
    return { left: d.left, top: d.top, width: d.width, height: d.height }
  })()
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768

  // ─ Horizontal: prefer right of element, flip to left on overflow ─────────
  // PopupShell hardcodes `transform: translateX(-50%)` so its `left` style
  // refers to the popup's HORIZONTAL CENTER, not the left edge.
  let leftEdge = r.left + r.width + POPUP_OFFSET
  if (leftEdge + POPUP_WIDTH > vw - VIEWPORT_PADDING) {
    leftEdge = r.left - POPUP_WIDTH - POPUP_OFFSET
  }
  leftEdge = Math.max(VIEWPORT_PADDING, leftEdge)
  const centerX = leftEdge + POPUP_WIDTH / 2

  // ─ Vertical: anchor at element top growing down, OR flip up when there's
  //   more room above the element than below ───────────────────────────────
  const spaceBelow = vh - r.top - VIEWPORT_PADDING
  const spaceAbove = r.top + r.height - VIEWPORT_PADDING

  let top: number
  let maxHeight: number
  if (spaceBelow >= MIN_USEFUL_POPUP_HEIGHT || spaceBelow >= spaceAbove) {
    // Default position — anchor at element top, grow downward.
    top = Math.max(VIEWPORT_PADDING, r.top)
    maxHeight = vh - top - VIEWPORT_PADDING
  } else {
    // Flip up — popup bottom aligns with element bottom, extends toward top.
    // maxHeight = available space above; top set so bottom = r.top + r.height.
    maxHeight = spaceAbove
    top = Math.max(VIEWPORT_PADDING, r.top + r.height - maxHeight)
  }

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

/** Element whose bands should be previewed.
 *
 * Two sources:
 *   1. Marker hover — `hoveredNoteId` is set by mouse enter/leave.
 *   2. Composer open — the marker for the active note is hidden so
 *      hoveredNoteId never fires. Fall back to `selectedElement` so the
 *      designer always sees bands on the element they're composing for.
 */
const bandsHoveredEl = computed<HTMLElement | null>(() => {
  if (composerOpen.value && props.handoff.selectedElement.value) {
    return props.handoff.selectedElement.value
  }
  const id = hoveredNoteId.value
  if (!id) return null
  const note = props.handoff.notes.value.find((n) => n.id === id)
  if (!note) return null
  return querySelectorDeep(note.element.cssSelector)
})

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
  // Pulse channel doubles as the "just located" cue — outline the target so
  // post-scroll the user can spot it without hunting for the marker.
  const pulsing = props.handoff.recentlyRedirectedNoteId.value
  if (pulsing) ids.add(pulsing)
  if (ids.size === 0) return []
  return props.handoff.notes.value.filter((n) => ids.has(n.id))
})

/**
 * Outline shown while creating a NEW note. Reuses the same RAF-tracked rect
 * (`composerAnchorRect`) the popup itself is already positioned by, so the
 * highlight follows scroll/resize identically. Same shape as `highlightStyleFor`
 * — pulls left/top/width/height off a tracked Rect.
 */
const pendingComposeHighlightStyle = computed<CSSProperties | null>(() => {
  if (props.handoff.editingNoteId.value) return null
  const r = composerAnchorRect.value
  if (!r) return null
  // Set --handoff-tone inline so the outline's color-mix resolves to a
  // visible color. The fallback chain in .handoff-target-outline CSS
  // (var(--handoff-tone, var(--agentation-color-accent))) would otherwise
  // resolve to nothing here — this overlay teleports to body, outside the
  // [data-agentation-accent] scope where --agentation-color-accent lives.
  // Use the user's default section type so the pending outline previews
  // the same tone the marker will pick up once the note is saved.
  const tone = SECTION_TONE_COLORS[props.handoff.preferences.defaultSectionType]
  return {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    '--handoff-tone': tone,
  } as CSSProperties
})

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function onMarkerClick(note: HandoffNote): void {
  // In read-only mode the marker is purely a hover affordance — the click
  // does nothing because the read card is already attached to hover.
  if (props.readOnly) return
  const el = querySelectorDeep(note.element.cssSelector)
  if (!el) return
  props.handoff.openComposer(el, note.id)
}

/**
 * Read card visibility — gated on the compose/read sub-mode.
 *   - 'compose' (designer default): the rich card is suppressed so it
 *     doesn't cover nearby elements the designer may want to annotate.
 *   - 'read'    (engineer / prod):  the card appears on hover.
 * `readOnly` forces 'read' via the watch above, so checking subMode alone
 * is enough.
 */
function showReadCardFor(note: HandoffNote): boolean {
  if (props.handoff.handoffSubMode.value !== 'read') return false
  if (hoveredNoteId.value !== note.id) return false
  if (isComposerForNote(note)) return false
  return Boolean(placementFor(note.id))
}

// Hover lifecycle — marker → read card is a two-element hover area separated
// by a small gap. We hold `hoveredNoteId` open through a short close delay
// so cursor travel across the gap (marker → card) doesn't flicker the card
// shut. Either element re-entering clears the pending close.
let leaveTimer: number | null = null

function clearLeaveTimer() {
  if (leaveTimer !== null) {
    window.clearTimeout(leaveTimer)
    leaveTimer = null
  }
}

function onMarkerHoverStart(note: HandoffNote): void {
  clearLeaveTimer()
  hoveredNoteId.value = note.id
}

function onMarkerHoverEnd(): void {
  clearLeaveTimer()
  leaveTimer = window.setTimeout(() => {
    hoveredNoteId.value = null
    leaveTimer = null
  }, 120)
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

// ---------------------------------------------------------------------------
// Imperative shake — used by Agentation.vue to refuse mode switches during
// compose, matching the AnnotationPopup shake UX.
// ---------------------------------------------------------------------------

const composerPopupRef = ref<InstanceType<typeof HandoffComposerPopup> | null>(null)

defineExpose({
  shake: () => composerPopupRef.value?.shake?.(),
})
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

      <!-- Pending compose outline — shown only while creating a NEW note.
           Edit-mode notes are already covered by `highlightedNotes` above. -->
      <div
        v-if="pendingComposeHighlightStyle"
        class="handoff-target-outline active"
        :style="pendingComposeHighlightStyle"
      />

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

      <!-- Markers — always-on numbered badge per note. Hidden when target
           element is detached, or while composing this note (the composer
           popup takes over the visual slot). -->
      <template v-for="(note, i) in handoff.notes.value" :key="`mk-${note.id}`">
        <HandoffMarker
          v-if="placementFor(note.id) && !isComposerForNote(note)"
          :note="note"
          :index="i"
          :x="placementFor(note.id)!.cx"
          :y="placementFor(note.id)!.cy"
          :active="isComposerForNote(note)"
          :pulse="handoff.recentlyRedirectedNoteId.value === note.id"
          suppress-tooltip
          @marker-click="onMarkerClick"
          @hover-start="onMarkerHoverStart"
          @hover-end="onMarkerHoverEnd"
        />
      </template>

      <!-- Read card — appears on marker hover, but only in `read` sub-mode
           (engineer / prod). In `compose` (designer authoring) it stays
           hidden so the marker doesn't cover nearby elements the designer
           may want to annotate next. Sub-mode is forced to `read` when
           the overlay is mounted with `readOnly`. -->
      <template v-for="note in handoff.notes.value" :key="`rc-${note.id}`">
        <HandoffReadCard
          v-if="showReadCardFor(note)"
          :note="note"
          :x="placementFor(note.id)!.cardAnchorX"
          :y="placementFor(note.id)!.cardTop"
          :side="placementFor(note.id)!.side"
          @marker-click="onMarkerClick"
          @hover-start="onMarkerHoverStart"
          @hover-end="onMarkerHoverEnd"
        />
      </template>

      <!-- Bands preview on marker dwell (200ms). Sits between the outline
           and the composer in DOM order so its fixed-positioned layers
           render above the outline but below the composer popup. -->
      <HandoffBandsOverlay
        v-if="bandsHoveredEl"
        :target="bandsHoveredEl"
        mode="hover-preview"
      />

      <!-- Composer popup — never mounts in read-only mode. -->
      <HandoffComposerPopup
        v-if="!readOnly && handoff.composerOpen.value && handoff.elementContext.value"
        ref="composerPopupRef"
        :show="handoff.composerOpen.value"
        :context="handoff.elementContext.value"
        :initial="handoff.editingNote.value ?? undefined"
        :preferences="handoff.preferences"
        :style="composerStyle"
        :target-el="handoff.selectedElement.value"
        :forced-current-name="handoff.composerForcedName.value"
        :light-mode="!isDarkMode"
        @save="onSave"
        @cancel="onCancel"
        @delete="onDelete"
        @re-target="(a) => handoff.retargetComposer(a.el, a.name)"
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

@media (prefers-reduced-motion: reduce) {
  .handoff-target-outline {
    animation: none;
    transition: none;
  }
}
</style>
