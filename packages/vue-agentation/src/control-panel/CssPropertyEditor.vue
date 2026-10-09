<script setup lang="ts">
// =============================================================================
// CssPropertyEditor — Groups of CSS properties with Dialkit controls
// Maintains reactive state for live CSS editing
// =============================================================================

import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import AgentationTooltip from '../components/AgentationTooltip.vue'
import PanelIcon from './PanelIcon.vue'
import type { PanelIconName } from './icons'
import SliderControl from './controls/SliderControl.vue'
import TokenControl from './controls/TokenControl.vue'
import ColorControl from './controls/ColorControl.vue'
import SelectControl from './controls/SelectControl.vue'
import TextControl from './controls/TextControl.vue'
import { useCssInspection } from './composables/use-css-inspection'
import { useCssManipulation } from './composables/use-css-manipulation'
import { useInspectPanel } from '../composables/use-inspect-panel'
import { classifyElement } from './inspectors/element-classifier'
import { findEditableTextNode } from './inspectors/find-editable-text-node'
import { getTokenSpec, findMatchingToken, describeToken } from './inspectors/hds-tokens'
import type { CssPropertyGroup, CssProperty, ElementCategory } from './types'

const props = defineProps<{
  element: HTMLElement
}>()

const emit = defineEmits<{
  'change': [property: string, value: string]
}>()

const inspection = useCssInspection()
const manipulation = useCssManipulation()
const inspectPanel = useInspectPanel()

// Reactive overrides for property values (tracks user changes)
const valueOverrides = ref<Map<string, string>>(new Map())

// Bumped after every edit so computed values re-read the element's styles
const revision = ref(0)
// Re-keys the controls when the element changes, so each control re-derives its mode
const elementKey = ref(0)

// Cached element category — single classification per element change
const elementCategory = computed<ElementCategory>(() =>
  props.element ? classifyElement(props.element) : 'unknown'
)

// Re-inspect when element changes, clear overrides
watch(() => props.element, () => {
  valueOverrides.value = new Map()
  elementKey.value++
}, { immediate: true })

// Text content for any element with a discoverable text node
const editableTextNode = computed(() =>
  props.element ? findEditableTextNode(props.element) : null,
)

const textContentValue = computed(() => {
  const node = editableTextNode.value
  if (!node?.nodeValue?.trim()) return null
  return valueOverrides.value.get('textContent') ?? node.nodeValue.trim()
})

// Get grouped properties for the element.
// If custom properties are registered via useInspectPanel, show ONLY those.
// Otherwise fall back to auto-detected CSS properties.
const propertyGroups = computed<CssPropertyGroup[]>(() => {
  if (!props.element) return []

  const customProps = inspectPanel.getCustomProperties(props.element)

  // Custom properties registered — show only those, skip auto-detection
  if (customProps.length > 0) {
    return [{
      name: 'custom',
      label: 'Controls',
      properties: customProps.map(cp => {
        const override = valueOverrides.value.get(cp.name)
        return {
          name: cp.name,
          label: cp.label,
          value: override ?? cp.value,
          type: cp.type === 'toggle' || cp.type === 'segmented' ? 'select' as const : cp.type as CssProperty['type'],
          min: cp.min,
          max: cp.max,
          step: cp.step,
          unit: cp.unit,
          options: cp.type === 'toggle'
            ? ['true', 'false']
            : cp.type === 'segmented' && cp.options
              ? cp.options.map(o => o.value)
              : cp.options?.map(o => o.value),
        }
      }),
    }]
  }

  // No custom registrations — use auto-detected CSS properties with relevance filtering
  void revision.value
  const groups = inspection.inspectElement(props.element, elementCategory.value)
  const bgTypeOverride = valueOverrides.value.get('background-type')

  return groups.map(group => {
    let props = group.properties.map(prop => {
      const override = valueOverrides.value.get(prop.name)
      return override !== undefined
        ? { ...prop, value: override }
        : prop
    })

    // When background-type is overridden, ensure matching sub-controls exist
    if (bgTypeOverride && group.name === 'background') {
      const hasColorProp = props.some(p => p.name === 'background-color')
      const hasImageProp = props.some(p => p.name === 'background-image')

      if (bgTypeOverride === 'solid') {
        // Remove image prop if present, ensure color prop exists
        props = props.filter(p => p.name !== 'background-image')
        if (!hasColorProp) {
          const typeIdx = props.findIndex(p => p.name === 'background-type')
          const colorProp: CssProperty = {
            name: 'background-color',
            label: 'Color',
            value: valueOverrides.value.get('background-color') || '#ffffff',
            type: 'color',
          }
          props.splice(typeIdx + 1, 0, colorProp)
        }
      } else if (bgTypeOverride === 'gradient' || bgTypeOverride === 'image') {
        // Remove color prop if present, ensure image prop exists
        props = props.filter(p => p.name !== 'background-color')
        if (!hasImageProp) {
          const typeIdx = props.findIndex(p => p.name === 'background-type')
          const imageProp: CssProperty = {
            name: 'background-image',
            label: bgTypeOverride === 'gradient' ? 'Gradient' : 'Image',
            value: valueOverrides.value.get('background-image') || '',
            type: 'text',
          }
          props.splice(typeIdx + 1, 0, imageProp)
        }
      } else if (bgTypeOverride === 'none') {
        // Remove both sub-controls
        props = props.filter(p => p.name !== 'background-color' && p.name !== 'background-image')
      }
    }

    // HDS text style — one token sets size, line height and weight together
    if (group.name === 'typography') {
      props.unshift({ name: 'text-style', label: 'Text style', value: '', type: 'select' })
    }

    return { ...group, properties: props }
  })
})

