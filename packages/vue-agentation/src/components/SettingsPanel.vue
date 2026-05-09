<script setup lang="ts">
// =============================================================================
// SettingsPanel — content for the settings dropdown.
// Chrome + open/close animation come from AgentationPanel; this component
// renders only the inner layout (Main + Automations pages side-by-side).
// =============================================================================

import { OUTPUT_DETAIL_OPTIONS } from '../utils/generate-output'
import SettingsPanelMain from './settings-panel/SettingsPanelMain.vue'
import SettingsPanelAutomations from './settings-panel/SettingsPanelAutomations.vue'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ToolbarSettings = {
  outputDetail: 'compact' | 'standard' | 'detailed' | 'forensic'
  autoClearAfterCopy: boolean
  annotationColorId: string
  blockInteractions: boolean
  vueEnabled: boolean
  markerClickBehavior: 'edit' | 'delete'
  webhookUrl: string
  webhooksEnabled: boolean
}

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected'

export type SettingsPanelProps = {
  settings: ToolbarSettings
  isDarkMode: boolean
  isDevMode: boolean
  connectionStatus: ConnectionStatus
  endpoint?: string
  settingsPage: 'main' | 'automations'
  version?: string
}

// ---------------------------------------------------------------------------
// Props & Emits
// ---------------------------------------------------------------------------

const props = withDefaults(defineProps<SettingsPanelProps>(), {
  endpoint: undefined,
  version: '0.0.0',
})

const emit = defineEmits<{
  'update:settings': [patch: Partial<ToolbarSettings>]
  'toggle-theme': []
  'settings-page-change': [page: 'main' | 'automations']
  'hide-toolbar': []
}>()

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function onSettingsChange(patch: Partial<ToolbarSettings>) {
  emit('update:settings', patch)
}

function onToggleTheme() {
  emit('toggle-theme')
}

function onSettingsPageChange(page: 'main' | 'automations') {
  emit('settings-page-change', page)
}

function onHideToolbar() {
  emit('hide-toolbar')
}

function cycleOutputDetail() {
  const currentIndex = OUTPUT_DETAIL_OPTIONS.findIndex(
    (opt) => opt.value === props.settings.outputDetail,
  )
  const nextIndex = (currentIndex + 1) % OUTPUT_DETAIL_OPTIONS.length
  onSettingsChange({ outputDetail: OUTPUT_DETAIL_OPTIONS[nextIndex].value })
}
</script>

<template>
  <div class="settings-panel-container" data-agentation-settings-panel>
    <SettingsPanelMain
      :settings="settings"
      :is-dark-mode="isDarkMode"
      :is-dev-mode="isDevMode"
      :settings-page="settingsPage"
      :endpoint="endpoint"
      :connection-status="connectionStatus"
      :version="version"
      @settings-change="onSettingsChange"
      @toggle-theme="onToggleTheme"
      @settings-page-change="onSettingsPageChange"
      @hide-toolbar="onHideToolbar"
      @cycle-output-detail="cycleOutputDetail"
    />
    <SettingsPanelAutomations
      :settings="settings"
      :settings-page="settingsPage"
      :connection-status="connectionStatus"
      :endpoint="endpoint"
      @settings-change="onSettingsChange"
      @settings-page-change="onSettingsPageChange"
    />
  </div>
</template>

<style scoped>
.settings-panel-container {
  overflow: visible;
  position: relative;
  display: flex;
  padding: 0 var(--ag-space-4);
}
</style>
