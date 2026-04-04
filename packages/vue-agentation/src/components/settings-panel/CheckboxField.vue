<script setup lang="ts">
// =============================================================================
// CheckboxField — labeled checkbox with optional tooltip
// =============================================================================

defineOptions({ inheritAttrs: false })

import { useId } from 'vue'
import styles from '../../styles/checkbox.module.scss'
import HelpTooltip from './HelpTooltip.vue'

defineProps<{
  label: string
  checked?: boolean
  tooltip?: string
}>()

const emit = defineEmits<{
  change: [checked: boolean]
}>()

const id = useId()
</script>

<template>
  <div :class="styles.checkboxFieldRow" v-bind="$attrs">
    <!-- Checkbox widget: hidden input + animated checkmark SVG -->
    <div :class="styles.checkboxContainer">
      <input
        :id="id"
        type="checkbox"
        :class="styles.checkboxInput"
        :checked="checked"
        @change="(e) => emit('change', (e.target as HTMLInputElement).checked)"
      />
      <svg :class="styles.checkboxCheck" width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          :class="styles.checkboxCheckPath"
          d="M3.94 7L6.13 9.19L10.5 4.81"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
    <label :class="styles.checkboxLabel" :for="id">{{ label }}</label>
    <HelpTooltip v-if="tooltip" :content="tooltip" />
  </div>
</template>
