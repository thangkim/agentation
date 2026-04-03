// =============================================================================
// Extension API — Inspector plugins + Mode state machine
// =============================================================================

import type { Component } from 'vue'
import type { VueComponentInfo } from './utils/vue-detection'

// [RT-9] Mode state machine — single enum replaces independent boolean flags
export type AgentationMode = 'idle' | 'annotate' | 'design' | 'draw' | 'rearrange' | 'settings'

export const AGENTATION_MODES: AgentationMode[] = [
  'idle', 'annotate', 'design', 'draw', 'rearrange', 'settings',
]

// Inspector plugin interface for Phase 3 control panel
export interface AgentationInspector {
  id: string
  label: string
  icon?: Component
  /** Called when element is selected — return true to claim it */
  canInspect: (element: HTMLElement, componentInfo?: VueComponentInfo) => boolean
  /** Return structured data about the element for the control panel */
  inspect: (element: HTMLElement) => InspectorResult
}

export interface InspectorResult {
  /** Display name for the inspected element */
  name: string
  /** Component type if detected */
  componentType?: string
  /** Editable properties */
  properties?: InspectorProperty[]
  /** Computed/read-only info */
  metadata?: Record<string, string>
}

export interface InspectorProperty {
  key: string
  label: string
  value: unknown
  type: 'string' | 'number' | 'boolean' | 'select' | 'color'
  options?: { label: string; value: unknown }[]
  onChange?: (newValue: unknown) => void
}
