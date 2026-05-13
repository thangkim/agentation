<script setup lang="ts">
// =============================================================================
// AgentationProdToolbar — slim read-only toolbar for prod / feedback context.
//
// Exposes only Inspect (DevMode) + Handoff so reviewers / engineers viewing a
// published prototype can read specs and handoff notes without seeing dev-only
// tooling (design, draw, measurement, history, etc.).
//
// Shares ToolbarItemInspect and ToolbarItemHandoff with the dev pill so
// the two buttons stay visually consistent — change the icon there, both
// toolbars update. Owns its own chrome (pill, theme attr, fixed bottom-center
// position); the dev pill's chrome carries too many features (drag, ~15
// buttons, 6 dropdowns) for extraction to be worth the churn.
//
// Designed for `<HandoffOverlay :readOnly="true">` to be mounted alongside —
// the prod toolbar drives "enter/exit handoff" and "enter/exit inspect"; the
// overlay enforces no-composer + hover-only read card.
// =============================================================================

import { computed } from 'vue'
import ToolbarItemInspect from './toolbar/ToolbarItemInspect.vue'
import ToolbarItemHandoff from './toolbar/ToolbarItemHandoff.vue'
import ToolbarItemHandoffDocs from './toolbar/ToolbarItemHandoffDocs.vue'

const props = withDefaults(
  defineProps<{
    isInspectMode: boolean
    isHandoffMode: boolean
    /** Note count for the current pathname — drives the handoff badge. */
    handoffCount: number
    isDarkMode?: boolean
  }>(),
  { isDarkMode: true },
)

const emit = defineEmits<{
  'toggle-inspect-mode': []
  'toggle-handoff-mode': []
  'open-handoff-docs': []
}>()

// Tooltip always flips upward — prod toolbar sits at the bottom of the
// viewport. If a future variant wants a top-anchored toolbar, parameterise
// this then.
const placement = 'top' as const

const themeAttr = computed(() => (props.isDarkMode ? 'dark' : 'light'))
</script>

<template>
  <div
    class="ag-prod-toolbar"
    data-agentation-root
    :data-agentation-theme="themeAttr"
  >
    <div class="ag-prod-toolbar-pill">
      <ToolbarItemInspect
        :active="isInspectMode"
        :placement="placement"
        :is-dark-mode="isDarkMode"
        @click="emit('toggle-inspect-mode')"
      >
        <template #tooltip>
          Inspect element
        </template>
      </ToolbarItemInspect>

      <ToolbarItemHandoff
        :active="isHandoffMode"
        :count="handoffCount"
        :placement="placement"
        :is-dark-mode="isDarkMode"
        @click="emit('toggle-handoff-mode')"
      >
        <template #tooltip>
          {{ isHandoffMode ? 'Hide handoff notes' : 'Show handoff notes' }}
        </template>
      </ToolbarItemHandoff>

      <ToolbarItemHandoffDocs
        :placement="placement"
        :is-dark-mode="isDarkMode"
        @click="emit('open-handoff-docs')"
      >
        <template #tooltip>
          Open handoff docs
        </template>
      </ToolbarItemHandoffDocs>
    </div>
  </div>
</template>

<style scoped>
.ag-prod-toolbar {
  position: fixed;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 99998;
  pointer-events: none;
  /* prefers-reduced-motion is respected globally; pill itself has no entrance
     animation so there's nothing to gate. */
}

.ag-prod-toolbar-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 999px;
  background: #1a1a1a;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  pointer-events: auto;
}

[data-agentation-theme="light"] .ag-prod-toolbar-pill {
  background: #fff;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.06);
}
</style>
