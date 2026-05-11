<script setup lang="ts">
// =============================================================================
// HandoffSpecComplexPropRow — collapsible row for non-primitive prop values.
//
// Matches the dev-tools convention: a compact summary chip (Array(N) /
// Object{N keys}) at rest, indented pretty-printed JSON when expanded. Used
// only by HandoffSpecCard for component-prop rows whose value is an array
// or plain object. Primitive prop values render via the standard HandoffSpecRow.
// =============================================================================

import { ref, computed, watch } from 'vue'

const props = defineProps<{
  label: string
  value: unknown
}>()

defineEmits<{
  copy: [payload: { label: string; value: string }]
}>()

const expanded = ref(false)

// When the underlying element selection changes (HandoffSpecCard receives a
// new context), Vue reuses this component instance and `expanded` would
// otherwise leak across elements. Reset on every value change.
watch(() => props.value, () => { expanded.value = false })

const summary = computed(() => {
  const v = props.value
  if (Array.isArray(v)) return `Array(${v.length})`
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as Record<string, unknown>)
    return `Object {${keys.length} ${keys.length === 1 ? 'key' : 'keys'}}`
  }
  return String(v)
})

const prettyJson = computed(() => {
  try {
    return JSON.stringify(
      props.value,
      (_key, value) => {
        if (typeof value === 'function') return '(function)'
        if (typeof value === 'symbol') return value.toString()
        if (typeof value === 'bigint') return `${value.toString()}n`
        return value
      },
      2,
    ) ?? String(props.value)
  } catch {
    return String(props.value)
  }
})
</script>

<template>
  <div class="complex-row" :class="{ 'complex-row-open': expanded }">
    <button
      class="complex-row-header"
      type="button"
      :aria-expanded="expanded"
      @click.stop="expanded = !expanded"
    >
      <span class="complex-label">{{ label }}</span>
      <svg
        class="complex-caret"
        :class="{ 'complex-caret-open': expanded }"
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
      >
        <path d="M3.5 2L6.5 5L3.5 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="complex-summary">{{ summary }}</span>
    </button>

    <pre v-if="expanded" class="complex-json"><code>{{ prettyJson }}</code></pre>
  </div>
</template>

<style scoped>
.complex-row {
  display: flex;
  flex-direction: column;
  border-radius: 4px;
  transition: background var(--ag-duration-fast) ease;
}

.complex-row-open {
  background: rgb(255 255 255 / 0.03);
}

[data-agentation-theme="light"] .complex-row-open {
  background: rgb(0 0 0 / 0.025);
}

.complex-row-header {
  display: grid;
  grid-template-columns: 96px 14px 1fr;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding-inline: 2px;
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 4px;
  transition: background var(--ag-duration-fast) ease;
}

.complex-row-header:hover {
  background: rgb(255 255 255 / 0.04);
}

[data-agentation-theme="light"] .complex-row-header:hover {
  background: rgb(0 0 0 / 0.035);
}

.complex-label {
  font-size: 11px;
  line-height: 16px;
  letter-spacing: -0.0094em;
  text-align: right;
  color: rgb(255 255 255 / 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme="light"] .complex-label {
  color: rgb(0 0 0 / 0.5);
}

.complex-caret {
  color: rgb(255 255 255 / 0.55);
  transition: transform var(--ag-duration-fast) ease;
}

.complex-caret-open {
  transform: rotate(90deg);
}

[data-agentation-theme="light"] .complex-caret {
  color: rgb(0 0 0 / 0.55);
}

.complex-summary {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  color: rgb(255 255 255 / 0.78);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

[data-agentation-theme="light"] .complex-summary {
  color: rgb(0 0 0 / 0.72);
}

.complex-json {
  margin: 4px 0 6px;
  padding: 8px 10px;
  background: rgb(0 0 0 / 0.25);
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.5;
  color: rgb(255 255 255 / 0.82);
  max-height: 240px;
  overflow: auto;
  white-space: pre;
  word-break: normal;
}

[data-agentation-theme="light"] .complex-json {
  background: rgb(0 0 0 / 0.04);
  color: rgb(0 0 0 / 0.78);
}

.complex-json::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.complex-json::-webkit-scrollbar-thumb {
  background: rgb(255 255 255 / 0.15);
  border-radius: 3px;
}

[data-agentation-theme="light"] .complex-json::-webkit-scrollbar-thumb {
  background: rgb(0 0 0 / 0.15);
}
</style>
