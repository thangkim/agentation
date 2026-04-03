<template>
  <AgentationTooltip :class="styles.tooltip" :content="content">
    <IconHelp :class="styles.tooltipIcon" />
  </AgentationTooltip>
</template>

<script setup lang="ts">
import AgentationTooltip from "./AgentationTooltip.vue";
import { IconHelp } from "./icons";
import styles from "../styles/help-tooltip.module.scss";

defineProps<{
  content: string;
}>();
</script>
