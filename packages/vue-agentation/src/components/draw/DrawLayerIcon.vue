<script setup lang="ts">
// =============================================================================
// DrawLayerIcon — inline stroke icons for the layers panel (16px, currentColor)
// =============================================================================

export type DrawLayerIconName =
  | 'grip' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'text' | 'image'
  | 'eye' | 'eye-off' | 'lock' | 'unlock'

defineProps<{ name: DrawLayerIconName }>()
</script>

<template>
  <svg
    class="draw-layer-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'grip'">
      <circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none" />
    </template>
    <rect v-else-if="name === 'rect'" x="4" y="6" width="16" height="12" rx="1.5" />
    <ellipse v-else-if="name === 'ellipse'" cx="12" cy="12" rx="8" ry="6" />
    <path v-else-if="name === 'line'" d="M5 19L19 5" />
    <template v-else-if="name === 'arrow'">
      <path d="M5 19L19 5" />
      <path d="M10 5h9v9" />
    </template>
    <path v-else-if="name === 'pen'" d="M4 17c2.5-6 5-8 7-6s-1 6 2 6 4.5-5 7-9" />
    <template v-else-if="name === 'text'">
      <path d="M5 6h14" />
      <path d="M12 6v13" />
    </template>
    <template v-else-if="name === 'image'">
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="M20.5 16l-5-5-8.5 8" />
    </template>
    <template v-else-if="name === 'eye'">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </template>
    <template v-else-if="name === 'eye-off'">
      <path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4" />
      <path d="M6.6 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.8 0 3.3-.6 4.6-1.4" />
      <path d="M10 10a2.75 2.75 0 0 0 4 4" />
      <path d="M3 3l18 18" />
    </template>
    <template v-else-if="name === 'lock'">
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </template>
    <template v-else-if="name === 'unlock'">
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 7.75-1.4" />
    </template>
  </svg>
</template>

<style scoped>
.draw-layer-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
</style>
