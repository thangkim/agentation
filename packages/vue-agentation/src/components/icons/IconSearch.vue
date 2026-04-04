<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle
      cx="10.5"
      cy="10.5"
      r="6.25"
      stroke="currentColor"
      stroke-width="1.5"
    />
    <path
      d="M15.25 15.25L19.25 19.25"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
    />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 16 });
</script>
