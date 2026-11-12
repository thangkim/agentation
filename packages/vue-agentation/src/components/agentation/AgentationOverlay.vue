<script setup lang="ts">
/**
 * Interaction overlay — hover tooltip, multi-select outlines, pending/editing
 * popups, and drag-selection rect. Extracted from Agentation.vue. Behavior
 * preserved: same DOM structure, same z-index, same animation classes.
 *
 * The drag rect ref is owned by `useOverlayInteraction` (parent). We forward
 * the ref via callback-ref so the composable can read it.
 *
 * The pending/editing popup refs are owned here and surfaced via defineExpose
 * so the parent's `onShakePopup` callback can trigger their shake animation.
 */
import { ref, type CSSProperties } from 'vue'
import type { Annotation } from '../../types'
import type { PendingAnnotation } from '../../composables/use-annotations'
import type { HoverInfo } from '../../composables/use-overlay-interaction'
import type { useOverlayStyles } from '../../composables/agentation/use-overlay-styles'
import { parseComputedStylesString } from '../../utils/element-identification'
import AnnotationMarker from '../AnnotationMarker.vue'
import AnnotationPopup from '../AnnotationPopup.vue'

type StylesAPI = ReturnType<typeof useOverlayStyles>

interface PendingMultiSelectItem {
  element: HTMLElement
}

interface Props {
  isActive: boolean
  isScrolling: boolean
  isDarkMode: boolean
  overlayStyle: CSSProperties

  // hover state
  showHoverHighlight: boolean
  hoverInfo: HoverInfo | null
  hoverHighlightStyle: CSSProperties
  hoverTooltipStyle: CSSProperties

  // pending multi-select preview (during drag-select)
  pendingMultiSelectElements: PendingMultiSelectItem[]

  // hovered annotation outline
  hoveredAnnotation: Annotation | null
  hoveredTargetElement: HTMLElement | null
  hoveredTargetElements: HTMLElement[]

  // pending annotation popup
  pendingAnnotation: PendingAnnotation | null
  pendingExiting: boolean
  cssChanges?: Array<{ property: string; value: string }>

  // editing annotation popup
  editingAnnotation: Annotation | null
  editingTargetElement: HTMLElement | null
  editingTargetElements: HTMLElement[]
  editExiting: boolean
  editingCssChanges?: Array<{ property: string; value: string }>
  /** Unsaved text to reopen the editing popup with, instead of the saved comment. */
  editingDraft?: string | null

  // overlay drag state
  overlayDragging: boolean
  /** Callback ref forwarder — parent owns the ref via useOverlayInteraction */
  setDragRect: (el: HTMLDivElement | null) => void
  dragRectStyle: CSSProperties
  dragHighlightRects: Array<{ x: number; y: number; width: number; height: number }>

  // shared styles helpers (same instance as parent — preserves origin animation watcher)
  styles: StylesAPI

  // scroll
  scrollY: number

  /** Edit (CSS) panel is open — popups skip autofocus so shortcuts stay live */
  editModeOpen?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'pending-submit': [comment: string, cssChanges?: Array<{ property: string; value: string }>]
  'pending-cancel': []
  'pending-retarget': [ancestor: { el: HTMLElement; name: string }]
  'edit-submit': [comment: string, cssChanges?: Array<{ property: string; value: string }>]
  'edit-cancel': []
  'edit-delete': []
}>()

const pendingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)
const editingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)

function shake() {
  pendingPopupRef.value?.shake?.()
  editingPopupRef.value?.shake?.()
}

/** What is typed in the open popups right now, unsaved. */
function drafts(): { pending: string | null; editing: string | null } {
  return {
    pending: pendingPopupRef.value?.getText?.() ?? null,
    editing: editingPopupRef.value?.getText?.() ?? null,
  }
}

defineExpose({ shake, drafts })

function onDragRectMounted(el: unknown) {
  props.setDragRect((el as HTMLDivElement | null) ?? null)
}
</script>

