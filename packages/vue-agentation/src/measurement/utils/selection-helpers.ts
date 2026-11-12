// =============================================================================
// Selection Helpers — Ported from mesurer
// =============================================================================

import { getRectFromDom } from './dom'
import type { InspectMeasurement, Point } from '../types'
import { isHtmlElement, isInPage } from '../../utils/frame-pierce'

export const getPrimarySelectedMeasurement = (
  selectedMeasurements: InspectMeasurement[],
  selectedMeasurement: InspectMeasurement | null
) =>
  selectedMeasurements.length > 0
    ? selectedMeasurements[selectedMeasurements.length - 1]
    : selectedMeasurement

export const getSelectedMeasurementHit = (params: {
  point: Point
  selectedMeasurements: InspectMeasurement[]
  overlayNode: HTMLDivElement | null
}) => {
  const candidates = params.selectedMeasurements
    .map((measurement) => {
      const element = measurement.elementRef
      if (!element || !isInPage(element)) return null
      const rect = getRectFromDom(element)
      return {
        measurement,
        element,
        rect,
        area: rect.width * rect.height,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.area - b.area)

  if (candidates.length === 0) return null

  const stack = document.elementsFromPoint(params.point.x, params.point.y)
  for (const element of stack) {
    if (!(isHtmlElement(element))) continue
    if (params.overlayNode && params.overlayNode.contains(element)) continue
    for (const candidate of candidates) {
      if (
        candidate.element === element ||
        candidate.element.contains(element)
      ) {
        return candidate.measurement
      }
    }
  }

  for (const candidate of candidates) {
    const { rect } = candidate
    const inRect =
      params.point.x >= rect.left &&
      params.point.x <= rect.left + rect.width &&
      params.point.y >= rect.top &&
      params.point.y <= rect.top + rect.height
    if (inRect) return candidate.measurement
  }

  return null
}
