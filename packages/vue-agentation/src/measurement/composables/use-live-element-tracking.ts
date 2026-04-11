// =============================================================================
// Live Element Tracking — Ported from mesurer's use-live-element-tracking.ts
// RAF loop that keeps measurement rects in sync with DOM element positions
// =============================================================================

import { watch, ref, onUnmounted, type Ref } from 'vue'
import { getDistanceOverlay } from '../utils/distances'
import { getInspectMeasurement, getRectFromDom } from '../utils/dom'
import { normalizeRect, rectAlmostEqual } from '../utils/geometry'
import type {
  DistanceOverlay,
  InspectMeasurement,
  Measurement,
  Rect,
} from '../types'

export type UseLiveElementTrackingOptions = {
  enabled: Ref<boolean>
  selectedElement: Ref<HTMLElement | null>
  hoverElement: Ref<HTMLElement | null>
  selectedMeasurement: Ref<InspectMeasurement | null>
  selectedMeasurements: Ref<InspectMeasurement[]>
  hoverRect: Ref<Rect | null>
  measurements: Ref<Measurement[]>
  activeMeasurement: Ref<Measurement | null>
  heldDistances: Ref<DistanceOverlay[]>
}

export function useLiveElementTracking(options: UseLiveElementTrackingOptions) {
  const {
    enabled,
    selectedElement,
    hoverElement,
    selectedMeasurement,
    selectedMeasurements,
    hoverRect,
    measurements,
    activeMeasurement,
    heldDistances,
  } = options

  const frameRef = ref<number | null>(null)

  function tick() {
    // Update transient measurements
    measurements.value = measurements.value.map((measurement) => {
      if (!measurement.elementRef || !document.contains(measurement.elementRef)) {
        return measurement
      }
      const rect = getRectFromDom(measurement.elementRef)
      if (rectAlmostEqual(rect, measurement.rect)) return measurement
      return {
        ...measurement,
        rect,
        normalizedRect: normalizeRect(rect),
        originRect: undefined,
      }
    })

    // Update active measurement
    if (activeMeasurement.value?.elementRef && document.contains(activeMeasurement.value.elementRef)) {
      const rect = getRectFromDom(activeMeasurement.value.elementRef)
      if (!rectAlmostEqual(rect, activeMeasurement.value.rect)) {
        activeMeasurement.value = {
          ...activeMeasurement.value,
          rect,
          normalizedRect: normalizeRect(rect),
          originRect: undefined,
        }
      }
    }

    // Update held distances
    heldDistances.value = heldDistances.value.map((distance) => {
      const canTrackA = distance.elementRefA && document.contains(distance.elementRefA)
      const canTrackB = distance.elementRefB && document.contains(distance.elementRefB)
      if (!canTrackA && !canTrackB) return distance

      const rectA = canTrackA ? getRectFromDom(distance.elementRefA!) : distance.rectA
      const rectB = canTrackB ? getRectFromDom(distance.elementRefB!) : distance.rectB
      if (rectAlmostEqual(rectA, distance.rectA) && rectAlmostEqual(rectB, distance.rectB)) {
        return distance
      }

      const updated = getDistanceOverlay(rectA, rectB, distance.elementRefA, distance.elementRefB)
      return { ...updated, id: distance.id }
    })

    // Update selected measurement
    const selected = selectedElement.value
    if (selected && document.contains(selected)) {
      const next = getInspectMeasurement(selected)
      if (!selectedMeasurement.value || !rectAlmostEqual(selectedMeasurement.value.rect, next.rect)) {
        selectedMeasurement.value = next
      }
    }

    // Update multi-selected measurements
    selectedMeasurements.value = selectedMeasurements.value.map((measurement) => {
      if (!measurement.elementRef || !document.contains(measurement.elementRef)) {
        return measurement
      }
      const next = getInspectMeasurement(measurement.elementRef)
      if (rectAlmostEqual(next.rect, measurement.rect)) return measurement
      return { ...next, id: measurement.id }
    })

    // Update hover rect
    const hover = hoverElement.value
    if (hover && document.contains(hover)) {
      const rect = getRectFromDom(hover)
      if (!hoverRect.value || !rectAlmostEqual(hoverRect.value, rect)) {
        hoverRect.value = rect
      }
    }

    frameRef.value = requestAnimationFrame(tick)
  }

  function start() {
    if (frameRef.value) return
    frameRef.value = requestAnimationFrame(tick)
  }

  function stop() {
    if (frameRef.value) {
      cancelAnimationFrame(frameRef.value)
      frameRef.value = null
    }
  }

  watch(enabled, (active) => {
    if (active) start()
    else stop()
  }, { immediate: true })

  onUnmounted(stop)
}
