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
// toolbars update. Keeps the dev toolbar's core shell behavior: collapsed
// launcher, drag positioning, and exit back to collapsed.
//
// Designed for `<HandoffOverlay :readOnly="true">` to be mounted alongside —
// the prod toolbar drives "enter/exit handoff" and "enter/exit inspect"; the
// overlay enforces no-composer + hover-only read card.
// =============================================================================

import { computed } from 'vue'
import type { CSSProperties } from 'vue'
import { VIconListSparkle, VIconXmarkLarge } from './icons'
import ToolbarItemInspect from './toolbar/ToolbarItemInspect.vue'
import ToolbarItemHandoff from './toolbar/ToolbarItemHandoff.vue'
import ToolbarItemHandoffDocs from './toolbar/ToolbarItemHandoffDocs.vue'

const props = withDefaults(
  defineProps<{
    isActive: boolean
    isInspectMode: boolean
    isHandoffMode: boolean
    /** Note count for the current pathname — drives the handoff badge. */
    handoffCount: number
    hasHandoffDoc: boolean
    isDarkMode?: boolean
    isDragging?: boolean
    toolbarPosition?: { x: number; y: number } | null
  }>(),
  { isDarkMode: true, isDragging: false, toolbarPosition: null },
)

const emit = defineEmits<{
  'toggle-active': []
  'toggle-inspect-mode': []
  'toggle-handoff-mode': []
  'open-handoff-docs': []
  'drag-start': [event: MouseEvent]
  close: []
}>()

// Tooltip always flips upward — prod toolbar sits at the bottom of the
// viewport. If a future variant wants a top-anchored toolbar, parameterise
// this then.
const placement = 'top' as const

const themeAttr = computed(() => (props.isDarkMode ? 'dark' : 'light'))

const toolbarStyle = computed<CSSProperties | undefined>(() => {
  if (!props.toolbarPosition) return undefined
  return {
    left: `${props.toolbarPosition.x}px`,
    top: `${props.toolbarPosition.y}px`,
    right: 'auto',
    bottom: 'auto',
    transform: 'none',
  }
})

function onPillClick(): void {
  if (!props.isActive && !props.isDragging) emit('toggle-active')
}
</script>

<template>
  <div
    class="ag-prod-toolbar"
    data-agentation-root
    data-agentation-toolbar
    :data-agentation-theme="themeAttr"
    :style="toolbarStyle"
  >
    <div
      :class="['ag-prod-toolbar-pill', isActive ? 'expanded' : 'collapsed']"
      :role="!isActive ? 'button' : undefined"
      :tabindex="!isActive ? 0 : -1"
      :title="!isActive ? 'Open Agentation tools' : undefined"
      @mousedown="(event: MouseEvent) => emit('drag-start', event)"
      @click="onPillClick"
      @keydown.enter.stop.prevent="onPillClick"
      @keydown.space.stop.prevent="onPillClick"
    >
      <div :class="['ag-prod-toggle-content', !isActive ? 'visible' : 'hidden']">
        <component :is="VIconListSparkle" />
        <span
          v-if="handoffCount > 0"
          class="ag-prod-count-badge"
        >{{ handoffCount }}</span>
      </div>

      <div :class="['ag-prod-controls', isActive ? 'visible' : 'hidden']">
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
          :disabled="handoffCount === 0"
          :count="handoffCount"
          :placement="placement"
          :is-dark-mode="isDarkMode"
          @click="emit('toggle-handoff-mode')"
        >
          <template #tooltip>
            {{ handoffCount === 0
              ? 'No handoff notes on this page'
              : (isHandoffMode ? 'Hide handoff notes' : 'Show handoff notes') }}
          </template>
        </ToolbarItemHandoff>

        <ToolbarItemHandoffDocs
          :disabled="!hasHandoffDoc"
          :placement="placement"
          :is-dark-mode="isDarkMode"
          @click="emit('open-handoff-docs')"
        >
          <template #tooltip>
            {{ hasHandoffDoc ? 'Open handoff docs' : 'No handoff docs on this page' }}
          </template>
        </ToolbarItemHandoffDocs>

        <div class="ag-prod-divider" />

        <button
          class="ag-prod-close"
          type="button"
          aria-label="Exit Agentation tools"
          @click.stop="emit('close')"
        >
          <component :is="VIconXmarkLarge" />
        </button>
      </div>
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
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  width: 44px;
  height: 44px;
  padding: 5px;
  border-radius: 999px;
  background: #1a1a1a;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  pointer-events: auto;
  cursor: grab;
  overflow: hidden;
  transition:
    width 0.28s cubic-bezier(0.4, 0, 0.2, 1),
    box-shadow 0.2s ease;
}

.ag-prod-toolbar-pill.expanded {
  width: auto;
  min-width: 166px;
  padding: 6px 8px;
}

.ag-prod-toolbar-pill:active {
  cursor: grabbing;
}

.ag-prod-toggle-content,
.ag-prod-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  transition:
    opacity 0.16s ease,
    transform 0.16s ease;
}

.ag-prod-toggle-content {
  position: absolute;
  inset: 0;
  justify-content: center;
  color: rgba(255, 255, 255, 0.9);
}

.ag-prod-toggle-content.hidden,
.ag-prod-controls.hidden {
  opacity: 0;
  transform: scale(0.94);
  pointer-events: none;
}

.ag-prod-toggle-content.visible,
.ag-prod-controls.visible {
  opacity: 1;
  transform: scale(1);
}

.ag-prod-count-badge {
  position: absolute;
  top: 5px;
  right: 5px;
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--agentation-color-accent, #3c82f7);
  color: #fff;
  font-size: 9px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
}

.ag-prod-divider {
  width: 1px;
  height: 20px;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.14);
}

.ag-prod-close {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: rgba(255, 255, 255, 0.85);
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    transform 0.1s ease;
}

.ag-prod-close:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.ag-prod-close:active {
  transform: scale(0.92);
}

[data-agentation-theme="light"] .ag-prod-toolbar-pill {
  background: #fff;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.06);
}

[data-agentation-theme="light"] .ag-prod-toggle-content,
[data-agentation-theme="light"] .ag-prod-close {
  color: rgba(0, 0, 0, 0.78);
}

[data-agentation-theme="light"] .ag-prod-close:hover {
  background: rgba(0, 0, 0, 0.06);
  color: #000;
}

[data-agentation-theme="light"] .ag-prod-divider {
  background: rgba(0, 0, 0, 0.1);
}
</style>