// -----------------------------------------------------------------------------
// Tabs — one per property group, icon only
// -----------------------------------------------------------------------------

const TABS: { name: string; label: string; icon: PanelIconName }[] = [
  { name: 'layout', label: 'Layout', icon: 'arrange-grid' },
  { name: 'spacing', label: 'Spacing', icon: 'maximize' },
  { name: 'background', label: 'Background', icon: 'palette' },
  { name: 'border', label: 'Border', icon: 'table-outer-border' },
  { name: 'typography', label: 'Typography', icon: 'text-t' },
  { name: 'effects', label: 'Effects', icon: 'pencil-sparkle' },
]

// Tab the user picked last; shared state, so it survives element changes and remounts.
const rememberedTab = inspection.rememberedTab


// Registered custom controls replace the auto-detected groups — no tabs then
const isCustomRegistration = computed(() => propertyGroups.value.some(g => g.name === 'custom'))

// Typography is hidden for elements with no text to style
const hasText = computed(() =>
  elementCategory.value === 'text' || !!props.element?.textContent?.trim(),
)

const visibleTabs = computed(() =>
  TABS.filter(tab =>
    propertyGroups.value.some(g => g.name === tab.name)
    && (tab.name !== 'typography' || hasText.value),
  ),
)

const defaultTab = computed(() => {
  const preferred = elementCategory.value === 'text' || elementCategory.value === 'interactive'
    ? 'typography'
    : 'layout'
  return visibleTabs.value.find(t => t.name === preferred)?.name ?? visibleTabs.value[0]?.name ?? null
})

const activeTab = computed(() => {
  const remembered = rememberedTab.value
  if (remembered && visibleTabs.value.some(t => t.name === remembered)) return remembered
  return defaultTab.value
})

// Groups rendered as panels — all panels stay mounted and share one grid cell,
// so the panel height is the tallest tab's and doesn't jump between tabs.
const panelGroups = computed(() =>
  isCustomRegistration.value
    ? propertyGroups.value
    : visibleTabs.value.map(tab => propertyGroups.value.find(g => g.name === tab.name)!),
)

// -----------------------------------------------------------------------------
// HDS tokens
// -----------------------------------------------------------------------------

const tokenState = computed(() => {
  const state = new Map<string, { current: string | null; options: { value: string; label: string; hint: string }[] }>()
  if (!props.element || isCustomRegistration.value) return state
  void revision.value
  for (const group of propertyGroups.value) {
    for (const prop of group.properties) {
      const spec = getTokenSpec(prop.name)
      if (!spec) continue
      const override = valueOverrides.value.get(`token:${prop.name}`)
      state.set(prop.name, {
        current: override !== undefined ? (override || null) : findMatchingToken(props.element, spec),
        options: spec.tokens.map(token => ({ value: token, label: token, hint: describeToken(token, spec) })),
      })
    }
  }
  return state
})

function customKind(prop: CssProperty): 'slider' | 'color' | 'text' | 'none' {
  if (prop.name === 'text-style') return 'none'
  if (prop.type === 'slider' || prop.type === 'color') return prop.type
  return 'text'
}

