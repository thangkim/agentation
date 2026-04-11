// =============================================================================
// Resize Sync — Ported from mesurer's use-resize-sync.ts
// Updates all measurements and guides when viewport resizes
// =============================================================================

import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import { updateDistanceForResize } from '../utils/distances'
import { getInspectMeasurement, updateMeasurementForResize } from '../utils/dom'
import { getViewportSize } from '../utils/geometry'
import type {
  DistanceOverlay,
  Guide,
  InspectMeasurement,
  Measurement,
} from '../types'

export type UseResizeSyncOptions = {
  measurements: Ref<Measurement[]>
  activeMeasurement: Ref<Measurement | null>
  heldDistances: Ref<DistanceOverlay[]>
  selectedMeasurement: Ref<InspectMeasurement | null>
  guides: Ref<Guide[]>
  selectedElement: Ref<HTMLElement | null>
}

export function useResizeSync(options: UseResizeSyncOptions) {
  const {
    measurements,
    activeMeasurement,
    heldDistances,
    selectedMeasurement,
    guides,
    selectedElement,
  } = options

  const resizeFrameRef = ref<number | null>(null)
  const viewportRef = ref(getViewportSize())

  function handleResize() {
    if (resizeFrameRef.value) {
      cancelAnimationFrame(resizeFrameRef.value)
    }

    resizeFrameRef.value = requestAnimationFrame(() => {
      const viewport = getViewportSize()
      const previousViewport = viewportRef.value

      measurements.value = measurements.value.map((measurement) =>
        updateMeasurementForResize(measurement, viewport)
      )

      if (activeMeasurement.value) {
        activeMeasurement.value = updateMeasurementForResize(activeMeasurement.value, viewport)
      }

      heldDistances.value = heldDistances.value.map((distance) =>
        updateDistanceForResize(distance, viewport)
      )

      if (selectedElement.value) {
        selectedMeasurement.value = getInspectMeasurement(selectedElement.value)
      }

      // Scale guide positions proportionally
      if (previousViewport.width > 0 && previousViewport.height > 0) {
        const scaleX = viewport.width / previousViewport.width
        const scaleY = viewport.height / previousViewport.height
        guides.value = guides.value.map((guide) =>
          guide.orientation === 'vertical'
            ? { ...guide, position: guide.position * scaleX }
            : { ...guide, position: guide.position * scaleY }
        )
      }

      viewportRef.value = viewport
    })
  }

  onMounted(() => {
    window.addEventListener('resize', handleResize)
  })

  onUnmounted(() => {
    if (resizeFrameRef.value) {
      cancelAnimationFrame(resizeFrameRef.value)
    }
    window.removeEventListener('resize', handleResize)
  })
}
