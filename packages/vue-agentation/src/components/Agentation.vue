<script setup lang="ts">
/**
 * Agentation — Main orchestrator component
 *
 * Renders the toolbar, overlay, markers, and popups via Teleport.
 * Provides state to child components via provide/inject.
 * Supports extension via inspectors prop and #control-panel slot.
 */
import { ref, provide, onMounted, onUnmounted, watch, computed, type InjectionKey } from 'vue'
import type { Annotation } from '../types'
import type { AgentationInspector, AgentationMode } from '../extension-api'
import type { OutputDetailLevel, VueComponentMode } from '../utils/generate-output'
import { OUTPUT_TO_VUE_MODE } from '../utils/generate-output'
import { loadAnnotations, saveAnnotations, loadToolbarHidden } from '../utils/storage'
import { originalSetTimeout } from '../utils/freeze-animations'
import styles from '../styles/toolbar.module.scss'

// ─── Props ────────────────────────────────────────────────────────────────────

export interface AgentationProps {
  /** Callback fired when annotation is added */
  onAnnotationAdd?: (annotation: Annotation) => void
  /** Callback fired when annotation is deleted */
  onAnnotationDelete?: (annotation: Annotation) => void
  /** Callback fired when annotation is edited */
  onAnnotationUpdate?: (annotation: Annotation) => void
  /** Callback fired when all annotations are cleared */
  onAnnotationsClear?: (annotations: Annotation[]) => void
  /** Callback fired when copy button is clicked */
  onCopy?: (markdown: string) => void
  /** Callback fired when "Send to Agent" is clicked */
  onSubmit?: (output: string, annotations: Annotation[]) => void
  /** Whether to copy to clipboard on copy button click */
  copyToClipboard?: boolean
  /** Server endpoint for sync */
  endpoint?: string
  /** Pre-existing session ID to join */
  sessionId?: string
  /** Called when a new session is created */
  onSessionCreated?: (sessionId: string) => void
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

// ─── Core State ───────────────────────────────────────────────────────────────

const mode = ref<AgentationMode>('idle')
const isActive = ref(false)
const isToolbarHidden = ref(loadToolbarHidden())
const annotations = ref<Annotation[]>([])
const mounted = ref(false)
const isDarkMode = ref(true)
const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'

// Marker visibility
const markersVisible = ref(false)
const markersExiting = ref(false)
const showMarkers = ref(true)

// Settings
type ToolbarSettings = {
  outputDetail: OutputDetailLevel
  autoClearAfterCopy: boolean
  annotationColorId: string
  blockInteractions: boolean
  vueEnabled: boolean
  markerClickBehavior: 'edit' | 'delete'
  webhookUrl: string
  webhooksEnabled: boolean
}

const DEFAULT_SETTINGS: ToolbarSettings = {
  outputDetail: 'standard',
  autoClearAfterCopy: false,
  annotationColorId: 'blue',
  blockInteractions: true,
  vueEnabled: true,
  markerClickBehavior: 'edit',
  webhookUrl: '',
  webhooksEnabled: true,
}

const settings = ref<ToolbarSettings>(loadSettings())

function loadSettings(): ToolbarSettings {
  try {
    const saved = JSON.parse(localStorage.getItem('feedback-toolbar-settings') ?? '')
    return { ...DEFAULT_SETTINGS, ...saved }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

// Derived
const effectiveVueMode = computed<VueComponentMode>(() => {
  return settings.value.vueEnabled
    ? OUTPUT_TO_VUE_MODE[settings.value.outputDetail]
    : 'off'
})

// ─── Color Tokens ─────────────────────────────────────────────────────────────

const COLOR_OPTIONS = [
  { id: 'indigo', label: 'Indigo', srgb: '#6155F5', p3: 'color(display-p3 0.38 0.33 0.96)' },
  { id: 'blue', label: 'Blue', srgb: '#0088FF', p3: 'color(display-p3 0.00 0.53 1.00)' },
  { id: 'cyan', label: 'Cyan', srgb: '#00C3D0', p3: 'color(display-p3 0.00 0.76 0.82)' },
  { id: 'green', label: 'Green', srgb: '#34C759', p3: 'color(display-p3 0.20 0.78 0.35)' },
  { id: 'yellow', label: 'Yellow', srgb: '#FFCC00', p3: 'color(display-p3 1.00 0.80 0.00)' },
  { id: 'orange', label: 'Orange', srgb: '#FF8D28', p3: 'color(display-p3 1.00 0.55 0.16)' },
  { id: 'red', label: 'Red', srgb: '#FF383C', p3: 'color(display-p3 1.00 0.22 0.24)' },
]

function injectColorTokens() {
  if (typeof document === 'undefined') return
  if (document.getElementById('agentation-color-tokens')) return
  const style = document.createElement('style')
  style.id = 'agentation-color-tokens'
  style.textContent = [
    ...COLOR_OPTIONS.map(c => `
      [data-agentation-accent="${c.id}"] {
        --agentation-color-accent: ${c.srgb};
      }
      @supports (color: color(display-p3 0 0 0)) {
        [data-agentation-accent="${c.id}"] {
          --agentation-color-accent: ${c.p3};
        }
      }
    `),
    `:root {
      ${COLOR_OPTIONS.map(c => `--agentation-color-${c.id}: ${c.srgb};`).join('\n')}
    }`,
    `@supports (color: color(display-p3 0 0 0)) {
      :root {
        ${COLOR_OPTIONS.map(c => `--agentation-color-${c.id}: ${c.p3};`).join('\n')}
      }
    }`,
  ].join('')
  document.head.appendChild(style)
}

// ─── Mode State Machine (RT-9) ───────────────────────────────────────────────

function setMode(newMode: AgentationMode) {
  // Deactivate previous mode cleanup
  const prevMode = mode.value
  if (prevMode === newMode) return
  // TODO: Add per-mode cleanup handlers as sub-phases are implemented
  mode.value = newMode
}

// ─── Provide state to children ────────────────────────────────────────────────

export const AGENTATION_KEY = Symbol('agentation') as InjectionKey<{
  mode: typeof mode
  isActive: typeof isActive
  annotations: typeof annotations
  settings: typeof settings
  isDarkMode: typeof isDarkMode
  effectiveVueMode: typeof effectiveVueMode
  colorOptions: typeof COLOR_OPTIONS
  inspectors: AgentationInspector[] | undefined
}>

provide(AGENTATION_KEY, {
  mode,
  isActive,
  annotations,
  settings,
  isDarkMode,
  effectiveVueMode,
  colorOptions: COLOR_OPTIONS,
  inspectors: props.inspectors,
})

// ─── Lifecycle ────────────────────────────────────────────────────────────────

onMounted(() => {
  mounted.value = true
  injectColorTokens()

  // Load persisted annotations
  const stored = loadAnnotations<Annotation>(pathname)
  annotations.value = stored.filter(a => a.status !== 'resolved' && a.status !== 'dismissed')

  // Load theme
  try {
    const savedTheme = localStorage.getItem('feedback-toolbar-theme')
    if (savedTheme !== null) {
      isDarkMode.value = savedTheme === 'dark'
    }
  } catch { /* ignore */ }
})

// Persist settings
watch(settings, (val) => {
  if (mounted.value) {
    localStorage.setItem('feedback-toolbar-settings', JSON.stringify(val))
  }
}, { deep: true })

// Persist theme
watch(isDarkMode, (val) => {
  if (mounted.value) {
    localStorage.setItem('feedback-toolbar-theme', val ? 'dark' : 'light')
  }
})

// Persist annotations
watch(annotations, (val) => {
  if (mounted.value) {
    saveAnnotations(pathname, val)
  }
}, { deep: true })

// Event delegation — block propagation from toolbar portal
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
</script>

<template>
  <Teleport to="body">
    <div
      ref="portalRef"
      data-agentation-root
      :data-agentation-accent="settings.annotationColorId"
      :class="[
        isDarkMode ? 'dark' : 'light',
        props.class,
      ]"
    >
      <!-- Toolbar pill will be rendered here by AgentationToolbar -->
      <!-- Overlay, markers, popups managed by sub-components -->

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
