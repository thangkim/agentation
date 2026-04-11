<script setup lang="ts">
// =============================================================================
// MeasurementOverlay — Full-viewport overlay (ported from mesurer)
// =============================================================================
//
// This is a full-viewport pointer-events-auto overlay when measurement mode
// is active. It captures pointer events and uses document.elementsFromPoint
// to probe through itself. Handles all measurement, selection, and guide
// interactions.
//

import { computed, type CSSProperties } from 'vue'
import type { EdgeVisibility } from '../utils/edge-visibility'
import type {
  DistanceOverlay,
  Guide,
  InspectMeasurement,
  Measurement,
  Rect,
  ToolMode,
  GuidePreview,
  OptionContainerLines,
} from '../types'
import { formatValue } from '../utils/helpers'
import { GUIDE_HITBOX_SIZE, MEASURE_LABEL_OFFSET } from '../utils/constants'
import MeasureTag from './MeasureTag.vue'
import MeasurementBox from './MeasurementBox.vue'
import SelectedMeasurementBox from './SelectedMeasurementBox.vue'
import DistanceOverlayItem from './DistanceOverlayItem.vue'
import styles from '../../styles/measurement-mode.module.scss'

const props = defineProps<{
  enabled: boolean
  toolMode: ToolMode
  guidesEnabled: boolean
  altPressed: boolean
  isDragging: boolean
  displayedMeasurements: Measurement[]
  measurementEdgeVisibility: EdgeVisibility[]
  activeRect: Rect | null
  activeWidth: number
  activeHeight: number
  hoverRectToShow: Rect | null
  hoverEdgeVisibility: EdgeVisibility | null
  guidePreview: GuidePreview | null
  displayedSelectedMeasurements: InspectMeasurement[]
  selectedEdgeVisibility: EdgeVisibility[]
  heldDistances: DistanceOverlay[]
  optionPairOverlay: DistanceOverlay | null
  guideDistanceOverlay: DistanceOverlay | null
  optionContainerLines: OptionContainerLines | null
  guides: Guide[]
  hoverGuide: Guide | null
  draggingGuideId: string | null
  selectedGuideIds: string[]
}>()

const emit = defineEmits<{
  pointerdown: [event: PointerEvent]
  pointermove: [event: PointerEvent]
  pointerup: [event: PointerEvent]
  pointerleave: []
  'remove-held-distance': [id: string]
  'guide-pointerdown': [guide: Guide, event: PointerEvent]
  'guide-pointerup': [guide: Guide, event: PointerEvent]
}>()

const overlayClass = computed(() => [
  styles.measureOverlay,
  props.enabled && props.toolMode !== 'none' ? styles.active : '',
  props.guidesEnabled ? styles.guidesMode : '',
  props.hoverGuide || props.draggingGuideId ? styles.hoveringGuide : '',
  props.draggingGuideId ? styles.draggingGuide : '',
])

const getGuideColor = (guide: Guide) => {
  const isSelected = props.selectedGuideIds.includes(guide.id)
  const isHovered = props.hoverGuide?.id === guide.id
  if (isSelected) return 'var(--agm-guide-active)'
  if (isHovered) return 'var(--agm-guide-hover)'
  return 'var(--agm-guide-default)'
}

const getGuideWidth = (guide: Guide) => {
  const isSelected = props.selectedGuideIds.includes(guide.id)
  const isHovered = props.hoverGuide?.id === guide.id
  return isSelected || isHovered ? 2 : 1
}

const getGuideHitboxStyle = (guide: Guide): CSSProperties => {
  if (guide.orientation === 'vertical') {
    return {
      left: `${guide.position - GUIDE_HITBOX_SIZE / 2}px`,
      top: '0',
      width: `${GUIDE_HITBOX_SIZE}px`,
      height: '100%',
    }
  }
  return {
    top: `${guide.position - GUIDE_HITBOX_SIZE / 2}px`,
    left: '0',
    height: `${GUIDE_HITBOX_SIZE}px`,
    width: '100%',
  }
}

const getGuideLineStyle = (guide: Guide): CSSProperties => {
  const strokeWidth = getGuideWidth(guide)
  if (guide.orientation === 'vertical') {
    return {
      left: `${GUIDE_HITBOX_SIZE / 2 - 1}px`,
      top: '0',
      width: `${strokeWidth}px`,
      height: '100%',
      backgroundColor: getGuideColor(guide),
    }
  }
  return {
    top: `${GUIDE_HITBOX_SIZE / 2 - 1}px`,
    left: '0',
    height: `${strokeWidth}px`,
    width: '100%',
    backgroundColor: getGuideColor(guide),
  }
}
</script>

