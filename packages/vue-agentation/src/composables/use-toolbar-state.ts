// =============================================================================
// Toolbar State Composable
// =============================================================================
//
// Manages toolbar settings (with localStorage persistence), active/frozen state,
// toolbar visibility, and the mode state machine (RT-9).
// Also injects CSS color tokens for annotation accent colors.
//

import { ref, computed, watch, onMounted } from 'vue'
import type { OutputDetailLevel } from '../utils/generate-output'
import type { AgentationMode } from '../extension-api'
import { loadToolbarHidden, saveToolbarHidden } from '../utils/storage'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type MarkerClickBehavior = 'edit' | 'delete'

export type ToolbarSettings = {
  outputDetail: OutputDetailLevel
  autoClearAfterCopy: boolean
  annotationColorId: string
  blockInteractions: boolean
  vueEnabled: boolean
  markerClickBehavior: MarkerClickBehavior
  webhookUrl: string
  webhooksEnabled: boolean
  /** Draw mode: keep or clear the drawing after it is sent or copied. */
  drawAfterSend: 'keep' | 'clear'
  /** Draw mode: open the layers panel when Draw starts. Off by default; the toolbar can still open it. */
  drawLayersPanel: boolean
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const COLOR_OPTIONS = [
  { id: 'indigo', label: 'Indigo', srgb: '#6155F5', p3: 'color(display-p3 0.38 0.33 0.96)' },
  { id: 'blue',   label: 'Blue',   srgb: '#0088FF', p3: 'color(display-p3 0.00 0.53 1.00)' },
  { id: 'cyan',   label: 'Cyan',   srgb: '#00C3D0', p3: 'color(display-p3 0.00 0.76 0.82)' },
  { id: 'green',  label: 'Green',  srgb: '#34C759', p3: 'color(display-p3 0.20 0.78 0.35)' },
  { id: 'yellow', label: 'Yellow', srgb: '#FFCC00', p3: 'color(display-p3 1.00 0.80 0.00)' },
  { id: 'orange', label: 'Orange', srgb: '#FF8D28', p3: 'color(display-p3 1.00 0.55 0.16)' },
  { id: 'red',    label: 'Red',    srgb: '#FF383C', p3: 'color(display-p3 1.00 0.22 0.24)' },
]

const SETTINGS_KEY = 'feedback-toolbar-settings'

const DEFAULT_SETTINGS: ToolbarSettings = {
  outputDetail: 'detailed',
  autoClearAfterCopy: false,
  annotationColorId: 'blue',
  blockInteractions: true,
  vueEnabled: true,
  markerClickBehavior: 'edit',
  webhookUrl: '',
  webhooksEnabled: true,
  drawAfterSend: 'clear',
  drawLayersPanel: false,
}

// ---------------------------------------------------------------------------
// Color token injection (idempotent — runs once globally)
// ---------------------------------------------------------------------------

function injectColorTokens(): void {
  if (typeof document === 'undefined') return
  if (document.getElementById('agentation-color-tokens')) return

  const style = document.createElement('style')
  style.id = 'agentation-color-tokens'
  style.textContent = [
    ...COLOR_OPTIONS.map(
      (c) => `
      [data-agentation-accent="${c.id}"] { --agentation-color-accent: ${c.srgb}; }
      @supports (color: color(display-p3 0 0 0)) {
        [data-agentation-accent="${c.id}"] { --agentation-color-accent: ${c.p3}; }
      }
    `,
    ),
    `:root { ${COLOR_OPTIONS.map((c) => `--agentation-color-${c.id}: ${c.srgb};`).join('\n')} }`,
    `@supports (color: color(display-p3 0 0 0)) {
      :root { ${COLOR_OPTIONS.map((c) => `--agentation-color-${c.id}: ${c.p3};`).join('\n')} }
    }`,
  ].join('')
  document.head.appendChild(style)
}

// ---------------------------------------------------------------------------
// Settings persistence helpers
// ---------------------------------------------------------------------------

function loadSettings(): ToolbarSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const saved = JSON.parse(raw)
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      // Validate color id — fall back to default if unknown
      annotationColorId: COLOR_OPTIONS.find((c) => c.id === saved.annotationColorId)
        ? saved.annotationColorId
        : DEFAULT_SETTINGS.annotationColorId,
      // Respect persisted value; user can toggle via settings panel
      vueEnabled: saved.vueEnabled ?? DEFAULT_SETTINGS.vueEnabled,
      drawAfterSend: saved.drawAfterSend === 'keep' ? 'keep' : 'clear',
      drawLayersPanel: saved.drawLayersPanel === true,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useToolbarState() {
  const isActive = ref(false)
  const mode = ref<AgentationMode>('idle')
  const isToolbarHidden = ref(loadToolbarHidden())
  const isToolbarHiding = ref(false)
  const settings = ref<ToolbarSettings>(loadSettings())
  const isDarkMode = ref(true)

  // Derived: current accent color object
  const accentColor = computed(
    () => COLOR_OPTIONS.find((c) => c.id === settings.value.annotationColorId) ?? COLOR_OPTIONS[1],
  )

  // Persist settings whenever they change (after mount)
  let mounted = false
  onMounted(() => {
    injectColorTokens()
    mounted = true

    // Load theme preference
    try {
      const savedTheme = localStorage.getItem('feedback-toolbar-theme')
      if (savedTheme !== null) isDarkMode.value = savedTheme === 'dark'
    } catch {
      // ignore
    }
  })

  watch(
    settings,
    (val) => {
      if (!mounted) return
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(val))
      } catch {
        // localStorage may be full or disabled
      }
    },
    { deep: true },
  )

  watch(isDarkMode, (val) => {
    if (!mounted) return
    try {
      localStorage.setItem('feedback-toolbar-theme', val ? 'dark' : 'light')
    } catch {
      // ignore
    }
  })

  watch(isToolbarHidden, (val) => saveToolbarHidden(val))

  // Mode helpers
  function setMode(next: AgentationMode): void {
    mode.value = next
    // Sync isActive based on mode — idle means toolbar inactive
    isActive.value = next !== 'idle'
  }

  function toggleActive(): void {
    setMode(isActive.value ? 'idle' : 'annotate')
  }

  function updateSettings(patch: Partial<ToolbarSettings>): void {
    settings.value = { ...settings.value, ...patch }
  }

  return {
    isActive,
    mode,
    isToolbarHidden,
    isToolbarHiding,
    settings,
    isDarkMode,
    accentColor,
    colorOptions: COLOR_OPTIONS,
    setMode,
    toggleActive,
    updateSettings,
  }
}
