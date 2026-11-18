<script setup lang="ts">
// =============================================================================
// PropertyField — one row of the inspect panel, rendered from a FieldSpec.
// Token properties keep the design system's token dropdown with its Custom escape hatch,
// even when the element's document has no tokens for them (the dropdown says why).
// =============================================================================

import { computed, inject } from 'vue'
import { EDITOR_CONTEXT, type FieldSpec } from '../editor-context'
import TokenControl from './TokenControl.vue'
import ValueField from './ValueField.vue'
import SelectControl from './SelectControl.vue'
import ColorControl from './ColorControl.vue'

const props = defineProps<{ spec: FieldSpec }>()

const ctx = inject(EDITOR_CONTEXT)!

const value = computed(() => ctx.read(props.spec.prop))
const edited = computed(() => ctx.edited(props.spec.prop))
const tokenInfo = computed(() => ctx.token(props.spec.prop))

// A computed value outside the list (e.g. cursor: zoom-in) still has to show
const selectOptions = computed(() => {
  const options = props.spec.options ?? []
  return value.value && !options.includes(value.value) ? [value.value, ...options] : options
})

// What the Custom mode of a token field edits
const customKind = computed<'slider' | 'color' | 'text' | 'none'>(() => {
  const { prop, kind } = props.spec
  if (prop === 'text-style') return 'none'
  if (kind === 'color') return 'color'
  return kind === 'number' ? 'slider' : 'text'
})

const NUMERIC = /^(-?[\d.]+)([a-z%]*)$/i
const numericValue = computed(() => parseFloat(value.value.match(NUMERIC)?.[1] ?? '0') || 0)
const unitOf = computed(() => props.spec.unit ?? value.value.match(NUMERIC)?.[2] ?? 'px')
</script>

<template>
  <TokenControl
    v-if="tokenInfo"
    :label="spec.label"
    :current-token="tokenInfo.current"
    :tokens="tokenInfo.options"
    :note="tokenInfo.note"
    :empty="tokenInfo.empty"
    :custom="customKind"
    :numeric-value="numericValue"
    :raw-value="value"
    :min="spec.min"
    :max="spec.max"
    :step="spec.step ?? 1"
    :unit="unitOf"
    :allow-none="spec.allowNone"
    :edited="edited"
    @token="ctx.applyToken(spec.prop, $event)"
    @custom="ctx.applyCustom(spec.prop, String($event))"
  />
  <ColorControl
    v-else-if="spec.kind === 'color'"
    :label="spec.label"
    :model-value="value"
    :allow-none="spec.allowNone"
    :edited="edited"
    @update:model-value="ctx.apply(spec.prop, $event)"
  />
  <SelectControl
    v-else-if="spec.kind === 'select'"
    :label="spec.label"
    :model-value="value"
    :options="selectOptions"
    :edited="edited"
    @update:model-value="ctx.apply(spec.prop, $event)"
  />
  <ValueField
    v-else
    :label="spec.label"
    :model-value="value"
    :kind="spec.kind === 'number' ? 'number' : 'text'"
    :unit="spec.unit ?? 'px'"
    :step="spec.step ?? 1"
    :min="spec.min"
    :max="spec.max"
    :edited="edited"
    @update:model-value="ctx.apply(spec.prop, $event)"
  />
</template>
