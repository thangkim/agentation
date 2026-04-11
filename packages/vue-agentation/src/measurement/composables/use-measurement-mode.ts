// =============================================================================
// Measurement Mode Composable — Core orchestrator for handoff measurements
// =============================================================================
//
// Integrates with existing toolbar state. Manages measurement selection,
// element clicking, guide creation, and distance calculation.
//

import { ref, computed, watch, onMounted } from 'vue'
import type { Ref } from 'vue'
import type { Measurement, MeasurementState } from '../types'
import { toExportFormat } from '../types'
import { fromDOMRect } from '../utils/geometry'
import { calculateDistancesToGuides, calculateDistanceBetween } from '../utils/distances'
import { useGuideState } from './use-guide-state'
import { identifyElement } from '../../utils/element-identification'

const STORAGE_KEY = 'agentation-measurements'

export function useMeasurementMode(options: {
  isMeasurementMode: Ref<boolean>
  pathname: string
}) {
  const { isMeasurementMode, pathname } = options

  const measurements = ref<Measurement[]>([])
  const selectedMeasurementId = ref<string | null>(null)
  const hoveredElement = ref<HTMLElement | null>(null)
  const hoveredRect = ref<DOMRect | null>(null)

  const guideState = useGuideState()

  let measurementIdCounter = 0

  // Recalculate distances when measurements or guides change
  const distances = computed(() => {
    const result = []

    // Distances between selected measurement and guides
    const selected = measurements.value.find(m => m.id === selectedMeasurementId.value)
    if (selected && guideState.guides.value.length > 0) {
      result.push(...calculateDistancesToGuides(selected, guideState.guides.value))
    }

    // Distances between selected and other measurements
    if (selected) {
      for (const other of measurements.value) {
        if (other.id === selected.id) continue
        result.push(...calculateDistanceBetween(selected, other))
      }
    }

    return result
  })

  const state = computed<MeasurementState>(() => ({
    measurements: measurements.value,
    guides: guideState.guides.value,
    distances: distances.value,
  }))

  /** Click element to create/select measurement */
  function selectElement(element: HTMLElement): void {
    if (!isMeasurementMode.value) return

    const rect = element.getBoundingClientRect()
    const { name, path } = identifyElement(element)

    // Check if already measured — compare by element ref OR overlapping rect
    const existing = measurements.value.find(m => {
      if (m.elementRef === element) return true
      // Fallback: check if rects match closely (same element re-found)
      const tolerance = 2
      return (
        Math.abs(m.rect.left - rect.left) < tolerance &&
        Math.abs(m.rect.top - rect.top) < tolerance &&
        Math.abs(m.rect.width - rect.width) < tolerance &&
        Math.abs(m.rect.height - rect.height) < tolerance
      )
    })
    if (existing) {
      selectedMeasurementId.value = existing.id
      return
    }

    const measurement: Measurement = {
      id: `meas-${++measurementIdCounter}`,
      rect: fromDOMRect(rect),
      elementRef: element,
      elementType: element.tagName.toLowerCase(),
      textContent: element.textContent?.trim().slice(0, 100) || undefined,
      componentPath: path || undefined,
      semanticRole: element.getAttribute('role') || undefined,
      cssClasses: element.className
        ? String(element.className).split(/\s+/).filter(Boolean).slice(0, 5)
        : undefined,
    }

    measurements.value = [...measurements.value, measurement]
    selectedMeasurementId.value = measurement.id
  }

  function removeMeasurement(id: string): void {
    measurements.value = measurements.value.filter(m => m.id !== id)
    if (selectedMeasurementId.value === id) {
      selectedMeasurementId.value = null
    }
  }

  function clearMeasurements(): void {
    measurements.value = []
    selectedMeasurementId.value = null
    guideState.clearGuides()
  }

  function getExportData(): string {
    const exported = toExportFormat(state.value, pathname)
    return JSON.stringify(exported, null, 2)
  }

  function getExportMarkdown(): string {
    const exported = toExportFormat(state.value, pathname)
    let md = `# Measurement Export: ${pathname}\n\n`
    md += `**Generated:** ${new Date(exported.timestamp).toISOString()}\n`
    md += `**Elements:** ${exported.measurements.length}\n`
    md += `**Guides:** ${exported.guides.length}\n\n`

    if (exported.measurements.length > 0) {
      md += `## Measurements\n\n`
      for (const m of exported.measurements) {
        md += `- **${m.elementType}** \`${m.componentPath || 'unknown'}\`: `
        md += `${m.rect.width}x${m.rect.height}px at (${Math.round(m.rect.left)}, ${Math.round(m.rect.top)})\n`
        if (m.textContent) md += `  - Content: "${m.textContent}"\n`
      }
    }

    if (exported.distances.length > 0) {
      md += `\n## Distances\n\n`
      for (const d of exported.distances) {
        md += `- ${d.from} → ${d.to}: **${d.distance}px** (${d.axis})\n`
      }
    }

    return md
  }

  // Persist to localStorage
  function save(): void {
    if (typeof window === 'undefined') return
    try {
      const data = {
        measurements: measurements.value.map(({ elementRef, ...rest }) => rest),
        guides: guideState.guides.value,
      }
      localStorage.setItem(`${STORAGE_KEY}-${pathname}`, JSON.stringify(data))
    } catch { /* ignore */ }
  }

  function load(): void {
    if (typeof window === 'undefined') return
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}-${pathname}`)
      if (!stored) return
      const data = JSON.parse(stored)
      if (data.measurements) measurements.value = data.measurements
      if (data.guides) guideState.guides.value = data.guides
    } catch { /* ignore */ }
  }

  // Auto-save on changes
  watch([measurements, () => guideState.guides.value], () => save(), { deep: true })

  onMounted(() => load())

  // Clear state when leaving measurement mode
  watch(isMeasurementMode, (active) => {
    if (!active) {
      selectedMeasurementId.value = null
      hoveredElement.value = null
      hoveredRect.value = null
    }
  })

  return {
    measurements,
    selectedMeasurementId,
    hoveredElement,
    hoveredRect,
    distances,
    state,
    ...guideState,
    selectElement,
    removeMeasurement,
    clearMeasurements,
    getExportData,
    getExportMarkdown,
  }
}
