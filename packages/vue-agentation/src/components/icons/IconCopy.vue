<template>
  <svg :width="size" :height="size" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M10.6667 5.33333H12.6667C13.403 5.33333 14 5.93029 14 6.66667V12.6667C14 13.403 13.403 14 12.6667 14H6.66667C5.93029 14 5.33333 13.403 5.33333 12.6667V10.6667M3.33333 10.6667H5.33333C6.06971 10.6667 6.66667 10.0697 6.66667 9.33333V3.33333C6.66667 2.59695 6.06971 2 5.33333 2H3.33333C2.59695 2 2 2.59695 2 3.33333V9.33333C2 10.0697 2.59695 10.6667 3.33333 10.6667Z"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M10.6667 5.33333V3.33333C10.6667 2.59695 10.0697 2 9.33333 2H7.33333"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 16 });
</script>