function handleToken(prop: CssProperty, className: string) {
  const spec = getTokenSpec(prop.name)
  if (!spec) return
  const oldLabel = tokenState.value.get(prop.name)?.current ?? prop.value
  const inline = manipulation.applyToken(prop.name, className, spec, oldLabel)
  if (!inline) return
  const next = new Map(valueOverrides.value)
  next.set(`token:${prop.name}`, className)
  for (const cssProp of spec.cssProps) next.delete(cssProp)
  valueOverrides.value = next
  revision.value++
  emit('change', prop.name, className)
}

function handleCustom(prop: CssProperty, value: number | string) {
  valueOverrides.value.set(`token:${prop.name}`, '')
  if (prop.type === 'slider') {
    handleChange(prop.name, value + (prop.unit || getUnit(prop.value)))
  } else {
    handleChange(prop.name, value)
  }
}

// Default values for background types
const BACKGROUND_TYPE_DEFAULTS: Record<string, { color: string; image: string }> = {
  none: { color: 'transparent', image: 'none' },
  solid: { color: '#ffffff', image: 'none' },
  gradient: { color: 'transparent', image: 'linear-gradient(135deg, #667eea, #764ba2)' },
  image: { color: 'transparent', image: 'url()' },
}

// Handle property value changes
function handleChange(propName: string, value: string | number) {
  const strValue = String(value)

  // Special handling for background-type selector
  if (propName === 'background-type') {
    const defaults = BACKGROUND_TYPE_DEFAULTS[strValue]
    if (defaults) {
      // Apply both background-color and background-image
      valueOverrides.value.set('background-type', strValue)
      valueOverrides.value.set('background-color', defaults.color)
      valueOverrides.value.set('background-image', defaults.image)
      valueOverrides.value = new Map(valueOverrides.value)
      manipulation.applyStyle('background-color', defaults.color)
      manipulation.applyStyle('background-image', defaults.image)
      emit('change', 'background-color', defaults.color)
      emit('change', 'background-image', defaults.image)
      return
    }
  }

  // Special handling for blur -> filter: blur(Xpx)
  if (propName === 'blur') {
    const filterValue = `blur(${strValue})`
    valueOverrides.value.set(propName, strValue)
    valueOverrides.value = new Map(valueOverrides.value)
    manipulation.applyStyle('filter', filterValue)
    emit('change', 'filter', filterValue)
    return
  }

  // Update reactive override so UI reflects change immediately
  valueOverrides.value.set(propName, strValue)
  valueOverrides.value = new Map(valueOverrides.value) // Trigger reactivity
  manipulation.applyStyle(propName, strValue)
  revision.value++
  emit('change', propName, strValue)
}

// Handle text content changes — writes directly to the discovered text node
function handleTextContentChange(value: string) {
  valueOverrides.value.set('textContent', value)
  valueOverrides.value = new Map(valueOverrides.value)
  manipulation.applyTextContent(value)
  emit('change', 'textContent', value)
}

// -----------------------------------------------------------------------------
// Panel shortcuts — 1-6 switch tabs, T focuses the Text field — while the
// editor is open
// -----------------------------------------------------------------------------

const textContentControlRef = ref<InstanceType<typeof TextControl> | null>(null)

function handlePanelShortcut(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
  if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return

  if ((e.key === 't' || e.key === 'T') && textContentValue.value !== null) {
    e.preventDefault()
    textContentControlRef.value?.focus()
    return
  }

  if (isCustomRegistration.value) return
  const index = Number(e.key) - 1
  if (!Number.isInteger(index) || index < 0 || index >= visibleTabs.value.length) return
  e.preventDefault()
  rememberedTab.value = visibleTabs.value[index].name
}

onMounted(() => document.addEventListener('keydown', handlePanelShortcut))
onUnmounted(() => document.removeEventListener('keydown', handlePanelShortcut))

// Parse numeric value from CSS string for slider
function parseNumericValue(value: string): number {
  const match = value.match(/^(-?[\d.]+)/)
  return match ? parseFloat(match[1]) : 0
}

// Get unit from CSS value
function getUnit(value: string): string {
  const match = value.match(/(-?[\d.]+)(px|em|rem|%|vh|vw|deg)?$/)
  return match?.[2] || ''
}
</script>

