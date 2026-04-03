<template>
  <div :class="[styles.checkboxContainer, className]">
    <input
      v-bind="$attrs"
      :class="styles.checkboxInput"
      type="checkbox"
    />
    <svg
      :class="styles.checkboxCheck"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
    >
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
</template>

<script setup lang="ts">
import styles from "../styles/checkbox.module.scss";

// Pass native input attributes (checked, disabled, onChange, etc.) via $attrs
defineOptions({ inheritAttrs: false });

withDefaults(defineProps<{ className?: string }>(), { className: "" });
</script>
