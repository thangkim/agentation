// =============================================================================
// Control Panel Types — Shared interfaces for controls and editors
// =============================================================================

export interface SliderProps {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
}

export interface ColorControlProps {
  label: string
  value: string
}

export interface TextControlProps {
  label: string
  value: string
  placeholder?: string
}

export interface ToggleProps {
  label: string
  checked: boolean
}

export interface SelectOption {
  value: string
  label: string
}

export interface SelectControlProps {
  label: string
  value: string
  options: (string | SelectOption)[]
}

export interface PropertyGroupProps {
  title: string
  defaultOpen?: boolean
  isRoot?: boolean
  inline?: boolean
}

// Element classification for context-aware controls
export type ElementCategory = 'text' | 'layout' | 'media' | 'interactive' | 'unknown'

// Result of CSS inspection with element category for caching
export interface CssInspectionResult {
  groups: CssPropertyGroup[]
  category: ElementCategory
}

// CSS property groupings for editor
export interface CssPropertyGroup {
  name: string
  label: string
  properties: CssProperty[]
  relevance?: 'primary' | 'secondary'
}

export interface CssProperty {
  name: string
  label: string
  value: string
  type: 'slider' | 'color' | 'select' | 'text'
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: string[]
}

// Change tracking for undo/redo
export interface Change {
  elementPath: string
  property: string
  oldValue: string
  newValue: string
  timestamp: number
  /** Set when the change picked a design-system token (a class, or a `var(--x)` reference) instead of editing a raw value */
  token?: TokenChange
}

export interface TokenChange {
  added: string
  removed: string[]
  /** Inline values the token pins (so the token wins over conflicting classes) */
  inline: Record<string, string>
  /** Inline values those properties had before the swap ('' = none) */
  previousInline: Record<string, string>
  /** The token is not a class (a CSS variable or a value text style): only the inline values change. */
  inlineOnly?: boolean
}

export interface UndoEntry {
  changes: Change[]
  timestamp: number
}

// Code generation output
export interface GeneratedCode {
  vue: string
  aiInstruction: string
}
