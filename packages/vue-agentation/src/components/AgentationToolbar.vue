<script setup lang="ts">
// =============================================================================
// AgentationToolbar — Floating pill-shaped toolbar
// =============================================================================
// Renders the main toolbar pill with collapse/expand toggle, control buttons,
// tooltips (850ms hover delay), drag handle, and settings slide-out.

import { ref, computed, onUnmounted, h, defineComponent } from 'vue'
import type { Annotation } from '../types'
import type { ToolbarSettings } from './SettingsPanel.vue'
import { isValidUrl } from '../composables/use-orchestrator-actions'
import styles from '../styles/toolbar.module.scss'
import SettingsPanel from './SettingsPanel.vue'

// ─── Icon components (render functions — no runtime compiler needed) ─────────

const sw = { 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
const swNoJoin = { 'stroke-width': '1.5', 'stroke-linecap': 'round' }

const IconListSparkle = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M4 6h16M4 10h10M4 14h12M4 18h8', stroke: 'currentColor', ...swNoJoin }),
      h('path', { d: 'M19 13l.75 1.5L21.5 15l-1.75.75L19 17.25l-.75-1.5L16.5 15l1.75-.75L19 13z', fill: 'currentColor' }),
    ])
  },
})

const IconPausePlayAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, isPaused: { type: Boolean, default: false } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' },
      props.isPaused
        ? [h('path', { d: 'M8 5v14l11-7L8 5z', fill: 'currentColor' })]
        : [
            h('rect', { x: 6, y: 4, width: 4, height: 16, rx: 1, fill: 'currentColor' }),
            h('rect', { x: 14, y: 4, width: 4, height: 16, rx: 1, fill: 'currentColor' }),
          ],
    )
  },
})

const IconEyeAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, isOpen: { type: Boolean, default: true } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' },
      props.isOpen
        ? [
            h('path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z', stroke: 'currentColor', ...swNoJoin }),
            h('circle', { cx: 12, cy: 12, r: 3, stroke: 'currentColor', 'stroke-width': '1.5' }),
          ]
        : [h('path', { d: 'M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24M1 1l22 22', stroke: 'currentColor', ...swNoJoin })],
    )
  },
})

const IconCopyAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, copied: { type: Boolean, default: false }, tint: { type: String, default: undefined } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none', style: props.tint ? { color: props.tint } : undefined },
      props.copied
        ? [h('path', { d: 'M20 6L9 17l-5-5', stroke: 'currentColor', ...sw })]
        : [
            h('rect', { x: 9, y: 9, width: 13, height: 13, rx: 2, stroke: 'currentColor', 'stroke-width': '1.5' }),
            h('path', { d: 'M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1', stroke: 'currentColor', 'stroke-width': '1.5' }),
          ],
    )
  },
})

const IconSendArrow = defineComponent({
  props: { size: { type: Number, default: 24 }, state: { type: String, default: 'idle' } },
  setup(props) {
    return () => {
      const children = props.state === 'sent'
        ? [h('path', { d: 'M20 6L9 17l-5-5', stroke: 'currentColor', ...sw })]
        : props.state === 'failed'
          ? [h('path', { d: 'M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z', stroke: 'currentColor', ...swNoJoin })]
          : [h('path', { d: 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z', stroke: 'currentColor', ...sw })]
      return h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, children)
    }
  },
})

const IconTrashAlt = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', stroke: 'currentColor', ...sw }),
    ])
  },
})

const IconGear = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('circle', { cx: 12, cy: 12, r: 3, stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('path', { d: 'M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z', stroke: 'currentColor', 'stroke-width': '1.5' }),
    ])
  },
})

const IconXmarkLarge = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M18 6L6 18M6 6l12 12', stroke: 'currentColor', ...sw }),
    ])
  },
})

const IconLayout = defineComponent({
  props: { size: { type: Number, default: 21 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('path', { d: 'M3 9h18M9 21V9', stroke: 'currentColor', ...swNoJoin }),
    ])
  },
})

// ─── Props ────────────────────────────────────────────────────────────────────