<template>
  <div
    v-if="isActive"
    class="overlay"
    :style="overlayStyle"
    data-feedback-toolbar
  >
    <!-- Hover highlight -->
    <div
      v-if="showHoverHighlight"
      :class="['hover-highlight', 'enter']"
      :style="hoverHighlightStyle"
    />

    <!-- Hover tooltip -->
    <div
      v-if="hoverInfo && !pendingAnnotation && !isScrolling && !overlayDragging"
      :class="['hover-tooltip', 'enter']"
      :style="hoverTooltipStyle"
    >
      <div v-if="hoverInfo.vueComponents" class="hover-react-path">{{ hoverInfo.vueComponents }}</div>
      <div class="hover-element-name">{{ hoverInfo.elementName }}</div>
    </div>

    <!-- Pending multi-select outlines (during drag-select) -->
    <template v-for="(item, idx) in pendingMultiSelectElements" :key="`ms-${idx}`">
      <div
        v-if="styles.isInDocument(item.element)"
        :class="[
          pendingMultiSelectElements.length > 1 ? 'multi-select-outline' : 'single-select-outline',
          'enter',
        ]"
        :style="styles.multiSelectItemStyle(item.element, pendingMultiSelectElements.length)"
      />
    </template>

    <!-- Hovered-annotation outlines -->
    <template v-if="hoveredAnnotation && !pendingAnnotation">
      <template v-if="hoveredAnnotation.elementBoundingBoxes?.length">
        <template v-if="hoveredTargetElements.length > 0">
          <div
            v-for="(el, idx) in hoveredTargetElements.filter(styles.isInDocument)"
            :key="`hover-live-${idx}`"
            :class="['multi-select-outline', 'enter']"
            :style="styles.elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in hoveredAnnotation.elementBoundingBoxes"
            :key="`hover-stored-${idx}`"
            :class="['multi-select-outline', 'enter']"
            :style="styles.multiBbViewportStyle(bb)"
          />
        </template>
      </template>
      <template v-else-if="hoveredAnnotation.boundingBox">
        <div
          :class="[
            hoveredAnnotation.isMultiSelect ? 'multi-select-outline' : 'single-select-outline',
            'enter',
          ]"
          :style="{
            ...(styles.liveRect(hoveredTargetElement)
              ? styles.elementRectStyle(hoveredTargetElement!)
              : styles.bbViewportStyle(hoveredAnnotation.boundingBox, !!hoveredAnnotation.isFixed)),
            ...(hoveredAnnotation.isMultiSelect ? {} : styles.singleOutlineAccentStyle()),
          }"
        />
      </template>
    </template>

    <!-- Pending annotation popup -->
    <template v-if="pendingAnnotation">
      <template v-if="pendingAnnotation.multiSelectElements?.length">
        <div
          v-for="(el, idx) in pendingAnnotation.multiSelectElements.filter(styles.isInDocument)"
          :key="`pending-multi-${idx}`"
          :class="['multi-select-outline', pendingExiting ? 'exit' : 'enter']"
          :style="styles.pendingMultiSelectStyle(el)"
        />
      </template>
      <template v-else-if="styles.liveRect(pendingAnnotation.targetElement)">
        <div
          :class="['single-select-outline', pendingExiting ? 'exit' : 'enter']"
          :style="{
            ...styles.elementRectStyle(pendingAnnotation.targetElement!),
            ...styles.singleOutlineAccentStyle(),
          }"
        />
      </template>
      <template v-else-if="pendingAnnotation.boundingBox">
        <div
          :class="[
            pendingAnnotation.isMultiSelect ? 'multi-select-outline' : 'single-select-outline',
            pendingExiting ? 'exit' : 'enter',
          ]"
          :style="{
            ...styles.bbViewportStyle(pendingAnnotation.boundingBox, !!pendingAnnotation.isFixed),
            ...(pendingAnnotation.isMultiSelect ? {} : styles.singleOutlineAccentStyle()),
          }"
        />
      </template>

      <AnnotationMarker
        variant="pending"
        :pending-x="pendingAnnotation.x"
        :pending-y="pendingAnnotation.isFixed ? pendingAnnotation.y : pendingAnnotation.y - scrollY"
        :is-multi="pendingAnnotation.isMultiSelect"
        :is-exiting="pendingExiting"
      />

      <AnnotationPopup
        ref="pendingPopupRef"
        :element="pendingAnnotation.element"
        :selected-text="pendingAnnotation.selectedText"
        :computed-styles="pendingAnnotation.computedStylesObj"
        :css-changes="cssChanges"
        :initial-value="pendingAnnotation.draftComment ?? ''"
        :placeholder="
          pendingAnnotation.element === 'Area selection'
            ? 'What should change in this area?'
            : pendingAnnotation.isMultiSelect
              ? 'Feedback for this group of elements...'
              : 'What should change?'
        "
        :is-exiting="pendingExiting"
        :light-mode="!isDarkMode"
        :accent-color="styles.popupAccentColor(pendingAnnotation.isMultiSelect)"
        :style="styles.popupStyle(pendingAnnotation.x, pendingAnnotation.y, !!pendingAnnotation.isFixed)"
        :target-el="pendingAnnotation.isMultiSelect ? null : (pendingAnnotation.targetElement ?? null)"
        :forced-current-name="pendingAnnotation.forcedComponentName ?? null"
        :autofocus="!editModeOpen"
        @submit="(c: string, css?: Array<{ property: string; value: string }>) => emit('pending-submit', c, css)"
        @cancel="emit('pending-cancel')"
        @re-target="(a) => emit('pending-retarget', a)"
      />
    </template>

    <!-- Editing annotation popup -->
    <template v-if="editingAnnotation">
      <template v-if="editingAnnotation.elementBoundingBoxes?.length">
        <template v-if="editingTargetElements.length > 0">
          <div
            v-for="(el, idx) in editingTargetElements.filter(styles.isInDocument)"
            :key="`edit-live-${idx}`"
            :class="['multi-select-outline', 'enter']"
            :style="styles.elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in editingAnnotation.elementBoundingBoxes"
            :key="`edit-multi-${idx}`"
            :class="['multi-select-outline', 'enter']"
            :style="styles.multiBbViewportStyle(bb)"
          />
        </template>
      </template>
      <template v-else-if="editingAnnotation.boundingBox">
        <div
          :class="[
            editingAnnotation.isMultiSelect ? 'multi-select-outline' : 'single-select-outline',
            'enter',
          ]"
          :style="{
            ...(styles.liveRect(editingTargetElement)
              ? styles.elementRectStyle(editingTargetElement!)
              : styles.bbViewportStyle(editingAnnotation.boundingBox, !!editingAnnotation.isFixed)),
            ...(editingAnnotation.isMultiSelect ? {} : styles.singleOutlineAccentStyle()),
          }"
        />
      </template>

      <AnnotationPopup
        ref="editingPopupRef"
        :element="editingAnnotation.element"
        :selected-text="editingAnnotation.selectedText"
        :computed-styles="parseComputedStylesString(editingAnnotation.computedStyles)"
        :css-changes="editingCssChanges"
        :initial-value="editingDraft ?? editingAnnotation.comment"
        submit-label="Save"
        placeholder="Edit your feedback..."
        :show-delete="true"
        :is-exiting="editExiting"
        :light-mode="!isDarkMode"
        :accent-color="styles.popupAccentColor(editingAnnotation.isMultiSelect)"
        :style="styles.popupStyle(editingAnnotation.x, editingAnnotation.y, !!editingAnnotation.isFixed)"
        :author-name="editingAnnotation.authorName"
        :author-role-label="editingAnnotation.authorRoleLabel"
        :app-context="editingAnnotation.appContext"
        :semantic-context="editingAnnotation.semanticContext"
        :screenshot="editingAnnotation.screenshot"
        :target-el="editingAnnotation.isMultiSelect ? null : (editingTargetElement ?? null)"
        :readonly-breadcrumb="true"
        :autofocus="!editModeOpen"
        @submit="(c: string, css?: Array<{ property: string; value: string }>) => emit('edit-submit', c, css)"
        @cancel="emit('edit-cancel')"
        @delete="emit('edit-delete')"
      />
    </template>

    <!-- Drag selection rect + highlights -->
    <div
      v-if="overlayDragging"
      :ref="onDragRectMounted"
      class="drag-selection"
      :style="dragRectStyle"
    />
    <div v-if="overlayDragging" class="highlights-container">
      <div
        v-for="(rect, idx) in dragHighlightRects"
        :key="`drag-highlight-${idx}`"
        class="selected-element-highlight"
        :style="styles.dragHighlightStyle(rect)"
      />
    </div>
  </div>
