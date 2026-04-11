// =============================================================================
// Measurement Derived State — Ported from mesurer's use-measurer-derived.ts
// =============================================================================

import { computed, type Ref } from 'vue'
import { getDistanceOverlay } from '../utils/distances'
import { getEdgeVisibilityForRects } from '../utils/edge-visibility'
import { getGuideRect } from '../utils/guides'
import {
  getHoveredGuide,
  getOptionContainerLines,
  getOptionPairOverlay,
  getSelectedGuide,
} from '../utils/option-measurements'
import { getPrimarySelectedMeasurement } from '../utils/selection-helpers'
import { formatValue } from '../utils/helpers'
import type {
  Guide,
  InspectMeasurement,
  Measurement,
  Point,
  Rect,
  GuidePreview,
} from '../types'

export type UseMeasurementDerivedOptions = {
  start: Ref<Point | null>
  end: Ref<Point | null>
  selectedMeasurements: Ref<InspectMeasurement[]>
  selectedMeasurement: Ref<InspectMeasurement | null>
  selectionOriginRect: Ref<Rect | null>
  guides: Ref<Guide[]>
  selectedGuideIds: Ref<string[]>
  hoverPointer: Ref<Point | null>
  hoverRect: Ref<Rect | null>
  hoverElement: Ref<HTMLElement | null>
  selectedElement: Ref<HTMLElement | null>
  altPressed: Ref<boolean>
  guidesEnabled: Ref<boolean>
  guidePreview: Ref<GuidePreview | null>
  displayedMeasurements: Ref<Measurement[]>
  hoverHighlightEnabled: Ref<boolean>
}

export function useMeasurementDerived(options: UseMeasurementDerivedOptions) {
  const {
    start,
    end,
    selectedMeasurements,
    selectedMeasurement,
    selectionOriginRect,
    guides,
    selectedGuideIds,
    hoverPointer,
    hoverRect,
    hoverElement,
    selectedElement,
    altPressed,
    guidesEnabled,
    guidePreview,
    displayedMeasurements,
    hoverHighlightEnabled,
  } = options

  const activeRect = computed(() => {
    if (!start.value || !end.value) return null
    return {
      left: Math.min(start.value.x, end.value.x),
      top: Math.min(start.value.y, end.value.y),
      width: Math.abs(end.value.x - start.value.x),
      height: Math.abs(end.value.y - start.value.y),
    }
  })

  const activeWidth = computed(() =>
    activeRect.value ? formatValue(activeRect.value.width) : 0
  )

  const activeHeight = computed(() =>
    activeRect.value ? formatValue(activeRect.value.height) : 0
  )

  const groupedSelection = computed(() => {
    if (selectedMeasurements.value.length <= 1) return null
    const selectionKey = selectedMeasurements.value
      .map((measurement) => measurement.id)
      .join('|')
    const rects = selectedMeasurements.value.map((measurement) => measurement.rect)
    let left = Number.POSITIVE_INFINITY
    let top = Number.POSITIVE_INFINITY
    let right = Number.NEGATIVE_INFINITY
    let bottom = Number.NEGATIVE_INFINITY
    rects.forEach((rect) => {
      left = Math.min(left, rect.left)
      top = Math.min(top, rect.top)
      right = Math.max(right, rect.left + rect.width)
      bottom = Math.max(bottom, rect.top + rect.height)
    })
    const unionRect = {
      left,
      top,
      width: right - left,
      height: bottom - top,
    }
    const base = selectedMeasurements.value[selectedMeasurements.value.length - 1]
    return {
      ...base,
      id: `group-${selectionKey}`,
      rect: unionRect,
      paddingRect: unionRect,
      marginRect: unionRect,
      originRect: selectionOriginRect.value ?? undefined,
    }
  })

  const displayedSelectedMeasurements = computed(() =>
    groupedSelection.value
      ? [groupedSelection.value]
      : selectedMeasurements.value.length > 0
        ? selectedMeasurements.value
        : selectedMeasurement.value
          ? [selectedMeasurement.value]
          : []
  )

  const selectedGuide = computed(() =>
    getSelectedGuide(guides.value, selectedGuideIds.value)
  )

  const hoverGuide = computed(() =>
    getHoveredGuide(hoverPointer.value, guides.value)
  )

  const primarySelectedMeasurement = computed(() =>
    getPrimarySelectedMeasurement(
      selectedMeasurements.value,
      selectedMeasurement.value
    )
  )

  const effectivePrimarySelected = computed(() =>
    groupedSelection.value ?? primarySelectedMeasurement.value
  )

  const optionPairOverlay = computed(() => {
    return getOptionPairOverlay({
      altPressed: altPressed.value,
      primarySelectedMeasurement: effectivePrimarySelected.value,
      selectedGuide: selectedGuide.value,
      hoverGuide: hoverGuide.value,
      hoverElement: hoverElement.value,
      selectedElementRef: selectedElement.value,
    })
  })

  const optionContainerLines = computed(() => {
    return getOptionContainerLines({
      altPressed: altPressed.value,
      primarySelectedMeasurement: effectivePrimarySelected.value,
      optionPairOverlay: optionPairOverlay.value,
      selectedGuideIds: selectedGuideIds.value,
      selectedElement: selectedElement.value,
      hoverElement: hoverElement.value,
    })
  })

  const guideDistanceOverlay = computed(() => {
    if (!altPressed.value || !guidesEnabled.value || !guidePreview.value) return null

    const previewGuide = {
      id: 'preview',
      orientation: guidePreview.value.orientation,
      position: guidePreview.value.position,
    }
    const sameOrientation = guides.value.filter(
      (guide) => guide.orientation === guidePreview.value!.orientation
    )
    if (sameOrientation.length === 0) return null

    const nearest = sameOrientation.reduce(
      (closest, guide) => {
        const distance = Math.abs(guide.position - previewGuide.position)
        if (!closest) return { guide, distance }
        return distance < closest.distance ? { guide, distance } : closest
      },
      null as { guide: Guide; distance: number } | null
    )

    if (!nearest) return null
    return getDistanceOverlay(
      getGuideRect(previewGuide),
      getGuideRect(nearest.guide)
    )
  })

  const selectedRects = computed(() =>
    displayedSelectedMeasurements.value.map((measurement) => measurement.rect)
  )

  const hoverRectToShow = computed(() =>
    hoverHighlightEnabled.value &&
    hoverRect.value &&
    selectedMeasurements.value.length <= 1
      ? hoverRect.value
      : null
  )

  const selectionEdgeVisibility = computed(() =>
    getEdgeVisibilityForRects(selectedRects.value)
  )

  const selectedEdgeVisibility = computed(() =>
    selectionEdgeVisibility.value.slice(0, selectedRects.value.length)
  )

  const hoverEdgeVisibility = computed(() =>
    hoverRectToShow.value
      ? { top: true, right: true, bottom: true, left: true }
      : null
  )

  const measurementEdgeVisibility = computed(() =>
    getEdgeVisibilityForRects(displayedMeasurements.value.map((m) => m.rect))
  )

  return {
    activeRect,
    activeWidth,
    activeHeight,
    displayedSelectedMeasurements,
    groupedSelection,
    selectedGuide,
    hoverGuide,
    primarySelectedMeasurement,
    optionPairOverlay,
    optionContainerLines,
    guideDistanceOverlay,
    hoverRectToShow,
    selectedEdgeVisibility,
    hoverEdgeVisibility,
    measurementEdgeVisibility,
  }
}
