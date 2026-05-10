<template>
  <!-- AgentationContextMenu — right-click menu for dev source actions -->
  <Teleport to="body">
    <div
      v-if="visible"
      class="agentation-context-menu"
      :style="positionStyle"
      data-agentation-context-menu
    >
      <div class="context-menu-content">
        <!-- Copy source path -->
        <button
          v-if="hasSource"
          class="context-menu-item"
          @click="emit('action', 'copy-source')"
        >
          <IconCopy />
          <span class="item-label">Copy source path</span>
          <span class="item-shortcut">{{ sourcePathPreview }}</span>
        </button>

        <!-- Copy element feedback context -->
        <button
          class="context-menu-item"
          @click="emit('action', 'copy-context')"
        >
          <IconClipboardMenu />
          <span class="item-label">Copy element context</span>
        </button>

        <!-- Divider -->
        <div v-if="canOpenEditor" class="context-menu-divider" />

        <!-- Open in editor -->
        <button
          v-if="canOpenEditor"
          class="context-menu-item"
          @click="emit('action', 'open-editor')"
        >
          <IconExternalLinkMenu />
          <span class="item-label">Open in editor</span>
        </button>

        <!-- No source info warning -->
        <div v-if="!hasSource" class="context-menu-empty">
          No source info available
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, defineComponent } from 'vue'
import type { CSSProperties } from 'vue'
import type { ContextMenuAction, ContextMenuTarget } from '../../composables/use-context-menu'
import { IconCopyAlt, IconClipboard, IconExternalLink } from '../icons'

const IconCopy = defineComponent({ render: () => IconCopyAlt({ size: 24 }) })
const IconClipboardMenu = defineComponent({ render: () => IconClipboard({ size: 24 }) })
const IconExternalLinkMenu = defineComponent({ render: () => IconExternalLink({ size: 24 }) })

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  visible: boolean
  x: number
  y: number
  target: ContextMenuTarget | null
  canOpenEditor: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  action: [action: ContextMenuAction]
}>()

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

const hasSource = computed(() =>
  props.target?.sourceResult?.found ?? false,
)

const sourcePathPreview = computed(() => {
  if (!props.target?.sourceResult?.found) return ''
  const source = props.target.sourceResult.source!
  const path = source.fileName
  // Truncate long paths
  if (path.length > 30) {
    return '...' + path.slice(-30)
  }
  return path
})

const positionStyle = computed((): CSSProperties => {
  // Basic viewport boundary detection
  const menuWidth = 280
  const menuHeight = 150
  let x = props.x
  let y = props.y

  if (x + menuWidth > window.innerWidth) {
    x = window.innerWidth - menuWidth - 8
  }
  if (y + menuHeight > window.innerHeight) {
    y = window.innerHeight - menuHeight - 8
  }

  return {
    position: 'fixed',
    left: `${x}px`,
    top: `${y}px`,
    zIndex: 100003, // Above tooltip
  }
})
</script>

<style scoped>
.agentation-context-menu {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.context-menu-content {
  min-width: 220px;
  max-width: 320px;
  background: var(--ag-surface-solid, #1a1a1a);
  border: 1px solid var(--ag-border, rgba(255, 255, 255, 0.1));
  border-radius: var(--ag-radius-lg, 8px);
  box-shadow: var(--ag-shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.14));
  padding: 4px;
  animation: context-menu-in 0.1s ease-out;
  overflow: hidden;
}

@keyframes context-menu-in {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.context-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: var(--ag-radius-md, 6px);
  background: transparent;
  color: var(--ag-text, rgba(255, 255, 255, 0.92));
  font-size: 13px;
  font-weight: 400;
  line-height: 1.4;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.1s ease;
  white-space: nowrap;
}

.context-menu-item:hover {
  background: var(--ag-surface-hover, rgba(255, 255, 255, 0.06));
}

.context-menu-item:active {
  background: var(--ag-surface-muted, rgba(255, 255, 255, 0.05));
}

.item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-shortcut {
  color: var(--ag-text-faint, rgba(255, 255, 255, 0.35));
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
}

.context-menu-divider {
  height: 1px;
  margin: 4px 0;
  background: var(--ag-border, rgba(255, 255, 255, 0.1));
}

.context-menu-empty {
  padding: 12px 10px;
  color: var(--ag-text-muted, rgba(255, 255, 255, 0.55));
  font-size: 12px;
  text-align: center;
  font-style: italic;
}

/* Light mode overrides */
:global([data-agentation-theme="light"]) .context-menu-content {
  background: var(--ag-surface-solid, #fff);
  border-color: var(--ag-border, rgba(0, 0, 0, 0.1));
  box-shadow: var(--ag-shadow-popup-light, 0 4px 24px rgba(0, 0, 0, 0.12), 0 0 0 1px rgba(0, 0, 0, 0.06));
}

:global([data-agentation-theme="light"]) .context-menu-item {
  color: var(--ag-text, rgba(0, 0, 0, 0.88));
}

:global([data-agentation-theme="light"]) .context-menu-item:hover {
  background: var(--ag-surface-hover, rgba(0, 0, 0, 0.04));
}

:global([data-agentation-theme="light"]) .item-shortcut {
  color: var(--ag-text-faint, rgba(0, 0, 0, 0.35));
}

:global([data-agentation-theme="light"]) .context-menu-empty {
  color: var(--ag-text-muted, rgba(0, 0, 0, 0.55));
}

:global([data-agentation-theme="light"]) .context-menu-divider {
  background: var(--ag-border, rgba(0, 0, 0, 0.1));
}
</style>