</template>

<style scoped>
@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes fadeOut {
  from { opacity: 1; }
  to { opacity: 0; }
}

@keyframes hoverHighlightIn {
  from {
    opacity: 0;
    transform: scale(0.98);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes hoverTooltipIn {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(4px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.overlay {
  position: fixed;
  inset: 0;
  z-index: 99997;
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}

.hover-highlight {
  position: fixed;
  border: 2px solid color-mix(in srgb, var(--agentation-color-accent) 50%, transparent);
  border-radius: 4px;
  background-color: color-mix(in srgb, var(--agentation-color-accent) 4%, transparent);
  pointer-events: none !important;
  box-sizing: border-box;
  will-change: opacity;
  contain: layout style;

  &.enter {
    animation: hoverHighlightIn 0.12s ease-out forwards;
  }
}

.multi-select-outline {
  position: fixed;
  border: 2px dashed color-mix(in srgb, var(--agentation-color-green) 60%, transparent);
  border-radius: 4px;
  pointer-events: none !important;
  background-color: color-mix(in srgb, var(--agentation-color-green) 5%, transparent);
  box-sizing: border-box;
  will-change: opacity;

  &.enter {
    animation: fadeIn 0.15s ease-out forwards;
  }

  &.exit {
    animation: fadeOut 0.15s ease-out forwards;
  }
}

.single-select-outline {
  position: fixed;
  border: 2px solid color-mix(in srgb, var(--agentation-color-blue) 60%, transparent);
  border-radius: 4px;
  pointer-events: none !important;
  background-color: color-mix(in srgb, var(--agentation-color-blue) 5%, transparent);
  box-sizing: border-box;
  will-change: opacity;

  &.enter {
    animation: fadeIn 0.15s ease-out forwards;
  }

  &.exit {
    animation: fadeOut 0.15s ease-out forwards;
  }
}

.hover-tooltip {
  position: fixed;
  font-size: 0.6875rem;
  font-weight: 500;
  color: #fff;
  background: rgba(0, 0, 0, 0.85);
  padding: 0.35rem 0.6rem;
  border-radius: 0.375rem;
  pointer-events: none !important;
  white-space: nowrap;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;

  &.enter {
    animation: hoverTooltipIn 0.1s ease-out forwards;
  }
}

.hover-react-path {
  font-size: 0.625rem;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 0.15rem;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hover-element-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.drag-selection {
  position: fixed;
  top: 0;
  left: 0;
  border: 2px solid color-mix(in srgb, var(--agentation-color-green) 60%, transparent);
  border-radius: 4px;
  background-color: color-mix(in srgb, var(--agentation-color-green) 8%, transparent);
  pointer-events: none;
  z-index: 99997;
  will-change: transform, width, height;
  contain: layout style;
}

.highlights-container {
  position: fixed;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 99996;
}

.selected-element-highlight {
  position: fixed;
  top: 0;
  left: 0;
  border: 2px solid color-mix(in srgb, var(--agentation-color-green) 50%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--agentation-color-green) 6%, transparent);
  pointer-events: none;
  will-change: transform, width, height;
  contain: layout style;
}
</style>
