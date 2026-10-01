<script setup lang="ts">
// =============================================================================
// PanelIcon — 16px icon from the panel's inline copy of @holistics/icon
// =============================================================================

import { PANEL_ICONS, type PanelIconName } from './icons'

defineProps<{ name: PanelIconName }>()
</script>

<template>
  <!-- Static, package-owned SVG markup (see icons.ts) — never user input. -->
  <svg
    class="panel-icon"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    v-html="PANEL_ICONS[name]"
  />
</template>

<style scoped>
.panel-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
</style>
