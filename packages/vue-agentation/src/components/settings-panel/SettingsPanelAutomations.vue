<script setup lang="ts">
// =============================================================================
// SettingsPanelAutomations — Automations sub-page (MCP + Webhooks)
// =============================================================================

import type { ToolbarSettings } from '../SettingsPanel.vue'
import styles from '../../styles/settings-panel.module.scss'
import HelpTooltip from './HelpTooltip.vue'
import SwitchControl from './SwitchControl.vue'

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected'

const props = defineProps<{
  settings: ToolbarSettings
  settingsPage: 'main' | 'automations'
  connectionStatus: ConnectionStatus
  endpoint?: string
}>()

const emit = defineEmits<{
  'settings-change': [patch: Partial<ToolbarSettings>]
  'settings-page-change': [page: 'main' | 'automations']
}>()

function onKeyDown(e: KeyboardEvent) {
  e.stopPropagation()
}
</script>

<template>
  <div
    :class="[
      styles.settingsPage,
      styles.automationsPage,
      settingsPage === 'automations' ? styles.slideIn : '',
    ]"
  >
    <!-- Back button -->
    <button :class="styles.settingsBackButton" @click="emit('settings-page-change', 'main')">
      <!-- IconChevronLeft (16px) -->
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M8.5 3.5L4 8L8.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span>Manage MCP &amp; Webhooks</span>
    </button>

    <div :class="styles.divider" />

    <!-- MCP Connection section -->
    <div :class="styles.settingsSection">
      <div :class="styles.settingsRow">
        <span :class="styles.automationHeader">
          MCP Connection
          <HelpTooltip content="Connect via Model Context Protocol to let AI agents like Claude Code receive annotations in real-time." />
        </span>
        <div
          v-if="endpoint"
          :class="[styles.mcpStatusDot, styles[connectionStatus]]"
          :title="
            connectionStatus === 'connected'
              ? 'Connected'
              : connectionStatus === 'connecting'
                ? 'Connecting...'
                : 'Disconnected'
          "
        />
      </div>
      <p :class="styles.automationDescription" style="padding-bottom: 6px">
        MCP connection allows agents to receive and act on annotations.&nbsp;
        <a
          href="https://agentation.dev/mcp"
          target="_blank"
          rel="noopener noreferrer"
          :class="styles.learnMoreLink"
        >
          Learn more
        </a>
      </p>
    </div>

    <div :class="styles.divider" />

    <!-- Webhooks section -->
    <div :class="[styles.settingsSection, styles.settingsSectionGrow]">
      <div :class="styles.settingsRow">
        <span :class="styles.automationHeader">
          Webhooks
          <HelpTooltip content="Send annotation data to any URL endpoint when annotations change. Useful for custom integrations." />
        </span>
        <div :class="styles.autoSendContainer">
          <label
            for="agentation-auto-send"
            :class="[
              styles.autoSendLabel,
              settings.webhooksEnabled ? styles.active : '',
              !settings.webhookUrl ? styles.disabled : '',
            ]"
          >
            Auto-Send
          </label>
          <SwitchControl
            id="agentation-auto-send"
            :checked="settings.webhooksEnabled"
            :disabled="!settings.webhookUrl"
            @change="(checked) => emit('settings-change', { webhooksEnabled: checked })"
          />
        </div>
      </div>
      <p :class="styles.automationDescription">
        The webhook URL will receive live annotation changes and annotation data.
      </p>
      <textarea
        :class="styles.webhookUrlInput"
        placeholder="Webhook URL"
        :value="settings.webhookUrl"
        @keydown="onKeyDown"
        @input="(e) => emit('settings-change', { webhookUrl: (e.target as HTMLTextAreaElement).value })"
      />
    </div>
  </div>
</template>