export interface AgentationToolbarProps {
  isActive: boolean
  annotations: Annotation[]
  isFrozen: boolean
  showMarkers: boolean
  isDesignMode: boolean
  isDrawMode: boolean
  showSettings: boolean
  isDarkMode: boolean
  toolbarPosition: { x: number; y: number } | null
  isDragging: boolean
  settings: ToolbarSettings
  copied: boolean
  sendState: 'idle' | 'sending' | 'sent' | 'failed'
  showEntranceAnimation: boolean
  isToolbarHidden: boolean
  connectionStatus: 'disconnected' | 'connecting' | 'connected'
  endpoint?: string
  settingsPage?: 'main' | 'automations'
}

const props = defineProps<AgentationToolbarProps>()

// ─── Emits ────────────────────────────────────────────────────────────────────

const emit = defineEmits<{
  'toggle-active': []
  'toggle-freeze': []
  'toggle-markers': []
  'toggle-design-mode': []
  'toggle-draw-mode': []
  'toggle-settings': []
  'copy': []
  'send': []
  'clear': []
  'close': []
  'drag-start': [event: MouseEvent | TouchEvent]
  'settings-change': [patch: Partial<ToolbarSettings>]
  'toggle-theme': []
  'hide-toolbar': []
  'settings-page-change': [page: 'main' | 'automations']
}>()

// ─── Tooltip state ────────────────────────────────────────────────────────────

const TOOLTIP_DELAY_MS = 850

// Track per-button hover timers; key = button name
const tooltipVisible = ref<string | null>(null)
const tooltipTimers = new Map<string, ReturnType<typeof setTimeout>>()
// After any button click, suppress tooltips until mouse leaves controls area
const tooltipsSuppressed = ref(false)

function onButtonEnter(key: string) {
  if (tooltipsSuppressed.value) return
  const timer = setTimeout(() => {
    tooltipVisible.value = key
  }, TOOLTIP_DELAY_MS)
  tooltipTimers.set(key, timer)
}

function onButtonLeave(key: string) {
  const timer = tooltipTimers.get(key)
  if (timer) {
    clearTimeout(timer)
    tooltipTimers.delete(key)
  }
  if (tooltipVisible.value === key) {
    tooltipVisible.value = null
  }
}

function suppressTooltips() {
  tooltipVisible.value = null
  tooltipTimers.forEach(clearTimeout)
  tooltipTimers.clear()
  tooltipsSuppressed.value = true
}

function onControlsEnter() {
  // Start tooltip session after 850ms hover delay (React handleControlsMouseEnter)
  // Already handled per-button by onButtonEnter — this is a session-level handler
}

function onControlsLeave() {
  tooltipsSuppressed.value = false
  tooltipVisible.value = null
  tooltipTimers.forEach(clearTimeout)
  tooltipTimers.clear()
}

onUnmounted(() => {
  tooltipTimers.forEach(clearTimeout)
})

// ─── Computed helpers ─────────────────────────────────────────────────────────

const hasAnnotations = computed(() => props.annotations.length > 0)

const isNearBottom = computed(() => {
  if (!props.toolbarPosition) return false
  return typeof window !== 'undefined' && props.toolbarPosition.y > window.innerHeight - 200
})

const isNearTop = computed(() => {
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.y < 100
})

const isNearRightEdge = computed(() => {
  if (!props.toolbarPosition) return false
  return typeof window !== 'undefined' && props.toolbarPosition.x > window.innerWidth - 120
})

const isNearLeftEdge = computed(() => {
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.x < 120
})

// ─── Toolbar position style ───────────────────────────────────────────────────

const toolbarStyle = computed(() => {
  if (!props.toolbarPosition) return undefined
  return {
    left: `${props.toolbarPosition.x}px`,
    top: `${props.toolbarPosition.y}px`,
    right: 'auto',
    bottom: 'auto',
  }
})

// ─── Utilities ────────────────────────────────────────────────────────────────

/** Safe CSS module class lookup — avoids `styles[dynamicKey]` TS index error */
function cx(key: string): string {
  return (styles as Record<string, string>)[key] ?? ''
}

// ─── Handlers ─────────────────────────────────────────────────────────────────

function handleToggleActive() {
  if (!props.isDragging) {
    emit('toggle-active')
  }
}

function handleButton(action: () => void) {
  suppressTooltips()
  action()
}
</script>

