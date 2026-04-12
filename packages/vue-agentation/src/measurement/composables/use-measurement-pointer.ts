// =============================================================================
// Measurement Pointer Handling — Ported from mesurer's use-measurer-pointer.ts
// =============================================================================

import { ref, watch, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import { GUIDE_DRAG_HOLD_MS } from '../utils/constants'
import { getInspectMeasurement } from '../utils/dom'
import { getRectFromPoints } from '../utils/geometry'
import { getSnapGuidePosition } from '../utils/guides'
import {
  getElementsInRectCached,
  getSnappedClickTarget,
  getTargetElement,
  type SelectionEntriesCache,
} from '../utils/selection'
import { getSelectedMeasurementHit } from '../utils/selection-helpers'
import { createId } from '../utils/helpers'
import type {
  DistanceOverlay,
  Guide,
  InspectMeasurement,
  Measurement,
  Point,
  Rect,
  ToolMode,
  GuidePreview,
} from '../types'

export type UseMeasurementPointerOptions = {
  enabled: Ref<boolean>
  toolMode: Ref<ToolMode>
  guidesEnabled: Ref<boolean>
  snapEnabled: Ref<boolean>
  snapGuidesEnabled: Ref<boolean>
  altPressed: Ref<boolean>
  guideOrientation: Ref<'vertical' | 'horizontal'>
  hoverHighlightEnabled: Ref<boolean>
  start: Ref<Point | null>
  end: Ref<Point | null>
  isDragging: Ref<boolean>
  selectedMeasurements: Ref<InspectMeasurement[]>
  selectedMeasurement: Ref<InspectMeasurement | null>
  selectedGuideIds: Ref<string[]>
  guides: Ref<Guide[]>
  draggingGuideId: Ref<string | null>
  optionPairOverlay: Ref<DistanceOverlay | null>
  overlayRef: Ref<HTMLDivElement | null>
  selectionRectRef: Ref<Rect | null>
  guidePreview: Ref<GuidePreview | null>
  selectionOriginRect: Ref<Rect | null>
  hoverRect: Ref<Rect | null>
  hoverElement: Ref<HTMLElement | null>
  hoverPointer: Ref<Point | null>
  selectedElement: Ref<HTMLElement | null>
  heldDistances: Ref<DistanceOverlay[]>
  activeMeasurement: Ref<Measurement | null>
  measurements: Ref<Measurement[]>
  /** Record a history snapshot before state-mutating actions (undo support) */
  recordSnapshot?: () => void
}

export function useMeasurementPointer(options: UseMeasurementPointerOptions) {
  const {
    enabled,
    toolMode,
    guidesEnabled,
    snapEnabled,
    snapGuidesEnabled,
    altPressed,
    guideOrientation,
    hoverHighlightEnabled,
    start,
    end,
    isDragging,
    selectedMeasurements,
    selectedMeasurement,
    selectedGuideIds,
    guides,
    draggingGuideId,
    optionPairOverlay,
    overlayRef,
    selectionRectRef,
    guidePreview,
    selectionOriginRect,
    hoverRect,
    hoverElement,
    hoverPointer,
    selectedElement,
    heldDistances,
    activeMeasurement,
    measurements,
    recordSnapshot,
  } = options

  const hoverFrameRef = ref<number | null>(null)
  const hoverPointRef = ref<Point | null>(null)
  const shiftDragRef = ref(false)
  const shiftToggleElementRef = ref<HTMLElement | null>(null)
  const guideDragHoldTimerRef = ref<number | null>(null)
  const guideDragHoldGuideIdRef = ref<string | null>(null)

  const selectionCacheRef = ref<SelectionEntriesCache>({
    key: '',
    entries: [],
    overlayNode: null,
    frame: -1,
  })

  // Cleanup on unmount
  onUnmounted(() => {
    if (hoverFrameRef.value) {
      cancelAnimationFrame(hoverFrameRef.value)
    }
    clearGuideDragHold()
  })

  function clearGuideDragHold() {
    if (guideDragHoldTimerRef.value !== null) {
      window.clearTimeout(guideDragHoldTimerRef.value)
      guideDragHoldTimerRef.value = null
    }
    guideDragHoldGuideIdRef.value = null
  }

  function scheduleGuideDragHold(id: string) {
    clearGuideDragHold()
    guideDragHoldGuideIdRef.value = id
    guideDragHoldTimerRef.value = window.setTimeout(() => {
      if (guideDragHoldGuideIdRef.value === id) {
        recordSnapshot?.() // Capture pre-drag state for undo
        draggingGuideId.value = id
      }
    }, GUIDE_DRAG_HOLD_MS)
  }

  function clearSelectionRect() {
    selectionRectRef.value = null
    selectionOriginRect.value = null
  }

  function updateHoverTarget(point: Point) {
    const target = getTargetElement(point, overlayRef.value)
    if (target) {
      const rect = target.getBoundingClientRect()
      hoverRect.value = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      }
      hoverElement.value = target
    } else {
      hoverRect.value = null
      hoverElement.value = null
    }
  }

  function updateHoverElement(point: Point) {
    const target = getTargetElement(point, overlayRef.value)
    hoverElement.value = target
  }

  function handlePointerDown(event: PointerEvent) {
    if (!enabled.value || event.button !== 0) return
    if (toolMode.value === 'none') return
    clearSelectionRect()

    const point = { x: event.clientX, y: event.clientY }
    shiftDragRef.value = event.shiftKey
    shiftToggleElementRef.value = event.shiftKey
      ? (getSelectedMeasurementHit({
          point,
          selectedMeasurements: selectedMeasurements.value,
          overlayNode: overlayRef.value,
        })?.elementRef ?? null)
      : null
    selectionCacheRef.value.key = ''

    // Alt + click on distance overlay - hold it
    if (altPressed.value && optionPairOverlay.value) {
      heldDistances.value = [
        ...heldDistances.value,
        { ...optionPairOverlay.value, id: createId() },
      ]
      return
    }

    // Guide mode - place guide
    if (guidesEnabled.value) {
      const position = getSnapGuidePosition({
        orientation: guideOrientation.value,
        point,
        snapGuidesEnabled: snapGuidesEnabled.value,
        overlayNode: overlayRef.value,
        guides: guides.value,
        draggingGuideId: draggingGuideId.value,
      })
      const id = createId()
      recordSnapshot?.()
      selectedGuideIds.value = []
      guides.value = [
        ...guides.value,
        { id, orientation: guideOrientation.value, position },
      ]
      selectedGuideIds.value = [id]
      scheduleGuideDragHold(id)
      ;(event.target as HTMLElement)?.setPointerCapture?.(event.pointerId)
      return
    }

    // Clear guide selection if any
    if (selectedGuideIds.value.length > 0) {
      selectedGuideIds.value = []
    }

    start.value = point
    end.value = point
    isDragging.value = false
    ;(event.target as HTMLElement)?.setPointerCapture?.(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent) {
    if (!enabled.value) return
    if (toolMode.value === 'none') {
      if (hoverHighlightEnabled.value) {
        hoverRect.value = null
        hoverElement.value = null
      }
      hoverPointer.value = null
      guidePreview.value = null
      return
    }

    const point = { x: event.clientX, y: event.clientY }
    if (event.altKey !== altPressed.value) {
      altPressed.value = event.altKey
    }

    hoverPointRef.value = point
    if (!hoverFrameRef.value) {
      hoverFrameRef.value = requestAnimationFrame(() => {
        const latest = hoverPointRef.value
        if (latest && !draggingGuideId.value) {
          if (hoverHighlightEnabled.value) {
            updateHoverTarget(latest)
          } else {
            updateHoverElement(latest)
          }
        }
        if (latest && guides.value.length > 0) {
          hoverPointer.value = latest
        } else {
          hoverPointer.value = null
        }
        if (guidesEnabled.value && latest && !draggingGuideId.value) {
          const position = getSnapGuidePosition({
            orientation: guideOrientation.value,
            point: latest,
            snapGuidesEnabled: snapGuidesEnabled.value,
            overlayNode: overlayRef.value,
            guides: guides.value,
            draggingGuideId: draggingGuideId.value,
          })
          guidePreview.value = {
            orientation: guideOrientation.value,
            position,
          }
        } else {
          guidePreview.value = null
        }
        hoverFrameRef.value = null
      })
    }

    // Dragging a guide
    if (draggingGuideId.value) {
      guides.value = guides.value.map((guide) =>
        guide.id === draggingGuideId.value
          ? {
              ...guide,
              position: getSnapGuidePosition({
                orientation: guide.orientation,
                point,
                snapGuidesEnabled: snapGuidesEnabled.value,
                overlayNode: overlayRef.value,
                guides: guides.value,
                draggingGuideId: draggingGuideId.value,
              }),
            }
          : guide
      )
    }

    if (!start.value) return
    end.value = point

    // Check if dragging
    if (!isDragging.value) {
      const dx = Math.abs(point.x - start.value.x)
      const dy = Math.abs(point.y - start.value.y)
      const threshold = shiftDragRef.value ? 12 : 4
      if (dx > threshold || dy > threshold) {
        isDragging.value = true
      }
    }
  }

  function handlePointerUp(event: PointerEvent) {
    if (!enabled.value) return
    clearGuideDragHold()
    if (toolMode.value === 'none') {
      start.value = null
      end.value = null
      isDragging.value = false
      return
    }
    const point = { x: event.clientX, y: event.clientY }

    const resetDragState = () => {
      start.value = null
      end.value = null
      isDragging.value = false
      shiftDragRef.value = false
      shiftToggleElementRef.value = null
    }

    const clearTransientMeasurements = () => {
      activeMeasurement.value = null
      measurements.value = []
    }

    if ((event.target as HTMLElement)?.hasPointerCapture?.(event.pointerId)) {
      ;(event.target as HTMLElement)?.releasePointerCapture?.(event.pointerId)
    }

    if (draggingGuideId.value) {
      draggingGuideId.value = null
    }

    if (!start.value || !end.value) {
      resetDragState()
      return
    }

    const dragDx = Math.abs(point.x - start.value.x)
    const dragDy = Math.abs(point.y - start.value.y)
    const shiftThreshold = 12
    const isShiftClick =
      event.shiftKey && dragDx <= shiftThreshold && dragDy <= shiftThreshold

    // Drag selection completed
    if (isDragging.value && !isShiftClick) {
      const selectionRect = getRectFromPoints(start.value, point)
      selectionRectRef.value = selectionRect
      selectionOriginRect.value = selectionRect
      const elements = getElementsInRectCached(
        selectionRect,
        overlayRef.value,
        selectionCacheRef.value
      )
      const hasSameSelection =
        elements.length === selectedMeasurements.value.length &&
        elements.every(
          (element, index) =>
            selectedMeasurements.value[index]?.elementRef === element
        )
      const lastElement = elements[elements.length - 1] ?? null
      const lastChanged =
        (selectedMeasurement.value?.elementRef ?? null) !== lastElement
      if (elements.length > 0) {
        if (!hasSameSelection) {
          const nextMeasurements = elements.map((element) => ({
            ...getInspectMeasurement(element),
            originRect: selectionRect,
          }))
          selectedMeasurements.value = nextMeasurements
          selectedElement.value = lastElement
          selectedMeasurement.value =
            nextMeasurements[nextMeasurements.length - 1]
        } else if (lastChanged) {
          selectedElement.value = lastElement
          const lastMeasurement = selectedMeasurements.value.find(
            (measurement) => measurement.elementRef === lastElement
          )
          if (lastMeasurement) {
            selectedMeasurement.value = lastMeasurement
          }
        }
      } else if (selectedMeasurements.value.length > 0 || selectedMeasurement.value) {
        selectedElement.value = null
        selectedMeasurement.value = null
        selectedMeasurements.value = []
        clearSelectionRect()
      }

      clearTransientMeasurements()
      resetDragState()
      return
    }

    // Shift click to toggle selection
    const selectedHit = shiftToggleElementRef.value
      ? (selectedMeasurements.value.find(
          (measurement) =>
            measurement.elementRef === shiftToggleElementRef.value
        ) ?? null)
      : getSelectedMeasurementHit({
          point,
          selectedMeasurements: selectedMeasurements.value,
          overlayNode: overlayRef.value,
        })

    if (event.shiftKey && selectedHit) {
      const nextSelected = selectedMeasurements.value.filter(
        (measurement) => measurement.elementRef !== selectedHit.elementRef
      )
      selectedMeasurements.value = nextSelected
      clearSelectionRect()
      const nextPrimary =
        nextSelected.length > 0 ? nextSelected[nextSelected.length - 1] : null
      selectedElement.value = nextPrimary?.elementRef ?? null
      selectedMeasurement.value = nextPrimary
      clearTransientMeasurements()
      resetDragState()
      return
    }

    // Click on already selected - deselect if no hover highlight
    if (!hoverHighlightEnabled.value && !event.shiftKey && selectedHit) {
      const nextSelected = selectedMeasurements.value.filter(
        (measurement) => measurement.elementRef !== selectedHit.elementRef
      )
      selectedMeasurements.value = nextSelected
      clearSelectionRect()
      const nextPrimary =
        nextSelected.length > 0 ? nextSelected[nextSelected.length - 1] : null
      selectedElement.value = nextPrimary?.elementRef ?? null
      selectedMeasurement.value = nextPrimary
      clearTransientMeasurements()
      resetDragState()
      return
    }

    // Click to select element
    const target = event.shiftKey
      ? (getTargetElement(point, overlayRef.value) ??
        getSnappedClickTarget(point, overlayRef.value, snapEnabled.value))
      : getSnappedClickTarget(point, overlayRef.value, snapEnabled.value)

    if (target) {
      const inspectMeasurement = getInspectMeasurement(target)
      clearTransientMeasurements()

      if (event.shiftKey) {
        const alreadySelected = selectedMeasurements.value.some(
          (measurement) => measurement.elementRef === target
        )
        if (alreadySelected) {
          const nextSelected = selectedMeasurements.value.filter(
            (measurement) => measurement.elementRef !== target
          )
          selectedMeasurements.value = nextSelected
          clearSelectionRect()
          const nextPrimary =
            nextSelected.length > 0
              ? nextSelected[nextSelected.length - 1]
              : null
          selectedElement.value = nextPrimary?.elementRef ?? null
          selectedMeasurement.value = nextPrimary
        } else {
          selectedMeasurements.value = [...selectedMeasurements.value, inspectMeasurement]
          selectedElement.value = target
          selectedMeasurement.value = inspectMeasurement
          clearSelectionRect()
        }
        clearTransientMeasurements()
        resetDragState()
        return
      }

      selectedElement.value = target
      selectedMeasurements.value = [inspectMeasurement]
      selectedMeasurement.value = inspectMeasurement
      clearSelectionRect()
    } else {
      if (event.shiftKey) {
        clearTransientMeasurements()
        resetDragState()
        return
      }

      selectedElement.value = null
      selectedMeasurement.value = null
      selectedMeasurements.value = []
      clearSelectionRect()
    }

    resetDragState()
  }

  function handlePointerLeave() {
    clearGuideDragHold()
    start.value = null
    end.value = null
    isDragging.value = false
    draggingGuideId.value = null
    guidePreview.value = null
  }

  // Guide-specific pointer handlers (ported from mesurer's handleGuidePointerDown/Up)
  function handleGuidePointerDown(guide: { id: string }, event: PointerEvent) {
    if (!enabled.value) return
    event.stopPropagation()

    if (event.shiftKey) {
      // Shift+click toggles guide selection
      selectedGuideIds.value = selectedGuideIds.value.includes(guide.id)
        ? selectedGuideIds.value.filter((id) => id !== guide.id)
        : [...selectedGuideIds.value, guide.id]
      return
    }

    selectedGuideIds.value = [guide.id]
    scheduleGuideDragHold(guide.id)
    ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
  }

  function handleGuidePointerUp(guide: { id: string }, event: PointerEvent) {
    event.stopPropagation()
    clearGuideDragHold()
    if (draggingGuideId.value === guide.id) {
      draggingGuideId.value = null
    }
    if ((event.currentTarget as HTMLElement)?.hasPointerCapture?.(event.pointerId)) {
      ;(event.currentTarget as HTMLElement)?.releasePointerCapture?.(event.pointerId)
    }
  }

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleGuidePointerDown,
    handleGuidePointerUp,
    clearSelectionRect,
  }
}
