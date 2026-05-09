<template>
  <div :class="['switch-container', className]">
    <input
      v-if="checked !== undefined"
      :id="id"
      type="checkbox"
      class="switch-input"
      :checked="checked"
      :disabled="disabled"
      @change="(e) => emit('change', (e.target as HTMLInputElement).checked)"
    />
    <input
      v-else
      v-bind="$attrs"
      class="switch-input"
      type="checkbox"
    />
    <div class="switch-thumb" />
  </div>
</template>

<script setup lang="ts">
// Supports two usage modes:
// 1. Controlled (settings-panel): :checked + :disabled + @change="fn"
// 2. Bare ($attrs pass-through): native input attrs via v-bind="$attrs"
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{
  checked?: boolean
  disabled?: boolean
  id?: string
  className?: string
}>(), { className: '' })

const emit = defineEmits<{
  change: [checked: boolean]
}>()
</script>

<style scoped>
.switch-container {
  display: flex;
  align-items: center;
  position: relative;
  padding: 2px;
  width: var(--ag-space-6);
  height: var(--ag-space-4);
  border-radius: var(--ag-space-2);
  background-color: #cdcdcd;
  transition:
    background-color var(--ag-duration-fast),
    opacity var(--ag-duration-fast);

  [data-agentation-theme="dark"] & {
    background-color: #484848;
  }

  &:has(.switch-input:checked) {
    background-color: var(--agentation-color-blue);
  }

  &:has(.switch-input:disabled) {
    opacity: 0.3;
  }
}

.switch-input {
  position: absolute;
  z-index: 1;
  inset: 0;
  border-radius: inherit;
  opacity: 0;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
  }
}

.switch-thumb {
  border-radius: 50%;
  width: var(--ag-space-3);
  height: var(--ag-space-3);
  background-color: #fff;
  transition: transform var(--ag-duration-fast);

  .switch-container:has(.switch-input:checked) & {
    transform: translateX(8px);
  }
}
</style>
