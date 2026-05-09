<template>
  <AgentationTooltip class="help-tooltip" :content="content">
    <IconHelp class="help-tooltip-icon" />
  </AgentationTooltip>
</template>

<script setup lang="ts">
import AgentationTooltip from "./AgentationTooltip.vue";
import { IconHelp } from "./icons";

defineProps<{
  content: string;
}>();
</script>

<style scoped>
.help-tooltip {
  display: flex;
  justify-content: center;
  align-items: center;
  cursor: help;
}

.help-tooltip-icon {
  transform: translateY(0.5px);
  color: #fff;
  opacity: 0.2;
  transition: opacity 0.15s ease;
  will-change: transform;

  .help-tooltip:hover & {
    opacity: 0.5;
  }

  [data-agentation-theme="light"] & {
    color: #000;
  }
}
</style>
