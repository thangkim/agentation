<script setup lang="ts">
// =============================================================================
// ToggleControl — On/Off toggle using SegmentedControl (1:1 port from Dialkit Toggle.tsx)
// =============================================================================

import { computed } from 'vue'
import SegmentedControl from './SegmentedControl.vue'

const props = defineProps<{
  label: string
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const options = [
  { value: 'off' as const, label: 'Off' },
  { value: 'on' as const, label: 'On' },
]

const internalValue = computed({
  get: () => props.modelValue ? 'on' : 'off',
  set: (val: 'on' | 'off') => emit('update:modelValue', val === 'on'),
})
</script>

<template>
  <div class="labeled-control">
    <span class="labeled-control-label">{{ label }}</span>
    <SegmentedControl
      v-model="internalValue"
      :options="options"
    />
  </div>
</template>

<style scoped>
.labeled-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: var(--cp-row-height);
  padding: 2px 10px 2px 12px;
  background: var(--cp-surface);
  border-radius: var(--cp-radius);
}

.labeled-control-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-label);
  flex-shrink: 0;
  line-height: 17px;
}
</style>
