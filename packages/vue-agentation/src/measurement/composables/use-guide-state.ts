// =============================================================================
// Guide State Composable — Manages measurement guide lines
// =============================================================================

import { ref } from 'vue'
import type { Guide } from '../types'

export function useGuideState() {
  const guides = ref<Guide[]>([])
  let guideIdCounter = 0

  function addGuide(orientation: 'vertical' | 'horizontal', position: number): Guide {
    const guide: Guide = {
      id: `guide-${++guideIdCounter}`,
      orientation,
      position: Math.round(position),
    }
    guides.value = [...guides.value, guide]
    return guide
  }

  function updateGuidePosition(id: string, position: number): void {
    guides.value = guides.value.map(g =>
      g.id === id ? { ...g, position: Math.round(position) } : g,
    )
  }

  function removeGuide(id: string): void {
    guides.value = guides.value.filter(g => g.id !== id)
  }

  function clearGuides(): void {
    guides.value = []
  }

  return {
    guides,
    addGuide,
    updateGuidePosition,
    removeGuide,
    clearGuides,
  }
}
