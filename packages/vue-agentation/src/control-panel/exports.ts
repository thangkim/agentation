// =============================================================================
// Control Panel (inspect panel) — Exports
// =============================================================================

// Main components (use ControlPanelMain to avoid Nuxt auto-import conflict)
export { default as ControlPanelMain } from './panel.vue'
export { default as CssPropertyEditor } from './CssPropertyEditor.vue'

// Controls (Dialkit ports)
export { default as SliderControl } from './controls/SliderControl.vue'
export { default as ColorControl } from './controls/ColorControl.vue'
export { default as SelectControl } from './controls/SelectControl.vue'
export { default as TextControl } from './controls/TextControl.vue'
export { default as ToggleControl } from './controls/ToggleControl.vue'
export { default as SegmentedControl } from './controls/SegmentedControl.vue'
export { default as PropertyGroup } from './controls/PropertyGroup.vue'

// Composables
export { useControlPanelStore, getControlPanelStore } from './composables/use-control-panel-store'
export { useCssInspection } from './composables/use-css-inspection'
export { useCssManipulation } from './composables/use-css-manipulation'
export { useChangeTracker } from './composables/use-change-tracker'
export { useCodeGenerator } from './composables/use-code-generator'

// Icons
export { default as PanelIcon } from './PanelIcon.vue'
export { PANEL_ICONS, type PanelIconName } from './icons'

// Inspectors
export { createCssInspector, getCssInspector } from './inspectors/css-inspector'

// Types
export type * from './types'

// Design system — the token vocabulary the panel offers
export { registerDesignSystem, resetDesignSystem, getDesignSystem } from './inspectors/design-system'
export type { DesignSystem } from './inspectors/design-system'