<template>
  <div class="css-property-editor">
    <!-- Text content — above the tabs, visible on every tab -->
    <TextControl
      v-if="textContentValue !== null"
      ref="textContentControlRef"
      label="Text"
      multiline
      :model-value="textContentValue"
      @update:model-value="handleTextContentChange"
    />

    <div v-if="!isCustomRegistration && visibleTabs.length > 0" class="tab-bar" role="tablist" aria-label="Property groups">
      <AgentationTooltip
        v-for="tab in visibleTabs"
        :key="tab.name"
        class="tab-tooltip"
        :content="tab.label"
        placement="top"
        :delay="200"
        compact
      >
        <button
          type="button"
          role="tab"
          class="tab-button"
          :aria-label="tab.label"
          :aria-selected="tab.name === activeTab"
          :data-active="tab.name === activeTab"
          @click="rememberedTab = tab.name"
        >
          <PanelIcon :name="tab.icon" />
        </button>
      </AgentationTooltip>
    </div>

    <div v-if="panelGroups.length > 0" :key="elementKey" class="tab-panels">
      <div
        v-for="group in panelGroups"
        :key="group.name"
        role="tabpanel"
        :aria-label="group.label"
        :class="['tab-panel', { 'is-active': isCustomRegistration || group.name === activeTab }]"
      >
        <template v-for="prop in group.properties" :key="prop.name">
          <!-- HDS token dropdown, with a Custom option for raw values -->
          <TokenControl
            v-if="tokenState.has(prop.name)"
            :label="prop.label"
            :current-token="tokenState.get(prop.name)!.current"
            :tokens="tokenState.get(prop.name)!.options"
            :custom="customKind(prop)"
            :numeric-value="parseNumericValue(prop.value)"
            :raw-value="prop.value"
            :min="prop.min ?? 0"
            :max="prop.max ?? 100"
            :step="prop.step ?? 1"
            :unit="prop.unit || getUnit(prop.value)"
            @token="handleToken(prop, $event)"
            @custom="handleCustom(prop, $event)"
          />

          <!-- Slider for numeric values -->
          <SliderControl
            v-else-if="prop.type === 'slider'"
            :label="prop.label"
            :model-value="parseNumericValue(prop.value)"
            :min="prop.min ?? 0"
            :max="prop.max ?? 100"
            :step="prop.step ?? 1"
            :unit="prop.unit || getUnit(prop.value)"
            @update:model-value="handleChange(prop.name, $event + (prop.unit || getUnit(prop.value)))"
          />

          <!-- Color picker -->
          <ColorControl
            v-else-if="prop.type === 'color'"
            :label="prop.label"
            :model-value="prop.value"
            @update:model-value="handleChange(prop.name, $event)"
          />

          <!-- Select dropdown -->
          <SelectControl
            v-else-if="prop.type === 'select' && prop.options"
            :label="prop.label"
            :model-value="prop.value"
            :options="prop.options"
            @update:model-value="handleChange(prop.name, $event)"
          />

          <!-- Text input fallback -->
          <TextControl
            v-else
            :label="prop.label"
            :model-value="prop.value"
            @update:model-value="handleChange(prop.name, $event)"
          />
        </template>
      </div>
    </div>

    <div v-if="propertyGroups.length === 0 && textContentValue === null" class="no-properties">
      No editable properties found
    </div>
  </div>
</template>

<style scoped>
.css-property-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.tab-bar {
  display: flex;
  gap: 2px;
  padding: 2px;
  flex-shrink: 0;
  background: var(--cp-surface);
  border-radius: var(--cp-radius);
}

/* AgentationTooltip wraps each tab in a span — the span takes the flex share */
.tab-tooltip {
  display: flex;
  flex: 1;
  min-width: 0;
}

.tab-button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: var(--cp-row-height);
  padding: 0;
  color: var(--cp-text-label);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;

  &:hover {
    color: var(--cp-text-primary);
    background: var(--cp-surface-hover);
  }

  &[data-active="true"] {
    color: var(--cp-text-root);
    background: var(--cp-surface-active);
  }
}

/* All panels share one grid cell: the container takes the tallest panel's
   height, so switching tabs never resizes the panel. Inactive panels are
   hidden with visibility (still measured, not focusable). */
.tab-panels {
  display: grid;
  /* minmax(0, 1fr): without it the column grows to the widest row's content */
  grid-template-columns: minmax(0, 1fr);
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.tab-panel {
  grid-area: 1 / 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  visibility: hidden;

  &.is-active {
    visibility: visible;
  }
}

.no-properties {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  text-align: center;
  padding: 16px;
}
</style>
