<script setup lang="ts">
// =============================================================================
// SettingsPanelAutomations — Automations sub-page (MCP + Webhooks)
// =============================================================================

import type { ToolbarSettings } from '../SettingsPanel.vue'
import HelpTooltip from '../HelpTooltip.vue'
import SwitchControl from '../SwitchControl.vue'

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
      'settings-page',
      'automations-page',
      settingsPage === 'automations' ? 'slide-in' : '',
    ]"
  >
    <!-- Back button -->
    <button class="settings-back-button" @click="emit('settings-page-change', 'main')">
      <!-- IconChevronLeft (16px) -->
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M8.5 3.5L4 8L8.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span>Manage MCP &amp; Webhooks</span>
    </button>

    <div class="divider" />

    <!-- MCP Connection section -->
    <div class="settings-section">
      <div class="settings-row">
        <span class="automation-header">
          MCP Connection
          <HelpTooltip content="Connect via Model Context Protocol to let AI agents like Claude Code receive annotations in real-time." />
        </span>
        <div
          v-if="endpoint"
          :class="['mcp-status-dot', connectionStatus]"
          :title="
            connectionStatus === 'connected'
              ? 'Connected'
              : connectionStatus === 'connecting'
                ? 'Connecting...'
                : 'Disconnected'
          "
        />
      </div>
      <p class="automation-description" style="padding-bottom: 6px">
        MCP connection allows agents to receive and act on annotations.&nbsp;
        <a
          href="https://agentation.dev/mcp"
          target="_blank"
          rel="noopener noreferrer"
          class="learn-more-link"
        >
          Learn more
        </a>
      </p>
    </div>

    <div class="divider" />

    <!-- Webhooks section -->
    <div class="settings-section settings-section-grow">
      <div class="settings-row">
        <span class="automation-header">
          Webhooks
          <HelpTooltip content="Send annotation data to any URL endpoint when annotations change. Useful for custom integrations." />
        </span>
        <div class="auto-send-container">
          <label
            for="agentation-auto-send"
            :class="[
              'auto-send-label',
              settings.webhooksEnabled ? 'active' : '',
              !settings.webhookUrl ? 'disabled' : '',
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
      <p class="automation-description">
        The webhook URL will receive live annotation changes and annotation data.
      </p>
      <textarea
        class="webhook-url-input"
        placeholder="Webhook URL"
        :value="settings.webhookUrl"
        @keydown="onKeyDown"
        @input="(e) => emit('settings-change', { webhookUrl: (e.target as HTMLTextAreaElement).value })"
      />
    </div>
  </div>
</template>

<style scoped>
/* Page layout */
.settings-page {
  min-width: 100%;
  flex-basis: 0;
  flex-shrink: 0;
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
  transition-delay: 0s;
  opacity: 1;
}

.automations-page {
  position: absolute;
  top: 0;
  left: 24px;
  width: 100%;
  height: 100%;
  padding: 0 16px 4px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
  opacity: 0;
  pointer-events: none;
}

.automations-page.slide-in {
  transform: translateX(-24px);
  opacity: 1;
  pointer-events: auto;
}

/* Back button */
.settings-back-button {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  background: transparent;
  border: none;
  font-family: inherit;
  line-height: 20px;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: -0.15px;
  color: #fff;
  cursor: pointer;
  transition: transform 0.12s cubic-bezier(0.32, 0.72, 0, 1);

  & svg {
    opacity: 0.4;
    flex-shrink: 0;
    transition:
      opacity 0.15s ease,
      transform 0.18s cubic-bezier(0.32, 0.72, 0, 1);
  }

  &:hover svg {
    opacity: 1;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.85);
    border-bottom-color: rgba(0, 0, 0, 0.08);
  }
}

/* Divider */
.divider {
  margin-block: 8px;
  width: 100%;
  height: 1px;
  background-color: rgb(26 26 26 / 0.07);

  [data-agentation-theme="dark"] & {
    background-color: rgb(255 255 255 / 0.07);
  }
}

/* Sections */
.settings-section + .settings-section {
  margin-top: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}

.settings-section-grow {
  flex: 1;
  display: flex;
  flex-direction: column;
}

/* Row */
.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
}

/* Automation header */
.automation-header {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  font-size: 0.8125rem;
  font-weight: 400;
  color: #fff;

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.85);
  }
}

/* MCP status dot */
.mcp-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

@keyframes mcp-pulse {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-green) 50%, transparent);
  }
  70% {
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--agentation-color-green) 0%, transparent);
  }
  100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-green) 0%, transparent);
  }
}

@keyframes mcp-pulse-error {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-red) 50%, transparent);
  }
  70% {
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--agentation-color-red) 0%, transparent);
  }
  100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-red) 0%, transparent);
  }
}

.mcp-status-dot.connecting {
  background-color: var(--agentation-color-yellow);
  animation: mcp-pulse 1.5s infinite;
}

.mcp-status-dot.connected {
  background-color: var(--agentation-color-green);
  animation: mcp-pulse 2.5s ease-in-out infinite;
}

.mcp-status-dot.disconnected {
  background-color: var(--agentation-color-red);
  animation: mcp-pulse-error 2s infinite;
}

/* Automation description */
.automation-description {
  font-size: 0.6875rem;
  font-weight: 300;
  color: rgba(255, 255, 255, 0.5);
  margin-top: 2px;
  line-height: 14px;

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.5);
  }
}

/* Learn more link */
.learn-more-link {
  color: rgba(255, 255, 255, 0.8);
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-color: rgba(255, 255, 255, 0.2);
  text-underline-offset: 2px;
  transition: color 0.15s ease;

  &:hover {
    color: #fff;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.6);
    text-decoration-color: rgba(0, 0, 0, 0.2);

    &:hover {
      color: rgba(0, 0, 0, 0.85);
    }
  }
}

/* Auto-send */
.auto-send-container {
  display: flex;
  align-items: center;
}

.auto-send-label {
  padding-inline-end: 8px;
  font-size: 11px;
  font-weight: 400;
  color: rgb(255 255 255 / 0.4);
  transition:
    color 0.15s,
    opacity 0.15s;
  cursor: pointer;

  &.active {
    color: #66b8ff;
    color: color(display-p3 0.4 0.72 1);
  }

  [data-agentation-theme="light"] & {
    color: rgba(0 0 0 / 0.4);

    &.active {
      color: var(--agentation-color-blue);
    }
  }

  &.disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
}

/* Webhook URL textarea */
.webhook-url-input {
  display: block;
  width: 100%;
  flex: 1;
  min-height: 60px;
  box-sizing: border-box;
  margin-top: 11px;
  padding: 8px 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  font-family: inherit;
  font-size: 0.75rem;
  font-weight: 400;
  color: #fff;
  outline: none;
  resize: none;
  user-select: text;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    box-shadow 0.15s ease;

  &::placeholder {
    color: rgba(255, 255, 255, 0.3);
  }

  &:focus {
    border-color: rgba(255, 255, 255, 0.3);
    background: rgba(255, 255, 255, 0.08);
  }

  [data-agentation-theme="light"] & {
    border-color: rgba(0, 0, 0, 0.1);
    background: rgba(0, 0, 0, 0.03);
    color: rgba(0, 0, 0, 0.85);

    &::placeholder {
      color: rgba(0, 0, 0, 0.3);
    }

    &:focus {
      border-color: rgba(0, 0, 0, 0.25);
      background: rgba(0, 0, 0, 0.05);
    }
  }
}
</style>
