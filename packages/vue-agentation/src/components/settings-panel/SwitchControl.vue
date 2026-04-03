<script setup lang="ts">
// =============================================================================
// SwitchControl — toggle switch wrapping a hidden checkbox input
// =============================================================================

import styles from '../../styles/switch.module.scss'

defineProps<{
  checked: boolean
  disabled?: boolean
  id?: string
}>()

const emit = defineEmits<{
  change: [checked: boolean]
}>()
</script>

<template>
  <div :class="styles.switchContainer">
    <input
      :id="id"
      type="checkbox"
      :class="styles.switchInput"
      :checked="checked"
      :disabled="disabled"
      @change="(e) => emit('change', (e.target as HTMLInputElement).checked)"
    />
    <span :class="styles.switchThumb" />
  </div>
</template>
