<script setup lang="ts">
/**
 * Agentation — Main orchestrator component
 *
 * Renders the toolbar, overlay, markers, and popups via Teleport.
 * Provides shared state to child components via provide/inject.
 * Supports extension via inspectors prop and #control-panel slot.
 *
 * [C1 fix] Uses composables for all state — no duplicate definitions.
 * [C2 fix] Renders child components inside template so provide/inject works.
 */
import { provide, onMounted, onUnmounted, ref, computed, type InjectionKey } from 'vue'
import type { Ref } from 'vue'
import type { Annotation } from '../types'
import type { AgentationInspector, AgentationMode } from '../extension-api'
import type { OutputDetailLevel, VueComponentMode } from '../utils/generate-output'
import { OUTPUT_TO_VUE_MODE } from '../utils/generate-output'
import { useToolbarState, type ToolbarSettings, COLOR_OPTIONS } from '../composables/use-toolbar-state'
import { useAnnotations } from '../composables/use-annotations'
import { useAnimationPause } from '../composables/use-animation-pause'
import { useMarkerAnimations } from '../composables/use-marker-animations'
import AgentationToolbar from './AgentationToolbar.vue'
import AgentationOverlay from './AgentationOverlay.vue'

// ─── Props ────────────────────────────────────────────────────────────────────

export interface AgentationProps {
  /** Whether to copy to clipboard on copy button click */
  copyToClipboard?: boolean
  /** Server endpoint for sync */
  endpoint?: string
  /** Pre-existing session ID to join */
  sessionId?: string
  /** Webhook URL for annotation events */
  webhookUrl?: string
  /** Custom class applied to toolbar container */
  class?: string
  /** Inspector plugins for control panel extension */
  inspectors?: AgentationInspector[]
}

const props = withDefaults(defineProps<AgentationProps>(), {
  copyToClipboard: true,
})

const emit = defineEmits<{
  'annotation-add': [annotation: Annotation]
  'annotation-delete': [annotation: Annotation]
  'annotation-update': [annotation: Annotation]
  'annotations-clear': [annotations: Annotation[]]
  'copy': [markdown: string]
  'submit': [output: string, annotations: Annotation[]]
  'session-created': [sessionId: string]
}>()

// ─── Composables (single source of truth) ─────────────────────────────────────

const toolbar = useToolbarState()
const {
  isActive, mode, isToolbarHidden, isToolbarHiding,
  settings, isDarkMode, accentColor,
  setMode, toggleActive, updateSettings,
} = toolbar

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
const annotationStore = useAnnotations({
  pathname,
  endpoint: props.endpoint,
  sessionId: props.sessionId,
})
const { annotations, pendingAnnotation } = annotationStore

const { isFrozen, toggleFreeze } = useAnimationPause()
const markers = useMarkerAnimations()

// Derived
const effectiveVueMode = computed<VueComponentMode>(() => {
  return settings.value.vueEnabled
    ? OUTPUT_TO_VUE_MODE[settings.value.outputDetail]
    : 'off'
})

// ─── Provide state to children (C2 fix — children are in the template tree) ──

export type AgentationContext = {
  mode: Ref<AgentationMode>
  isActive: Ref<boolean>
  annotations: Ref<Annotation[]>
  settings: Ref<ToolbarSettings>
  isDarkMode: Ref<boolean>
  isFrozen: Ref<boolean>
  effectiveVueMode: Ref<VueComponentMode>
  colorOptions: typeof COLOR_OPTIONS
  inspectors: AgentationInspector[] | undefined
}

export const AGENTATION_KEY = Symbol('agentation') as InjectionKey<AgentationContext>

provide(AGENTATION_KEY, {
  mode,
  isActive,
  annotations,
  settings,
  isDarkMode,
  isFrozen,
  effectiveVueMode,
  colorOptions: COLOR_OPTIONS,
  inspectors: props.inspectors,
})

// ─── Event delegation — block propagation from toolbar portal ─────────────────

const portalRef = ref<HTMLDivElement | null>(null)

onMounted(() => {
  const stop = (e: Event) => {
    if (portalRef.value?.contains(e.target as Node)) {
      e.stopPropagation()
    }
  }
  const events = ['mousedown', 'click', 'pointerdown'] as const
  events.forEach(evt => document.body.addEventListener(evt, stop))
  onUnmounted(() => {
    events.forEach(evt => document.body.removeEventListener(evt, stop))
  })
})

// ─── Additional UI state ──────────────────────────────────────────────────────

const showMarkers = ref(true)
const showSettings = ref(false)
const showEntranceAnimation = ref(false)
const copied = ref(false)
const sendState = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')
const connectionStatus = ref<'disconnected' | 'connecting' | 'connected'>(
  props.endpoint ? 'connecting' : 'disconnected',
)
</script>

<template>
  <Teleport to="body">
    <div
      ref="portalRef"
      data-agentation-root
      :data-agentation-accent="settings.annotationColorId"
      :class="[isDarkMode ? 'dark' : 'light', props.class]"
    >
      <!-- Toolbar pill -->
      <AgentationToolbar
        :is-active="isActive"
        :annotations="annotations"
        :is-frozen="isFrozen"
        :show-markers="showMarkers"
        :is-design-mode="mode === 'design'"
        :is-draw-mode="mode === 'draw'"
        :show-settings="showSettings"
        :is-dark-mode="isDarkMode"
        :toolbar-position="null"
        :is-dragging="false"
        :settings="settings"
        :copied="copied"
        :send-state="sendState"
        :show-entrance-animation="showEntranceAnimation"
        :is-toolbar-hidden="isToolbarHidden"
        :connection-status="connectionStatus"
        :endpoint="endpoint"
        @toggle-active="toggleActive"
        @toggle-freeze="toggleFreeze"
        @toggle-markers="showMarkers = !showMarkers"
        @toggle-settings="showSettings = !showSettings"
        @settings-change="updateSettings"
        @toggle-theme="isDarkMode = !isDarkMode"
      />

      <!-- Overlay (hover, click, drag, markers, popups) -->
      <AgentationOverlay
        :is-active="isActive"
        :annotations="annotations"
        :markers-visible="markers.markersVisible.value"
        :markers-exiting="markers.markersExiting.value"
        :is-dark-mode="isDarkMode"
        :show-markers="showMarkers"
        :scroll-y="0"
        :settings="settings"
        :is-frozen="isFrozen"
        :is-design-mode="mode === 'design'"
        :is-draw-mode="mode === 'draw'"
        :block-interactions="settings.blockInteractions"
      />

      <!-- Extension point: control panel slot -->
      <slot
        name="control-panel"
        :mode="mode"
        :annotations="annotations"
        :settings="settings"
      />
    </div>
  </Teleport>
</template>
