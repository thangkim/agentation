<script setup lang="ts">
// =============================================================================
// FloatingMenuItem — shared row chrome for FloatingAnchoredMenu consumers.
//
// Owns the consistent visuals: padding, gap, focus highlight, theme overrides,
// `role="option"` + aria. Content goes in the default slot — callers wire up
// their own per-row markup.
//
// Optional `divider` adds a hairline border-top/bottom for "add all" /
// "custom property" style separator rows.
// =============================================================================

defineProps<{
  focused?: boolean
  selected?: boolean
  disabled?: boolean
  /** Optional separator line above or below this row. */
  divider?: 'top' | 'bottom'
}>()
</script>

<template>
  <li
    role="option"
    :aria-selected="selected || focused"
    :aria-disabled="disabled || undefined"
    class="floating-menu-item"
    :class="{
      'is-focused': focused,
      'is-selected': selected,
      'is-disabled': disabled,
      'has-divider-top': divider === 'top',
      'has-divider-bottom': divider === 'bottom',
    }"
    @mousedown.prevent
  >
    <slot />
  </li>
</template>

<style scoped>
.floating-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--ag-radius-md, 6px);
  cursor: pointer;
  transition: background var(--ag-duration-fast, 150ms) ease;
  user-select: none;
  font-size: 12px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.88);
}

.floating-menu-item.is-focused {
  background: rgb(255 255 255 / 0.08);
}

.floating-menu-item.is-disabled {
  opacity: 0.5;
  cursor: default;
}

.floating-menu-item.has-divider-top {
  margin-top: 2px;
  border-top: 1px solid rgb(255 255 255 / 0.07);
  padding-top: 8px;
}

.floating-menu-item.has-divider-bottom {
  margin-bottom: 2px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
  padding-bottom: 8px;
}

[data-agentation-theme='light'] .floating-menu-item {
  color: rgb(0 0 0 / 0.85);
}

[data-agentation-theme='light'] .floating-menu-item.is-focused {
  background: rgb(0 0 0 / 0.05);
}

[data-agentation-theme='light'] .floating-menu-item.has-divider-top,
[data-agentation-theme='light'] .floating-menu-item.has-divider-bottom {
  border-color: rgb(0 0 0 / 0.07);
}
</style>