<template>
  <div
    :class="overlayClass"
    @pointerdown="emit('pointerdown', $event)"
    @pointermove="emit('pointermove', $event)"
    @pointerup="emit('pointerup', $event)"
    @pointerleave="emit('pointerleave')"
  >
    <!-- Measurement boxes (not in guide mode) -->
    <template v-if="!guidesEnabled">
      <MeasurementBox
        v-for="(measurement, index) in displayedMeasurements"
        :key="measurement.id"
        :measurement="measurement"
        :edge-visibility="measurementEdgeVisibility[index]"
      />
    </template>

    <!-- Active drag selection rect -->
    <template v-if="!guidesEnabled && activeRect && isDragging">
      <div :class="styles.dragRect" :style="{
        left: `${activeRect.left}px`,
        top: `${activeRect.top}px`,
        width: `${activeRect.width}px`,
        height: `${activeRect.height}px`,
      }">
        <div :class="[styles.edgeLine, styles.top]" />
        <div :class="[styles.edgeLine, styles.right]" />
        <div :class="[styles.edgeLine, styles.bottom]" />
        <div :class="[styles.edgeLine, styles.left]" />
      </div>
      <MeasureTag :style="{
        left: `${activeRect.left + activeRect.width / 2}px`,
        top: `${activeRect.top + activeRect.height + MEASURE_LABEL_OFFSET}px`,
        transform: 'translateX(-50%)',
      }">
        {{ activeWidth }} × {{ activeHeight }}
      </MeasureTag>
    </template>

    <!-- Hover rect -->
    <template v-if="!guidesEnabled && hoverRectToShow">
      <div :class="styles.measureBox" :style="{
        left: `${hoverRectToShow.left}px`,
        top: `${hoverRectToShow.top}px`,
        width: `${hoverRectToShow.width}px`,
        height: `${hoverRectToShow.height}px`,
      }">
        <div v-if="hoverEdgeVisibility?.top" :class="[styles.edgeLine, styles.top]" />
        <div v-if="hoverEdgeVisibility?.right" :class="[styles.edgeLine, styles.right]" />
        <div v-if="hoverEdgeVisibility?.bottom" :class="[styles.edgeLine, styles.bottom]" />
        <div v-if="hoverEdgeVisibility?.left" :class="[styles.edgeLine, styles.left]" />
      </div>
    </template>

    <!-- Guide preview (positioned like mesurer: hitbox-sized container + inner line) -->
    <template v-if="guidesEnabled && guidePreview">
      <div
        :class="styles.guidePreview"
        :style="guidePreview.orientation === 'vertical'
          ? {
              left: `${guidePreview.position - GUIDE_HITBOX_SIZE / 2}px`,
              top: '0',
              width: `${GUIDE_HITBOX_SIZE}px`,
              height: '100%',
            }
          : {
              top: `${guidePreview.position - GUIDE_HITBOX_SIZE / 2}px`,
              left: '0',
              height: `${GUIDE_HITBOX_SIZE}px`,
              width: '100%',
            }"
      >
        <div
          style="position: absolute;"
          :style="guidePreview.orientation === 'vertical'
            ? {
                left: `${GUIDE_HITBOX_SIZE / 2 - 1}px`,
                top: '0',
                width: '2px',
                height: '100%',
                backgroundColor: 'var(--agm-guide-preview)',
              }
            : {
                top: `${GUIDE_HITBOX_SIZE / 2 - 1}px`,
                left: '0',
                height: '2px',
                width: '100%',
                backgroundColor: 'var(--agm-guide-preview)',
              }"
        />
      </div>
    </template>

    <!-- Selected measurement boxes -->
    <template v-if="!guidesEnabled">
      <SelectedMeasurementBox
        v-for="(measurement, index) in displayedSelectedMeasurements"
        :key="measurement.id"
        :measurement="measurement"
        :edge-visibility="selectedEdgeVisibility[index]"
      />
    </template>

    <!-- Held distances (clickable to remove) -->
    <DistanceOverlayItem
      v-for="distance in heldDistances"
      :key="`held-${distance.id}`"
      :distance="distance"
      :on-remove="(id) => emit('remove-held-distance', id)"
    />

    <!-- Option pair overlay (alt+hover distance) -->
    <DistanceOverlayItem
      v-if="!guidesEnabled && altPressed && optionPairOverlay"
      :key="`option-${optionPairOverlay.id}`"
      :distance="optionPairOverlay"
    />

    <!-- Guide distance overlay -->
    <DistanceOverlayItem
      v-if="guidesEnabled && altPressed && guideDistanceOverlay"
      :key="`guide-preview-${guideDistanceOverlay.id}`"
      :distance="guideDistanceOverlay"
    />

    <!-- Option container lines (alt+hover no pair) -->
    <template v-if="!guidesEnabled && altPressed && optionContainerLines">
      <!-- Top line -->
      <template v-if="optionContainerLines.top.value > 0">
        <div
          :class="[styles.containerLine, styles.vertical]"
          :style="{
            top: `${optionContainerLines.top.y1}px`,
            height: `${optionContainerLines.top.y2 - optionContainerLines.top.y1}px`,
            left: `${optionContainerLines.top.x}px`,
          }"
        />
        <MeasureTag :style="{
          left: `${optionContainerLines.top.x + MEASURE_LABEL_OFFSET}px`,
          top: `${(optionContainerLines.top.y1 + optionContainerLines.top.y2) / 2}px`,
          transform: 'translateY(-50%)',
        }">
          {{ formatValue(optionContainerLines.top.value) }}
        </MeasureTag>
      </template>

      <!-- Bottom line -->
      <template v-if="optionContainerLines.bottom.value > 0">
        <div
          :class="[styles.containerLine, styles.vertical]"
          :style="{
            top: `${optionContainerLines.bottom.y1}px`,
            height: `${optionContainerLines.bottom.y2 - optionContainerLines.bottom.y1}px`,
            left: `${optionContainerLines.bottom.x}px`,
          }"
        />
        <MeasureTag :style="{
          left: `${optionContainerLines.bottom.x + MEASURE_LABEL_OFFSET}px`,
          top: `${(optionContainerLines.bottom.y1 + optionContainerLines.bottom.y2) / 2}px`,
          transform: 'translateY(-50%)',
        }">
          {{ formatValue(optionContainerLines.bottom.value) }}
        </MeasureTag>
      </template>

      <!-- Left line -->
      <template v-if="optionContainerLines.left.value > 0">
        <div
          :class="[styles.containerLine, styles.horizontal]"
          :style="{
            left: `${optionContainerLines.left.x1}px`,
            width: `${optionContainerLines.left.x2 - optionContainerLines.left.x1}px`,
            top: `${optionContainerLines.left.y}px`,
          }"
        />
        <MeasureTag :style="{
          left: `${(optionContainerLines.left.x1 + optionContainerLines.left.x2) / 2}px`,
          top: `${optionContainerLines.left.y + MEASURE_LABEL_OFFSET}px`,
          transform: 'translateX(-50%)',
        }">
          {{ formatValue(optionContainerLines.left.value) }}
        </MeasureTag>
      </template>

      <!-- Right line -->
      <template v-if="optionContainerLines.right.value > 0">
        <div
          :class="[styles.containerLine, styles.horizontal]"
          :style="{
            left: `${optionContainerLines.right.x1}px`,
            width: `${optionContainerLines.right.x2 - optionContainerLines.right.x1}px`,
            top: `${optionContainerLines.right.y}px`,
          }"
        />
        <MeasureTag :style="{
          left: `${(optionContainerLines.right.x1 + optionContainerLines.right.x2) / 2}px`,
          top: `${optionContainerLines.right.y + MEASURE_LABEL_OFFSET}px`,
          transform: 'translateX(-50%)',
        }">
          {{ formatValue(optionContainerLines.right.value) }}
        </MeasureTag>
      </template>
    </template>

    <!-- Guide lines with hitboxes -->
    <div
      v-for="guide in guides"
      :key="guide.id"
      :class="styles.guideHitbox"
      :style="getGuideHitboxStyle(guide)"
      @pointerdown="(e) => emit('guide-pointerdown', guide, e)"
      @pointerup="(e) => emit('guide-pointerup', guide, e)"
      @pointercancel="(e) => emit('guide-pointerup', guide, e)"
    >
      <div
        :class="styles.guideLine"
        :style="getGuideLineStyle(guide)"
      />
    </div>
  </div>
</template>
