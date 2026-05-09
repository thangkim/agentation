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
import toolbarStyles from '../../styles/toolbar.module.scss'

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
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'pending-submit': [comment: string]
  'pending-cancel': []
  'edit-submit': [comment: string]
  'edit-cancel': []
  'edit-delete': []
}>()

const pendingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)
const editingPopupRef = ref<InstanceType<typeof AnnotationPopup> | null>(null)

function shake() {
  pendingPopupRef.value?.shake?.()
  editingPopupRef.value?.shake?.()
}

defineExpose({ shake })

function onDragRectMounted(el: unknown) {
  props.setDragRect((el as HTMLDivElement | null) ?? null)
}
</script>

<template>
  <div
    v-if="isActive"
    :class="toolbarStyles.overlay"
    :style="overlayStyle"
    data-feedback-toolbar
  >
    <!-- Hover highlight -->
    <div
      v-if="showHoverHighlight"
      :class="[toolbarStyles.hoverHighlight, toolbarStyles.enter]"
      :style="hoverHighlightStyle"
    />

    <!-- Hover tooltip -->
    <div
      v-if="hoverInfo && !pendingAnnotation && !isScrolling && !overlayDragging"
      :class="[toolbarStyles.hoverTooltip, toolbarStyles.enter]"
      :style="hoverTooltipStyle"
    >
      <div v-if="hoverInfo.vueComponents" :class="toolbarStyles.hoverReactPath">{{ hoverInfo.vueComponents }}</div>
      <div :class="toolbarStyles.hoverElementName">{{ hoverInfo.elementName }}</div>
    </div>

    <!-- Pending multi-select outlines (during drag-select) -->
    <template v-for="(item, idx) in pendingMultiSelectElements" :key="`ms-${idx}`">
      <div
        v-if="styles.isInDocument(item.element)"
        :class="[
          pendingMultiSelectElements.length > 1 ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline,
          toolbarStyles.enter,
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
            :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]"
            :style="styles.elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in hoveredAnnotation.elementBoundingBoxes"
            :key="`hover-stored-${idx}`"
            :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]"
            :style="styles.multiBbViewportStyle(bb)"
          />
        </template>
      </template>
      <template v-else-if="hoveredAnnotation.boundingBox">
        <div
          :class="[
            hoveredAnnotation.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline,
            toolbarStyles.enter,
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
          :class="[toolbarStyles.multiSelectOutline, pendingExiting ? toolbarStyles.exit : toolbarStyles.enter]"
          :style="styles.pendingMultiSelectStyle(el)"
        />
      </template>
      <template v-else-if="styles.liveRect(pendingAnnotation.targetElement)">
        <div
          :class="[toolbarStyles.singleSelectOutline, pendingExiting ? toolbarStyles.exit : toolbarStyles.enter]"
          :style="{
            ...styles.elementRectStyle(pendingAnnotation.targetElement!),
            ...styles.singleOutlineAccentStyle(),
          }"
        />
      </template>
      <template v-else-if="pendingAnnotation.boundingBox">
        <div
          :class="[
            pendingAnnotation.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline,
            pendingExiting ? toolbarStyles.exit : toolbarStyles.enter,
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
        @submit="(c: string) => emit('pending-submit', c)"
        @cancel="emit('pending-cancel')"
      />
    </template>

    <!-- Editing annotation popup -->
    <template v-if="editingAnnotation">
      <template v-if="editingAnnotation.elementBoundingBoxes?.length">
        <template v-if="editingTargetElements.length > 0">
          <div
            v-for="(el, idx) in editingTargetElements.filter(styles.isInDocument)"
            :key="`edit-live-${idx}`"
            :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]"
            :style="styles.elementRectStyle(el)"
          />
        </template>
        <template v-else>
          <div
            v-for="(bb, idx) in editingAnnotation.elementBoundingBoxes"
            :key="`edit-multi-${idx}`"
            :class="[toolbarStyles.multiSelectOutline, toolbarStyles.enter]"
            :style="styles.multiBbViewportStyle(bb)"
          />
        </template>
      </template>
      <template v-else-if="editingAnnotation.boundingBox">
        <div
          :class="[
            editingAnnotation.isMultiSelect ? toolbarStyles.multiSelectOutline : toolbarStyles.singleSelectOutline,
            toolbarStyles.enter,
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
        :initial-value="editingAnnotation.comment"
        submit-label="Save"
        placeholder="Edit your feedback..."
        :show-delete="true"
        :is-exiting="editExiting"
        :light-mode="!isDarkMode"
        :accent-color="styles.popupAccentColor(editingAnnotation.isMultiSelect)"
        :style="styles.popupStyle(editingAnnotation.x, editingAnnotation.y, !!editingAnnotation.isFixed)"
        @submit="(c: string) => emit('edit-submit', c)"
        @cancel="emit('edit-cancel')"
        @delete="emit('edit-delete')"
      />
    </template>

    <!-- Drag selection rect + highlights -->
    <div
      v-if="overlayDragging"
      :ref="onDragRectMounted"
      :class="toolbarStyles.dragSelection"
      :style="dragRectStyle"
    />
    <div v-if="overlayDragging" :class="toolbarStyles.highlightsContainer">
      <div
        v-for="(rect, idx) in dragHighlightRects"
        :key="`drag-highlight-${idx}`"
        :class="toolbarStyles.selectedElementHighlight"
        :style="styles.dragHighlightStyle(rect)"
      />
    </div>
  </div>
</template>