<template>
  <div
    v-if="!isToolbarHidden"
    :class="styles.toolbar"
    data-feedback-toolbar
    data-agentation-toolbar
    :style="toolbarStyle"
  >
    <!-- Morphing pill container -->
    <div
      :class="[
        styles.toolbarContainer,
        isActive ? styles.expanded : styles.collapsed,
        showEntranceAnimation ? styles.entrance : '',
        isDragging ? styles.dragging : '',
        !settings.webhooksEnabled && (isValidUrl(settings.webhookUrl) || isValidUrl(endpoint || '')) ? styles.serverConnected : '',
      ]"
      @mousedown="(e: MouseEvent) => emit('drag-start', e)"
      @click="!isActive ? handleToggleActive() : undefined"
      :role="!isActive ? 'button' : undefined"
      :tabindex="!isActive ? 0 : -1"
      :title="!isActive ? 'Start feedback mode' : undefined"
    >
      <!-- Toggle content: visible when collapsed -->
      <div :class="[styles.toggleContent, !isActive ? styles.visible : styles.hidden]">
        <IconListSparkle :size="24" />
        <span
          v-if="hasAnnotations"
          :class="[styles.badge, isActive ? styles.fadeOut : '', showEntranceAnimation ? styles.entrance : '']"
        >
          {{ annotations.length }}
        </span>
      </div>

      <!-- Controls content: visible when expanded -->
      <div
        v-show="isActive"
        :class="[
          styles.controlsContent,
          styles.visible,
          isNearTop ? styles.tooltipBelow : '',
          (tooltipsSuppressed || showSettings) ? styles.tooltipsHidden : '',
          tooltipVisible ? styles.tooltipsInSession : '',
        ]"
        @mouseenter="onControlsEnter"
        @mouseleave="onControlsLeave"
      >
        <!-- Pause/Resume animations -->
        <div
          :class="[styles.buttonWrapper, isNearLeftEdge ? styles.buttonWrapperAlignLeft : '']"
          @mouseenter="onButtonEnter('freeze')"
          @mouseleave="onButtonLeave('freeze')"
        >
          <button
            :class="styles.controlButton"
            :data-active="isFrozen"
            @click.stop="handleButton(() => emit('toggle-freeze'))"
          >
            <IconPausePlayAnimated :size="24" :is-paused="isFrozen" />
          </button>
          <span v-if="tooltipVisible === 'freeze'" :class="styles.buttonTooltip">
            {{ isFrozen ? 'Resume animations' : 'Pause animations' }}
            <span :class="styles.shortcut">P</span>
          </span>
        </div>

        <!-- Layout mode -->
        <div
          :class="styles.buttonWrapper"
          @mouseenter="onButtonEnter('design')"
          @mouseleave="onButtonLeave('design')"
        >
          <button
            :class="styles.controlButton"
            :data-active="isDesignMode"
            @click.stop="handleButton(() => emit('toggle-design-mode'))"
          >
            <IconLayout :size="21" />
          </button>
          <span v-if="tooltipVisible === 'design'" :class="styles.buttonTooltip">
            {{ isDesignMode ? 'Exit layout mode' : 'Layout mode' }}
            <span :class="styles.shortcut">L</span>
          </span>
        </div>

        <!-- Show/Hide markers -->
        <div
          :class="styles.buttonWrapper"
          @mouseenter="onButtonEnter('markers')"
          @mouseleave="onButtonLeave('markers')"
        >
          <button
            :class="styles.controlButton"
            :disabled="!hasAnnotations || isDesignMode"
            @click.stop="handleButton(() => emit('toggle-markers'))"
          >
            <IconEyeAnimated :size="24" :is-open="showMarkers" />
          </button>
          <span v-if="tooltipVisible === 'markers'" :class="styles.buttonTooltip">
            {{ showMarkers ? 'Hide markers' : 'Show markers' }}
            <span :class="styles.shortcut">H</span>
          </span>
        </div>

        <!-- Copy -->
        <div
          :class="styles.buttonWrapper"
          @mouseenter="onButtonEnter('copy')"
          @mouseleave="onButtonLeave('copy')"
        >
          <button
            :class="[styles.controlButton, copied ? styles.statusShowing : '']"
            :disabled="!hasAnnotations"
            :data-active="copied"
            @click.stop="handleButton(() => emit('copy'))"
          >
            <IconCopyAnimated :size="24" :copied="copied" />
          </button>
          <span v-if="tooltipVisible === 'copy'" :class="styles.buttonTooltip">
            Copy feedback
            <span :class="styles.shortcut">C</span>
          </span>
        </div>

        <!-- Send (only visible when webhook configured and webhooks auto-send is off) -->
        <div
          :class="[
            styles.buttonWrapper,
            styles.sendButtonWrapper,
            isActive && !settings.webhooksEnabled && (isValidUrl(settings.webhookUrl) || isValidUrl(endpoint || '')) ? styles.sendButtonVisible : '',
          ]"
          @mouseenter="onButtonEnter('send')"
          @mouseleave="onButtonLeave('send')"
        >
          <button
            :class="[styles.controlButton, (sendState === 'sent' || sendState === 'failed') ? styles.statusShowing : '']"
            :disabled="!hasAnnotations || (!isValidUrl(settings.webhookUrl) && !isValidUrl(endpoint || '')) || sendState === 'sending'"
            :data-no-hover="sendState === 'sent' || sendState === 'failed'"
            @click.stop="handleButton(() => emit('send'))"
          >
            <IconSendArrow :size="24" :state="sendState" />
            <span v-if="hasAnnotations && sendState === 'idle'" :class="styles.buttonBadge">
              {{ annotations.length }}
            </span>
          </button>
          <span v-if="tooltipVisible === 'send'" :class="styles.buttonTooltip">
            Send Annotations
            <span :class="styles.shortcut">S</span>
          </span>
        </div>

        <!-- Clear all -->
        <div
          :class="styles.buttonWrapper"
          @mouseenter="onButtonEnter('clear')"
          @mouseleave="onButtonLeave('clear')"
        >
          <button
            :class="styles.controlButton"
            :disabled="!hasAnnotations"
            data-danger
            @click.stop="handleButton(() => emit('clear'))"
          >
            <IconTrashAlt :size="24" />
          </button>
          <span v-if="tooltipVisible === 'clear'" :class="styles.buttonTooltip">
            Clear all
            <span :class="styles.shortcut">X</span>
          </span>
        </div>

        <!-- Settings -->
        <div
          :class="styles.buttonWrapper"
          @mouseenter="onButtonEnter('settings')"
          @mouseleave="onButtonLeave('settings')"
        >
          <button
            :class="styles.controlButton"
            @click.stop="handleButton(() => emit('toggle-settings'))"
          >
            <IconGear :size="24" />
          </button>
          <!-- MCP connection indicator -->
          <span
            v-if="endpoint && connectionStatus !== 'disconnected'"
            :class="[styles.mcpIndicator, cx(connectionStatus), showSettings ? styles.hidden : '']"
            :title="connectionStatus === 'connected' ? 'MCP Connected' : 'MCP Connecting...'"
          />
          <span v-if="tooltipVisible === 'settings'" :class="styles.buttonTooltip">
            Settings
          </span>
        </div>

        <!-- Divider -->
        <div :class="styles.divider" />

        <!-- Close / Exit -->
        <div
          :class="[styles.buttonWrapper, isNearRightEdge ? styles.buttonWrapperAlignRight : '']"
          @mouseenter="onButtonEnter('close')"
          @mouseleave="onButtonLeave('close')"
        >
          <button
            :class="styles.controlButton"
            @click.stop="handleButton(() => emit('close'))"
          >
            <IconXmarkLarge :size="24" />
          </button>
          <span v-if="tooltipVisible === 'close'" :class="styles.buttonTooltip">
            Exit
            <span :class="styles.shortcut">Esc</span>
          </span>
        </div>
      </div>

      <!-- Settings panel slide-out -->
      <SettingsPanel
        v-if="isActive"
        :settings="settings"
        :is-dark-mode="isDarkMode"
        :is-dev-mode="false"
        :connection-status="connectionStatus"
        :endpoint="endpoint"
        :is-visible="showSettings"
        :toolbar-near-bottom="isNearBottom"
        :settings-page="settingsPage ?? 'main'"
        @update:settings="(patch) => emit('settings-change', patch)"
        @toggle-theme="emit('toggle-theme')"
        @hide-toolbar="emit('hide-toolbar')"
        @settings-page-change="(page) => emit('settings-page-change', page)"
      />
    </div>

    <!-- Drag handle (only visible when expanded) -->
    <div
      v-if="isActive"
      :class="styles.dragHandle"
      @mousedown.stop="(e) => emit('drag-start', e)"
      @touchstart.stop="(e) => emit('drag-start', e)"
      title="Drag to reposition"
    />
  </div>
</template>
