<script setup lang="ts" generic="T extends string">
// =============================================================================
// PillToggle — compact segmented switch used in section headers and inside
// fields (Inline/Absolute, None/All/X & Y/Individual, Hug/Fixed/Fill)
// =============================================================================

defineProps<{
  options: { value: T; label: string }[]
  modelValue: T | null
  /** 'field' fills a full-width row; 'header' sits at the end of a section title */
  variant?: 'header' | 'field' | 'inline'
  ariaLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()
</script>

<template>
  <div class="pill-toggle" :class="`is-${variant ?? 'header'}`" role="group" :aria-label="ariaLabel">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="pill-option"
      :aria-pressed="modelValue === option.value"
      :data-active="modelValue === option.value"
      @click.stop="emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.pill-toggle {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  background: var(--cp-surface-hover);
  border-radius: 999px;
}

.pill-option {
  padding: 0 10px;
  height: 22px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  white-space: nowrap;
  background: transparent;
  border: none;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;

  &:hover {
    color: var(--cp-text-primary);
  }

  &[data-active="true"] {
    color: #fff;
    font-weight: 600;
    background: var(--cp-surface-active);
  }
}

/* Inside a field: square-cornered chips, no tray */
.is-inline {
  padding: 0;
  gap: 2px;
  background: transparent;
  border-radius: 0;

  & .pill-option {
    height: 20px;
    padding: 0 6px;
    font-size: 12px;
    border-radius: 4px;
  }

  & .pill-option[data-active="true"] {
    background: rgba(255, 244, 214, 0.14);
  }
}

/* Full-width row of equal options */
.is-field {
  display: flex;
  height: var(--cp-row-height);
  padding: 2px;
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);

  & .pill-option {
    flex: 1;
    height: auto;
    border-radius: 4px;
  }
}
</style>
