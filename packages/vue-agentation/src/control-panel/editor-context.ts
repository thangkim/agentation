// =============================================================================
// Editor context — what the inspect panel's fields read and write, provided by
// CssPropertyEditor so each field component stays free of element plumbing
// =============================================================================

import type { InjectionKey } from 'vue'

export interface TokenInfo {
  current: string | null
  options: { value: string; label: string; hint: string }[]
  /** Header line above the options saying where they come from (e.g. "From the page · anfra") */
  note?: string
  /** Why there are no options; set when `options` is empty */
  empty?: string
}

export interface EditorContext {
  /** Computed value of a property on the selected element (reactive to edits) */
  read: (prop: string) => string
  /** True when the element carries an inline value for any of these properties */
  edited: (...props: string[]) => boolean
  /**
   * Token choices for a property. Null only for properties that are not token
   * fields and have no tokens; a token field without tokens gets empty options
   * and the reason in `empty`.
   */
  token: (prop: string) => TokenInfo | null
  /** Apply a raw value */
  apply: (prop: string, value: string) => void
  /** Swap in an HDS token class */
  applyToken: (prop: string, className: string) => void
  /** Apply a raw value typed in a token field's Custom mode */
  applyCustom: (prop: string, value: string) => void
}

export const EDITOR_CONTEXT: InjectionKey<EditorContext> = Symbol('inspect-editor-context')

export interface FieldSpec {
  prop: string
  label: string
  kind: 'token' | 'number' | 'text' | 'select' | 'color'
  options?: string[]
  /** Unit appended to a bare number; '' for unitless values */
  unit?: string
  step?: number
  min?: number
  max?: number
  /** Color field that also accepts "none" */
  allowNone?: boolean
}
