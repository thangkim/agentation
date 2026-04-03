<template>
  <div :class="[styles.switchContainer, className]">
    <input
      v-bind="$attrs"
      :class="styles.switchInput"
      type="checkbox"
    />
    <div :class="styles.switchThumb" />
  </div>
</template>

<script setup lang="ts">
import styles from "../styles/switch.module.scss";

// Pass native input attributes (checked, disabled, onChange, etc.) via $attrs
defineOptions({ inheritAttrs: false });

withDefaults(defineProps<{ className?: string }>(), { className: "" });
</script>
