<script setup lang="ts">
// =============================================================================
// AgentationToolbar — Floating pill-shaped toolbar
// =============================================================================
// Collapsed pill ↔ expanded controls. Normal mode renders the items the user
// shows (Settings → Toolbar items) in their order; Draw mode renders a fixed
// set of draw controls. Menus (shapes, send/copy, colour, thickness) and the
// Draw confirm share one AgentationPanel shell with settings/history/etc.

import { ref, computed, watch, onMounted, onUnmounted, h, defineComponent, type Component } from 'vue'
import type { Annotation } from '../types'
import type { ToolbarSettings } from './SettingsPanel.vue'
import type { AnnotationHistoryItem } from '../utils/storage'
import type { DrawLayerType, DrawShape, DrawStyle, DrawTool } from '../composables/draw/types'
import { DRAW_FONT_SIZES, STROKE_WIDTHS } from '../composables/draw/types'
import { isValidUrl } from '../composables/use-orchestrator-actions'
import { detectAvailableMethod, resetDetectionCache } from '../utils/vue-detection'
import {
  useToolbarPinning,
  computeToolbarWidth,
  BUTTON_WIDTH,
  SPLIT_WIDTH,
  SEND_CTA_WIDTH,
  COPY_CTA_WIDTH,
  TRAILING_WIDTHS,
  type ToolbarItemId,
} from '../composables/use-toolbar-pinning'
import { useShortcutBindings } from '../composables/use-shortcut-bindings'
import SettingsPanel from './SettingsPanel.vue'
import AnnotationHistoryDropdown from './AnnotationHistoryDropdown.vue'
import AgentationPanel from './AgentationPanel.vue'
import AgentationTooltip from './AgentationTooltip.vue'
import ToolbarItemInspect from './toolbar/ToolbarItemInspect.vue'
import ToolbarItemHandoff from './toolbar/ToolbarItemHandoff.vue'
import ToolbarMenuList, { type ToolbarMenuItem } from './toolbar/ToolbarMenuList.vue'
import ToolbarDrawColor from './toolbar/ToolbarDrawColor.vue'
import ToolbarDrawConfirm from './toolbar/ToolbarDrawConfirm.vue'
import {
  IconArrow,
  IconChevronDown,
  IconColorDot,
  IconEllipse,
  IconFeedback,
  IconLine,
  IconPen,
  IconRectangle,
  IconRedo,
  IconShape,
  IconText,
  IconThickness,
  IconUndo,
  IconLayers,
} from './icons/draw-icons'

// ─── Icon components — exact port from React icons.tsx with CSS module classes ─

// Icon transition class names — defined globally in `../styles/tokens.css`.
const iconStyles = {
  iconState: 'ag-icon-state',
  iconStateFast: 'ag-icon-state-fast',
  iconFade: 'ag-icon-fade',
  iconFadeFast: 'ag-icon-fade-fast',
  visible: 'ag-visible',
  visibleScaled: 'ag-visible-scaled',
  hidden: 'ag-hidden',
  hiddenScaled: 'ag-hidden-scaled',
  sending: 'ag-sending',
} as const

const sw15 = { 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
const sw15NoJoin = { 'stroke-width': '1.5', 'stroke-linecap': 'round' }

const IconListSparkle = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('g', { 'clip-path': 'url(#clip0_list_sparkle)' }, [
        h('path', { d: 'M11.5 12L5.5 12', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M18.5 6.75L5.5 6.75', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M9.25 17.25L5.5 17.25', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M16 12.75L16.5179 13.9677C16.8078 14.6494 17.3506 15.1922 18.0323 15.4821L19.25 16L18.0323 16.5179C17.3506 16.8078 16.8078 17.3506 16.5179 18.0323L16 19.25L15.4821 18.0323C15.1922 17.3506 14.6494 16.8078 13.9677 16.5179L12.75 16L13.9677 15.4821C14.6494 15.1922 15.1922 14.6494 15.4821 13.9677L16 12.75Z', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }),
      ]),
      h('defs', [
        h('clipPath', { id: 'clip0_list_sparkle' }, [
          h('rect', { width: 24, height: 24, fill: 'white' }),
        ]),
      ]),
    ])
  },
})

const IconPausePlayAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, isPaused: { type: Boolean, default: false } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      // Pause bars
      h('g', { class: `${iconStyles.iconFadeFast} ${props.isPaused ? iconStyles.hidden : iconStyles.visible}` }, [
        h('path', { d: 'M8 6L8 18', stroke: 'currentColor', ...sw15NoJoin }),
        h('path', { d: 'M16 18L16 6', stroke: 'currentColor', ...sw15NoJoin }),
      ]),
      // Play triangle
      h('path', {
        class: `${iconStyles.iconFadeFast} ${props.isPaused ? iconStyles.visible : iconStyles.hidden}`,
        d: 'M17.75 10.701C18.75 11.2783 18.75 12.7217 17.75 13.299L8.75 18.4952C7.75 19.0725 6.5 18.3509 6.5 17.1962L6.5 6.80384C6.5 5.64914 7.75 4.92746 8.75 5.50481L17.75 10.701Z',
        stroke: 'currentColor', 'stroke-width': '1.5',
      }),
    ])
  },
})

const IconEyeAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, isOpen: { type: Boolean, default: true } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      // Open state
      h('g', { class: `${iconStyles.iconFade} ${props.isOpen ? iconStyles.visible : iconStyles.hidden}` }, [
        h('path', { d: 'M3.91752 12.7539C3.65127 12.2996 3.65037 11.7515 3.9149 11.2962C4.9042 9.59346 7.72688 5.49994 12 5.49994C16.2731 5.49994 19.0958 9.59346 20.0851 11.2962C20.3496 11.7515 20.3487 12.2996 20.0825 12.7539C19.0908 14.4459 16.2694 18.4999 12 18.4999C7.73064 18.4999 4.90918 14.4459 3.91752 12.7539Z', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M12 14.8261C13.5608 14.8261 14.8261 13.5608 14.8261 12C14.8261 10.4392 13.5608 9.17392 12 9.17392C10.4392 9.17392 9.17391 10.4392 9.17391 12C9.17391 13.5608 10.4392 14.8261 12 14.8261Z', stroke: 'currentColor', ...sw15 }),
      ]),
      // Closed state
      h('g', { class: `${iconStyles.iconFade} ${props.isOpen ? iconStyles.hidden : iconStyles.visible}` }, [
        h('path', { d: 'M18.6025 9.28503C18.9174 8.9701 19.4364 8.99481 19.7015 9.35271C20.1484 9.95606 20.4943 10.507 20.7342 10.9199C21.134 11.6086 21.1329 12.4454 20.7303 13.1328C20.2144 14.013 19.2151 15.5225 17.7723 16.8193C16.3293 18.1162 14.3852 19.2497 12.0008 19.25C11.4192 19.25 10.8638 19.1823 10.3355 19.0613C9.77966 18.934 9.63498 18.2525 10.0382 17.8493C10.2412 17.6463 10.5374 17.573 10.8188 17.6302C11.1993 17.7076 11.5935 17.75 12.0008 17.75C13.8848 17.7497 15.4867 16.8568 16.7693 15.7041C18.0522 14.5511 18.9606 13.1867 19.4363 12.375C19.5656 12.1543 19.5659 11.8943 19.4373 11.6729C19.2235 11.3049 18.921 10.8242 18.5364 10.3003C18.3085 9.98991 18.3302 9.5573 18.6025 9.28503ZM12.0008 4.75C12.5814 4.75006 13.1358 4.81803 13.6632 4.93953C14.2182 5.06741 14.362 5.74812 13.9593 6.15091C13.7558 6.35435 13.4589 6.42748 13.1771 6.36984C12.7983 6.29239 12.4061 6.25006 12.0008 6.25C10.1167 6.25 8.51415 7.15145 7.23028 8.31543C5.94678 9.47919 5.03918 10.8555 4.56426 11.6729C4.43551 11.8945 4.43582 12.1542 4.56524 12.375C4.77587 12.7343 5.07189 13.2012 5.44718 13.7105C5.67623 14.0213 5.65493 14.4552 5.38193 14.7282C5.0671 15.0431 4.54833 15.0189 4.28292 14.6614C3.84652 14.0736 3.50813 13.5369 3.27129 13.1328C2.86831 12.4451 2.86717 11.6088 3.26739 10.9199C3.78185 10.0345 4.77959 8.51239 6.22247 7.2041C7.66547 5.89584 9.61202 4.75 12.0008 4.75Z', fill: 'currentColor' }),
        h('path', { d: 'M5 19L19 5', stroke: 'currentColor', ...sw15NoJoin }),
      ]),
    ])
  },
})

const IconTrashAlt = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M13.5 4C14.7426 4 15.75 5.00736 15.75 6.25V7H18.5C18.9142 7 19.25 7.33579 19.25 7.75C19.25 8.16421 18.9142 8.5 18.5 8.5H17.9678L17.6328 16.2217C17.61 16.7475 17.5912 17.1861 17.5469 17.543C17.5015 17.9087 17.4225 18.2506 17.2461 18.5723C16.9747 19.0671 16.5579 19.4671 16.0518 19.7168C15.7227 19.8791 15.3772 19.9422 15.0098 19.9717C14.6514 20.0004 14.2126 20 13.6865 20H10.3135C9.78735 20 9.34856 20.0004 8.99023 19.9717C8.62278 19.9422 8.27729 19.8791 7.94824 19.7168C7.44205 19.4671 7.02532 19.0671 6.75391 18.5723C6.57751 18.2506 6.49853 17.9087 6.45312 17.543C6.40883 17.1861 6.39005 16.7475 6.36719 16.2217L6.03223 8.5H5.5C5.08579 8.5 4.75 8.16421 4.75 7.75C4.75 7.33579 5.08579 7 5.5 7H8.25V6.25C8.25 5.00736 9.25736 4 10.5 4H13.5ZM7.86621 16.1562C7.89013 16.7063 7.90624 17.0751 7.94141 17.3584C7.97545 17.6326 8.02151 17.7644 8.06934 17.8516C8.19271 18.0763 8.38239 18.2577 8.6123 18.3711C8.70153 18.4151 8.83504 18.4545 9.11035 18.4766C9.39482 18.4994 9.76335 18.5 10.3135 18.5H13.6865C14.2367 18.5 14.6052 18.4994 14.8896 18.4766C15.165 18.4545 15.2985 18.4151 15.3877 18.3711C15.6176 18.2577 15.8073 18.0763 15.9307 17.8516C15.9785 17.7644 16.0245 17.6326 16.0586 17.3584C16.0938 17.0751 16.1099 16.7063 16.1338 16.1562L16.4668 8.5H7.5332L7.86621 16.1562ZM9.97656 10.75C10.3906 10.7371 10.7371 11.0626 10.75 11.4766L10.875 15.4766C10.8879 15.8906 10.5624 16.2371 10.1484 16.25C9.73443 16.2629 9.38794 15.9374 9.375 15.5234L9.25 11.5234C9.23706 11.1094 9.56255 10.7629 9.97656 10.75ZM14.0244 10.75C14.4384 10.7635 14.7635 11.1105 14.75 11.5244L14.6201 15.5244C14.6066 15.9384 14.2596 16.2634 13.8457 16.25C13.4317 16.2365 13.1067 15.8896 13.1201 15.4756L13.251 11.4756C13.2645 11.0617 13.6105 10.7366 14.0244 10.75ZM10.5 5.5C10.0858 5.5 9.75 5.83579 9.75 6.25V7H14.25V6.25C14.25 5.83579 13.9142 5.5 13.5 5.5H10.5Z', fill: 'currentColor' }),
    ])
  },
})

const IconGear = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M10.6504 5.81117C10.9939 4.39628 13.0061 4.39628 13.3496 5.81117C13.5715 6.72517 14.6187 7.15891 15.4219 6.66952C16.6652 5.91193 18.0881 7.33479 17.3305 8.57815C16.8411 9.38134 17.2748 10.4285 18.1888 10.6504C19.6037 10.9939 19.6037 13.0061 18.1888 13.3496C17.2748 13.5715 16.8411 14.6187 17.3305 15.4219C18.0881 16.6652 16.6652 18.0881 15.4219 17.3305C14.6187 16.8411 13.5715 17.2748 13.3496 18.1888C13.0061 19.6037 10.9939 19.6037 10.6504 18.1888C10.4285 17.2748 9.38135 16.8411 8.57815 17.3305C7.33479 18.0881 5.91193 16.6652 6.66952 15.4219C7.15891 14.6187 6.72517 13.5715 5.81117 13.3496C4.39628 13.0061 4.39628 10.9939 5.81117 10.6504C6.72517 10.4285 7.15891 9.38134 6.66952 8.57815C5.91193 7.33479 7.33479 5.91192 8.57815 6.66952C9.38135 7.15891 10.4285 6.72517 10.6504 5.81117Z', stroke: 'currentColor', ...sw15 }),
      h('circle', { cx: 12, cy: 12, r: 2.5, stroke: 'currentColor', 'stroke-width': '1.5' }),
    ])
  },
})

const IconXmarkLarge = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M16.7198 6.21973C17.0127 5.92683 17.4874 5.92683 17.7803 6.21973C18.0732 6.51262 18.0732 6.9874 17.7803 7.28027L13.0606 12L17.7803 16.7197C18.0732 17.0126 18.0732 17.4874 17.7803 17.7803C17.4875 18.0731 17.0127 18.0731 16.7198 17.7803L12.0001 13.0605L7.28033 17.7803C6.98746 18.0731 6.51268 18.0731 6.21979 17.7803C5.92689 17.4874 5.92689 17.0126 6.21979 16.7197L10.9395 12L6.21979 7.28027C5.92689 6.98738 5.92689 6.51262 6.21979 6.21973C6.51268 5.92683 6.98744 5.92683 7.28033 6.21973L12.0001 10.9395L16.7198 6.21973Z', fill: 'currentColor' }),
    ])
  },
})

const IconLayout = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('line', { x1: 3, y1: 9, x2: 21, y2: 9, stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('line', { x1: 9, y1: 9, x2: 9, y2: 21, stroke: 'currentColor', 'stroke-width': '1.5' }),
    ])
  },
})

const IconSliders = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      // Line segments that avoid the circles (r=2, so gap from cx-2.5 to cx+2.5)
      h('path', { d: 'M4 6h1.5M10.5 6h9.5', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M4 12h9.5M18.5 12h1.5', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M4 18h2.5M11.5 18h8.5', stroke: 'currentColor', ...sw15NoJoin }),
      h('circle', { cx: 8, cy: 6, r: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('circle', { cx: 16, cy: 12, r: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }),
      h('circle', { cx: 9, cy: 18, r: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }),
    ])
  },
})

const IconClockHistory = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M12 8V12L14.5 14.5', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M3.05 11C3.27 6.06 7.19 2.13 12.13 1.91C17.4 1.67 21.83 5.9 21.99 11.13C22.16 16.67 17.73 21.25 12.13 21.25C9.5 21.25 7.12 20.22 5.38 18.55', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M3 16.5L5.38 18.55L7.5 16', stroke: 'currentColor', ...sw15 }),
    ])
  },
})

const IconRuler = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('path', { d: 'M3 10L10 3L21 14L14 21L3 10Z', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M6.5 13.5L8.5 11.5', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M9.5 10.5L10.5 9.5', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M10.5 16.5L12.5 14.5', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M13.5 13.5L14.5 12.5', stroke: 'currentColor', ...sw15 }),
    ])
  },
})

// ─── Props ────────────────────────────────────────────────────────────────────

/** What the toolbar needs from Draw mode to render its controls. */
export type DrawToolbarState = {
  active: boolean
  /** Draw is picked but the page is still live: the first press on it freezes it. */
  armed: boolean
  /** A screenshot is being taken (entering Draw, or capturing for send/copy). */
  capturing: boolean
  tool: DrawTool
  /** Shape shown on the Shapes split button when the tool isn't a shape. */
  lastShape: DrawShape
  style: DrawStyle
  /** Distinct types of the selected layers; empty when nothing is selected. */
  selectedTypes: DrawLayerType[]
  canUndo: boolean
  canRedo: boolean
  hasMarks: boolean
  /** The layers panel is open. */
  panelShown: boolean
}

export type DrawConfirmState = { kind: 'leave' | 'discard'; layers: number }

export interface AgentationToolbarProps {
  isActive: boolean
  annotations: Annotation[]
  isFrozen: boolean
  showMarkers: boolean
  isDesignMode: boolean
  /** Feedback (annotate) tool is on. */
  feedbackEnabled: boolean
  draw: DrawToolbarState
  /** Main action of the Send/Copy split button. */
  sendTarget: 'send' | 'copy'
  /** Draw mode confirm shown in the panel shell; takes precedence over every menu. */
  drawConfirm?: DrawConfirmState | null
  showSettings: boolean
  showInspect?: boolean
  inspectedElement?: HTMLElement | null
  isDarkMode: boolean
  toolbarPosition: { x: number; y: number } | null
  isDragging: boolean
  settings: ToolbarSettings
  copied: boolean
  sendState: 'idle' | 'sending' | 'sent' | 'failed'
  showEntranceAnimation: boolean
  isToolbarHidden: boolean
  isToolbarHiding?: boolean
  connectionStatus: 'disconnected' | 'connecting' | 'connected'
  endpoint?: string
  settingsPage?: 'main' | 'automations'
  designPlacementCount?: number
  rearrangeSectionCount?: number
  blankCanvas?: boolean
  version?: string
  annotationHistory?: AnnotationHistoryItem[]
  needsCopyAttention?: boolean
  isMeasurementMode?: boolean
  measurementGuideSubMode?: boolean
  isInspectMode?: boolean
  isHandoffMode?: boolean
  handoffCount?: number
  showHandoff?: boolean
  showHistory?: boolean
  showMeasureShortcuts?: boolean
  /** Layout-mode palette is open — drives a slot of the shared dropdown shell. */
  showPalette?: boolean
  annotationCount?: number
  /**
   * Trim the toolbar to feedback-only features. Hides layout, draw,
   * measurement, inspect, handoff and other dev-only buttons. Used by the
   * production FeedbackOverlay so reviewers only see annotation tools.
   */
  feedbackMode?: boolean
}

const props = defineProps<AgentationToolbarProps>()

// ─── Emits ────────────────────────────────────────────────────────────────────

const emit = defineEmits<{
  'toggle-active': []
  'toggle-freeze': []
  'toggle-markers': []
  'toggle-design-mode': []
  'toggle-feedback': []
  'draw-enter': [tool: DrawTool]
  'draw-style': [patch: Partial<DrawStyle>]
  'draw-layers': []
  'draw-undo': []
  'draw-redo': []
  'draw-discard': []
  'leave-draw': [target: 'feedback' | 'edit']
  'draw-confirm': [choice: 'keep' | 'discard' | 'send']
  'toggle-settings': []
  'toggle-inspect': []
  'copy': []
  'send': []
  'clear': []
  'close': []
  'drag-start': [event: MouseEvent | TouchEvent]
  'settings-change': [patch: Partial<ToolbarSettings>]
  'toggle-theme': []
  'hide-toolbar': []
  'settings-page-change': [page: 'main' | 'automations']
  'history-copy': [id: string]
  'history-restore': [id: string]
  'history-delete': [id: string]
  'history-clear': []
  'toggle-measurement-mode': []
  'toggle-inspect-mode': []
  'toggle-handoff-mode': []
  'toggle-handoff': []
  'toggle-history': []
  'toggle-measure-shortcuts': []
}>()

// ─── Tooltip state ────────────────────────────────────────────────────────────
//
// Tooltips render via <AgentationTooltip> (teleports to body, owns its own
// hover delay). After any toolbar button click, tooltips stay hidden until the
// cursor leaves the controls, so the clicked button's tooltip doesn't re-pop.

const tooltipsSuppressed = ref(false)

function suppressTooltips() {
  tooltipsSuppressed.value = true
}

function onControlsLeave() {
  tooltipsSuppressed.value = false
}

const isNearTop = computed(() => {
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.y < 100
})

/** Shared AgentationTooltip props; each button fills the #content slot. */
const tip = computed(() => ({
  placement: (isNearTop.value ? 'bottom' : 'top') as 'top' | 'bottom',
  delay: 200,
  disabled: tooltipsSuppressed.value,
  isDarkMode: props.isDarkMode,
  content: '',
}))

const sc = useShortcutBindings()
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const modKey = isMac ? '⌘' : 'Ctrl+'
const shiftKey = isMac ? '⇧' : 'Shift+'
const altKey = isMac ? '⌥' : 'Alt'

// ─── Items: which buttons render, in what order ──────────────────────────────

/** A toolbar item, or a control that only exists in the Draw mode toolbar. */
type SlotId = ToolbarItemId | 'draw-color' | 'draw-thickness' | 'layers' | 'undo' | 'redo' | 'discard'

const { orderedItems, isShown } = useToolbarPinning()

/** Dev-only items, hidden in feedbackMode whatever the user's settings. */
const FEEDBACK_HIDDEN = new Set<SlotId>(['edit', 'layout', 'measure', 'inspect-element', 'handoff', 'draw', 'shapes', 'text'])

/** Draw mode toolbar, fixed order; ignores the Toolbar items settings. */
const DRAW_SLOTS: readonly SlotId[] = [
  'feedback', 'edit', 'draw', 'shapes', 'text', 'draw-color', 'draw-thickness',
  'send', 'layers', 'undo', 'redo', 'discard',
]

/** Wider than one button: split buttons and the colour button (dot + ▾). */
const WIDE_SLOTS = new Set<SlotId>(['shapes', 'send', 'draw-color', 'draw-thickness'])

const visibleSlots = computed<SlotId[]>(() => {
  if (props.draw.active) {
    return props.feedbackMode ? DRAW_SLOTS.filter((id) => id !== 'edit') : [...DRAW_SLOTS]
  }
  const shown = orderedItems.value.filter((i) => isShown(i.id)).map((i) => i.id as SlotId)
  return props.feedbackMode ? shown.filter((id) => !FEEDBACK_HIDDEN.has(id)) : shown
})

function slotWidth(id: SlotId): number {
  if (id === 'send') return mainTarget.value === 'send' ? SEND_CTA_WIDTH : COPY_CTA_WIDTH
  return WIDE_SLOTS.has(id) ? SPLIT_WIDTH : BUTTON_WIDTH
}

const expandedWidth = computed(() =>
  computeToolbarWidth([
    ...visibleSlots.value.map(slotWidth),
    ...TRAILING_WIDTHS,
  ]),
)

// ─── Draw state helpers ──────────────────────────────────────────────────────

const SHAPES: ReadonlyArray<{ key: DrawShape; label: string; icon: Component }> = [
  { key: 'rect', label: 'Rectangle', icon: IconRectangle },
  { key: 'ellipse', label: 'Ellipse', icon: IconEllipse },
  { key: 'line', label: 'Line', icon: IconLine },
  { key: 'arrow', label: 'Arrow', icon: IconArrow },
]

function isShape(tool: DrawTool): tool is DrawShape {
  return tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow'
}

/** The Draw stage is open: the toolbar shows the Draw layout and Send/Copy act on the drawing. */
const inDraw = computed(() => props.draw.active)
/**
 * A Draw tool is picked, on the stage or armed on the live page. Armed keeps the
 * default toolbar (and its Send/Copy) until the first press opens the stage.
 */
const drawEngaged = computed(() => props.draw.active || props.draw.armed)
const busy = computed(() => props.draw.active && props.draw.capturing)
const currentShape = computed<DrawShape>(() => (isShape(props.draw.tool) ? props.draw.tool : props.draw.lastShape))
const currentShapeDef = computed(() => SHAPES.find((s) => s.key === currentShape.value) ?? SHAPES[0])

/** Select, marquee and zoom are keyboard-only; they light up the Draw button. */
const drawButtonActive = computed(() =>
  drawEngaged.value && ['pen', 'select', 'marquee', 'zoom'].includes(props.draw.tool),
)

const selected = computed(() => props.draw.selectedTypes)

/** Fill applies to rectangles and ellipses: selected ones, or the tool about to draw one. */
const showFill = computed(() =>
  selected.value.length > 0
    ? selected.value.some((t) => t === 'rect' || t === 'ellipse')
    : props.draw.tool === 'rect' || props.draw.tool === 'ellipse',
)

/** Thickness becomes Font size when only text is selected, or the Text tool is on with nothing selected. */
const fontSizeMode = computed(() =>
  selected.value.length > 0
    ? selected.value.every((t) => t === 'text')
    : props.draw.tool === 'text',
)

// ─── Annotation / send helpers ───────────────────────────────────────────────

const hasAnnotations = computed(() => props.annotations.length > 0)
const hasConnection = computed(() => isValidUrl(props.settings.webhookUrl) || isValidUrl(props.endpoint || ''))
const designCounts = computed(() => (props.designPlacementCount ?? 0) + (props.rearrangeSectionCount ?? 0))
const isLayoutCopy = computed(() => props.isDesignMode && !!props.blankCanvas)

const copyDisabled = computed(() => {
  if (inDraw.value) return busy.value
  return isLayoutCopy.value ? designCounts.value === 0 : !hasAnnotations.value && designCounts.value === 0
})

const sendDisabled = computed(() => {
  if (inDraw.value) return busy.value || props.sendState === 'sending'
  return !hasAnnotations.value || !hasConnection.value || props.sendState === 'sending'
})

/**
 * What the main Send/Copy button does. In Draw mode it is always Send (S): the
 * handler copies instead when no chat is connected, and Copy lives in the ▾ menu.
 * Elsewhere it follows `sendTarget`.
 */
const mainTarget = computed<'send' | 'copy'>(() => (inDraw.value ? 'send' : props.sendTarget))
const mainTargetShortcut = computed(() => sc.label(mainTarget.value))

const mainDisabled = computed(() => {
  if (inDraw.value) return busy.value || props.sendState === 'sending'
  return mainTarget.value === 'send' ? sendDisabled.value : copyDisabled.value
})

const sendStatusShowing = computed(() =>
  mainTarget.value === 'send'
    ? props.sendState === 'sent' || props.sendState === 'failed' || (inDraw.value && props.copied)
    : props.copied,
)

/** Text on the CTA: "Add to chat" or "Copy"; it reports the result in place for a moment. */
const ctaLabel = computed(() => {
  if (mainTarget.value === 'copy') return props.copied ? 'Copied' : 'Copy'
  if (inDraw.value && props.copied) return 'Copied'
  switch (props.sendState) {
    case 'sending': return 'Adding…'
    case 'sent': return 'Added'
    case 'failed': return 'Failed'
    default: return 'Add to chat'
  }
})

function sendLabel(target: 'send' | 'copy'): string {
  if (inDraw.value) return target === 'send' ? 'Add drawing to chat' : 'Copy drawing'
  if (target === 'send') return 'Add annotations to chat'
  return isLayoutCopy.value ? 'Copy layout' : 'Copy feedback'
}

const clearDisabled = computed(() => !hasAnnotations.value && designCounts.value === 0)

// ─── Toolbar menus (shapes, send, colour, thickness) ─────────────────────────
//
// Menus render in the shared AgentationPanel shell, one at a time. The open
// menu is local state; opening one closes any parent-owned dropdown, and a
// parent dropdown opening closes the menu.

type ToolbarMenuKey = 'shapes' | 'send-menu' | 'draw-color' | 'draw-thickness'

const openMenu = ref<ToolbarMenuKey | null>(null)
const rootEl = ref<HTMLElement | null>(null)

/** Panel slot keys in order; the shell slides by index when switching. */
const SLOT_ORDER = [
  'settings', 'history', 'handoff', 'measure', 'palette',
  'shapes', 'send-menu', 'draw-color', 'draw-thickness', 'draw-confirm',
] as const

function closeParentDropdowns() {
  if (props.showSettings) emit('toggle-settings')
  if (props.showHistory) emit('toggle-history')
  if (props.showHandoff) emit('toggle-handoff')
  if (props.showMeasureShortcuts) emit('toggle-measure-shortcuts')
}

function toggleMenu(key: ToolbarMenuKey) {
  suppressTooltips()
  if (props.drawConfirm) return
  if (openMenu.value === key) {
    openMenu.value = null
    return
  }
  closeParentDropdowns()
  openMenu.value = key
}

function closeMenus() {
  openMenu.value = null
}

watch(
  () => [props.showSettings, props.showHistory, props.showHandoff, props.showMeasureShortcuts],
  (open) => { if (open.some(Boolean)) openMenu.value = null },
)
watch(() => [props.isActive, props.draw.active, props.draw.armed, !!props.drawConfirm], closeMenus)

function onDocPointerDown(e: PointerEvent) {
  if (!openMenu.value) return
  const target = e.target as Node | null
  if (target && rootEl.value?.contains(target)) return
  openMenu.value = null
}

// Draw mode's own key handler closes menus (via closeMenus) on Esc; outside
// Draw mode Esc closes the menu here and stops, so it doesn't also close a panel.
function onDocKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !openMenu.value || props.draw.active || props.draw.armed) return
  e.preventDefault()
  e.stopImmediatePropagation()
  openMenu.value = null
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onDocKeyDown, true)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onDocKeyDown, true)
})

defineExpose({
  hasOpenMenu: () => openMenu.value !== null,
  closeMenus,
})

const shapeMenuItems = computed<ToolbarMenuItem[]>(() =>
  SHAPES.map((s) => ({ key: s.key, label: s.label, shortcut: sc.label(s.key) || undefined, icon: s.icon, active: drawEngaged.value && props.draw.tool === s.key })),
)

const sendMenuItems = computed<ToolbarMenuItem[]>(() => {
  if (inDraw.value) {
    return [{
      key: 'copy',
      label: sendLabel('copy'),
      disabled: copyDisabled.value,
      hint: hasConnection.value ? undefined : 'No chat connected: Send also copies. Connect MCP or a webhook in Settings.',
    }]
  }
  const other = props.sendTarget === 'send' ? 'copy' : 'send'
  if (other === 'copy') {
    return [{ key: 'copy', label: sendLabel('copy'), shortcut: inDraw.value ? undefined : sc.label('copy') || undefined, disabled: copyDisabled.value }]
  }
  return [{
    key: 'send',
    label: sendLabel('send'),
    shortcut: inDraw.value ? undefined : sc.label('send') || undefined,
    disabled: !hasConnection.value || sendDisabled.value,
    hint: hasConnection.value ? undefined : 'Connect MCP or a webhook in Settings',
  }]
})

const thicknessMenuItems = computed<ToolbarMenuItem[]>(() =>
  fontSizeMode.value
    ? DRAW_FONT_SIZES.map((size) => ({ key: String(size), label: `${size} px`, active: props.draw.style.fontSize === size }))
    : STROKE_WIDTHS.map((w) => ({ key: String(w), label: `${w} px`, lineWidth: w, active: props.draw.style.strokeWidth === w })),
)

function onShapePick(key: string) {
  openMenu.value = null
  emit('draw-enter', key as DrawShape)
}

function onSendPick(key: string) {
  openMenu.value = null
  if (key === 'send') emit('send')
  else emit('copy')
}

function onThicknessPick(key: string) {
  const value = Number(key)
  openMenu.value = null
  if (fontSizeMode.value) {
    emit('draw-style', { fontSize: value })
    return
  }
  emit('draw-enter', 'pen')
  emit('draw-style', { strokeWidth: value })
}

// ─── Active dropdown — drives the single AgentationPanel ─────────────────────

const activeDropdown = computed<(typeof SLOT_ORDER)[number] | null>(() => {
  if (!props.isActive) return null
  if (props.drawConfirm) return 'draw-confirm'
  if (openMenu.value) return openMenu.value
  if (props.showSettings) return 'settings'
  if (props.showHistory) return 'history'
  if (props.showHandoff) return 'handoff'
  if (props.showMeasureShortcuts && props.isMeasurementMode) return 'measure'
  if (props.showPalette) return 'palette'
  return null
})

const MEASURE_SHORTCUTS = [
  { label: 'Toggle guide mode', shortcut: 'G' },
  { label: 'Horizontal guide', shortcut: 'H' },
  { label: 'Vertical guide', shortcut: 'V' },
  { label: 'Hold to peek', shortcut: altKey },
  { label: 'Select all guides', shortcut: `${modKey}A` },
  { label: 'Delete selected', shortcut: isMac ? '⌫' : 'Del' },
  { label: 'Undo', shortcut: `${modKey}Z` },
  { label: 'Redo', shortcut: `${modKey}${shiftKey}Z` },
] as const

// The Send key toggles the shortcuts popover in measurement mode (instead of Send)
function handleMeasureShortcutKey(e: KeyboardEvent) {
  if (!props.isMeasurementMode || props.draw.active) return
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
  if (sc.actionFor(e, 'toolbar') === 'send') {
    e.preventDefault()
    e.stopImmediatePropagation()
    emit('toggle-measure-shortcuts')
  }
}

onMounted(() => document.addEventListener('keydown', handleMeasureShortcutKey, true))
onUnmounted(() => document.removeEventListener('keydown', handleMeasureShortcutKey, true))

// ─── Computed helpers ─────────────────────────────────────────────────────────

// Enable Vue component inspection only when Vue's dev-only instance bridge is present.
const isDevMode = ref(false)
onMounted(() => {
  requestAnimationFrame(() => {
    resetDetectionCache()
    isDevMode.value = detectAvailableMethod() === 'vueParentComponent'
  })
})

const historyCount = computed(() => props.annotationHistory?.length ?? 0)

// When null (default bottom-right position), the panel shows above the toolbar.
const isNearBottom = computed(() => {
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.y < 230
})

const isNearRightEdge = computed(() => {
  if (!props.toolbarPosition) return false
  return typeof window !== 'undefined' && props.toolbarPosition.x > window.innerWidth - 120
})

const isNearLeftEdge = computed(() => {
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.x < 120
})

const toolbarStyle = computed(() => {
  if (!props.toolbarPosition) return undefined
  return {
    left: `${props.toolbarPosition.x}px`,
    top: `${props.toolbarPosition.y}px`,
    right: 'auto',
    bottom: 'auto',
  }
})

// ─── Handlers ─────────────────────────────────────────────────────────────────

function handleToggleActive() {
  if (!props.isDragging) {
    emit('toggle-active')
  }
}

/** Every plain button click: hide tooltips and close any open toolbar menu. */
function handleButton(action: () => void) {
  suppressTooltips()
  openMenu.value = null
  action()
}

function onFeedbackClick() {
  handleButton(() => (drawEngaged.value ? emit('leave-draw', 'feedback') : emit('toggle-feedback')))
}

function onEditClick() {
  handleButton(() => (drawEngaged.value ? emit('leave-draw', 'edit') : emit('toggle-inspect')))
}

function onSendMain() {
  handleButton(() => (mainTarget.value === 'send' ? emit('send') : emit('copy')))
}
</script>

<template>
  <div
    v-if="!isToolbarHidden"
    ref="rootEl"
    class="toolbar"
    data-feedback-toolbar
    data-agentation-toolbar
    :style="[toolbarStyle, { '--toolbar-expanded-width': expandedWidth + 'px' }]"
  >
    <!-- Morphing pill container -->
    <div
      :class="[
        'toolbar-container',
        'ag-toolbar-pill',
        isActive ? 'expanded' : 'collapsed',
        showEntranceAnimation ? 'entrance' : '',
        isToolbarHiding ? 'hiding' : '',
      ]"
      :data-busy="busy || undefined"
      :data-capturing="draw.capturing || undefined"
      @mousedown="(e: MouseEvent) => emit('drag-start', e)"
      @click="!isActive ? handleToggleActive() : undefined"
      :role="!isActive ? 'button' : undefined"
      :tabindex="!isActive ? 0 : -1"
      :title="!isActive ? 'Open Agentation (⇧⌥A)' : undefined"
    >
      <!-- Toggle content: visible when collapsed -->
      <div :class="['toggle-content', 'ag-toolbar-toggle', !isActive ? 'visible' : 'hidden']">
        <IconListSparkle :size="24" />
        <span
          v-if="hasAnnotations"
          :class="['badge', isActive ? 'fade-out' : '', showEntranceAnimation ? 'entrance' : '']"
        >
          {{ annotations.length }}
        </span>
      </div>

      <!-- Controls content: visible when expanded. Normal mode renders the
           user's shown items in their order; Draw mode a fixed set. -->
      <div
        :class="['controls-content', 'ag-toolbar-controls', isActive ? 'visible' : 'hidden']"
        @mouseleave="onControlsLeave"
      >
        <template v-for="id in visibleSlots" :key="id">
          <!-- Feedback -->
          <AgentationTooltip
            v-if="id === 'feedback'"
            v-bind="tip"
            :class="['button-wrapper', isNearLeftEdge ? 'button-wrapper-align-left' : '']"
          >
            <button
              class="control-button"
              data-toolbar-item="feedback"
              :data-active="feedbackEnabled && !showInspect && !drawEngaged"
              :disabled="!isActive || busy"
              @click.stop="onFeedbackClick"
            >
              <IconFeedback :size="22" />
            </button>
            <template #content>
              Feedback
              <span v-if="sc.label('feedback')" class="shortcut">{{ sc.label('feedback') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Edit (CSS property editor) -->
          <AgentationTooltip v-else-if="id === 'edit'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="edit"
              :data-active="!!showInspect && !drawEngaged"
              :disabled="!isActive || busy"
              @click.stop="onEditClick"
            >
              <IconSliders :size="20" />
            </button>
            <template #content>
              Edit
              <span v-if="sc.label('edit')" class="shortcut">{{ sc.label('edit') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Draw (pen) -->
          <AgentationTooltip v-else-if="id === 'draw'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="draw"
              :data-active="drawButtonActive"
              :disabled="!isActive || busy"
              @click.stop="handleButton(() => emit('draw-enter', 'pen'))"
            >
              <IconPen :size="22" />
            </button>
            <template #content>
              Draw
              <span v-if="sc.label('pen')" class="shortcut">{{ sc.label('pen') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Shapes: main draws the current/last shape, ▾ picks one -->
          <div
            v-else-if="id === 'shapes'"
            class="split-button"
            :data-open="openMenu === 'shapes' || undefined"
          >
            <AgentationTooltip v-bind="tip" class="button-wrapper">
              <button
                class="control-button split-main"
                data-toolbar-item="shapes"
                :data-active="drawEngaged && isShape(draw.tool)"
                :disabled="!isActive || busy"
                @click.stop="handleButton(() => emit('draw-enter', currentShape))"
              >
                <IconShape :shape="currentShape" :size="22" />
              </button>
              <template #content>
                {{ currentShapeDef.label }}
                <span v-if="sc.label(currentShape)" class="shortcut">{{ sc.label(currentShape) }}</span>
              </template>
            </AgentationTooltip>
            <button
              class="split-chevron"
              aria-label="Choose shape"
              :disabled="!isActive || busy"
              @click.stop="toggleMenu('shapes')"
            >
              <IconChevronDown />
            </button>
          </div>

          <!-- Text -->
          <AgentationTooltip v-else-if="id === 'text'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="text"
              :data-active="drawEngaged && draw.tool === 'text'"
              :disabled="!isActive || busy"
              @click.stop="handleButton(() => emit('draw-enter', 'text'))"
            >
              <IconText :size="22" />
            </button>
            <template #content>
              Text
              <span v-if="sc.label('text')" class="shortcut">{{ sc.label('text') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Colour (Draw mode): one wide button, dot + ▾ -->
          <AgentationTooltip v-else-if="id === 'draw-color'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button wide-button"
              data-toolbar-item="draw-color"
              :data-active="openMenu === 'draw-color'"
              :disabled="busy"
              aria-label="Colour"
              @click.stop="toggleMenu('draw-color')"
            >
              <IconColorDot :color="draw.style.color" :size="22" />
              <IconChevronDown class="wide-chevron" />
            </button>
            <template #content>Colour</template>
          </AgentationTooltip>

          <!-- Thickness / Font size (Draw mode): main picks the pen, ▾ the size -->
          <div
            v-else-if="id === 'draw-thickness'"
            class="split-button"
            :data-open="openMenu === 'draw-thickness' || undefined"
          >
            <AgentationTooltip v-bind="tip" class="button-wrapper">
              <button
                class="control-button split-main"
                data-toolbar-item="draw-thickness"
                :disabled="busy"
                @click.stop="handleButton(() => emit('draw-enter', 'pen'))"
              >
                <IconThickness
                  :size="22"
                  :width="fontSizeMode ? undefined : draw.style.strokeWidth"
                  :label="fontSizeMode ? String(draw.style.fontSize) : undefined"
                />
              </button>
              <template #content>
                {{ fontSizeMode ? 'Font size' : 'Thickness' }}
                <span class="shortcut">{{ fontSizeMode ? draw.style.fontSize : draw.style.strokeWidth }} px</span>
              </template>
            </AgentationTooltip>
            <button
              class="split-chevron"
              :aria-label="fontSizeMode ? 'Choose font size' : 'Choose thickness'"
              :disabled="busy"
              @click.stop="toggleMenu('draw-thickness')"
            >
              <IconChevronDown />
            </button>
          </div>

          <!-- Send / Copy: main runs Send (Draw) or sendTarget, ▾ offers the other -->
          <div
            v-else-if="id === 'send'"
            :class="['split-button', 'send-cta']"
            :data-target="mainTarget"
            :data-open="openMenu === 'send-menu' || undefined"
            :data-attention="mainTarget === 'copy' && needsCopyAttention && !copied && !inDraw"
          >
            <AgentationTooltip v-bind="tip" class="button-wrapper">
              <button
                :class="['control-button', 'split-main', 'send-cta-main', sendStatusShowing ? 'status-showing' : '']"
                data-toolbar-item="send"
                data-no-hover="true"
                :disabled="mainDisabled"
                @click.stop="onSendMain"
              >
                <span class="send-cta-label">{{ ctaLabel }}</span>
                <span
                  v-if="mainTarget === 'send' && !inDraw && hasAnnotations && sendState === 'idle'"
                  class="button-badge"
                >
                  {{ annotations.length }}
                </span>
              </button>
              <template #content>
                {{ sendLabel(mainTarget) }}
                <span v-if="mainTargetShortcut" class="shortcut">{{ mainTargetShortcut }}</span>
                <span v-if="inDraw && !hasConnection" class="tooltip-note">No chat connected, copies instead</span>
              </template>
            </AgentationTooltip>
            <button
              :class="['split-chevron', 'send-cta-chevron']"
              :aria-label="mainTarget === 'send' ? 'More send options' : 'More copy options'"
              :disabled="!isActive || busy"
              @click.stop="toggleMenu('send-menu')"
            >
              <IconChevronDown />
            </button>
          </div>

          <!-- Show/Hide markers -->
          <AgentationTooltip v-else-if="id === 'markers'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="markers"
              :disabled="!hasAnnotations || isDesignMode"
              @click.stop="handleButton(() => emit('toggle-markers'))"
            >
              <IconEyeAnimated :size="24" :is-open="showMarkers" />
            </button>
            <template #content>
              {{ showMarkers ? 'Hide markers' : 'Show markers' }}
              <span v-if="sc.label('markers')" class="shortcut">{{ sc.label('markers') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Clear all -->
          <AgentationTooltip v-else-if="id === 'clear'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="clear"
              :disabled="clearDisabled"
              data-danger
              @click.stop="handleButton(() => emit('clear'))"
            >
              <IconTrashAlt :size="24" />
            </button>
            <template #content>
              Clear all
              <span v-if="sc.label('clear')" class="shortcut">{{ sc.label('clear') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Layout mode -->
          <AgentationTooltip v-else-if="id === 'layout'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="layout"
              :data-active="isDesignMode"
              @click.stop="handleButton(() => emit('toggle-design-mode'))"
            >
              <IconLayout :size="21" />
            </button>
            <template #content>
              {{ isDesignMode ? 'Exit layout mode' : 'Layout mode' }}
              <span v-if="sc.label('layout')" class="shortcut">{{ sc.label('layout') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Pause/Resume animations -->
          <AgentationTooltip v-else-if="id === 'freeze'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="freeze"
              :data-active="isFrozen"
              @click.stop="handleButton(() => emit('toggle-freeze'))"
            >
              <IconPausePlayAnimated :size="24" :is-paused="isFrozen" />
            </button>
            <template #content>
              {{ isFrozen ? 'Resume animations' : 'Pause animations' }}
              <span v-if="sc.label('pause')" class="shortcut">{{ sc.label('pause') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Measurement mode -->
          <AgentationTooltip v-else-if="id === 'measure'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="measure"
              :data-active="isMeasurementMode"
              data-measure-shortcuts-button
              @click.stop="handleButton(() => {
                if (isMeasurementMode) emit('toggle-measure-shortcuts')
                else emit('toggle-measurement-mode')
              })"
            >
              <IconRuler :size="20" />
            </button>
            <template #content>
              {{ isMeasurementMode
                ? (measurementGuideSubMode ? 'Guide mode (G to switch)' : `Measure (${sc.label('send') || 'send key'} for shortcuts)`)
                : 'Measure' }}
              <span v-if="sc.label('measure')" class="shortcut">{{ sc.label('measure') }}</span>
            </template>
          </AgentationTooltip>

          <!-- Inspect element (shared with the prod toolbar) -->
          <ToolbarItemInspect
            v-else-if="id === 'inspect-element'"
            :active="!!isInspectMode"
            :disabled="!isActive"
            :placement="tip.placement"
            :tooltip-disabled="tooltipsSuppressed"
            :is-dark-mode="isDarkMode"
            @click="handleButton(() => emit('toggle-inspect-mode'))"
          >
            <template #tooltip>
              Inspect element
              <span v-if="sc.label('inspect-element')" class="shortcut">{{ sc.label('inspect-element') }}</span>
            </template>
          </ToolbarItemInspect>

          <!-- Handoff notes (shared with the prod toolbar) -->
          <ToolbarItemHandoff
            v-else-if="id === 'handoff'"
            :active="!!(isHandoffMode || showHandoff)"
            :disabled="!isActive"
            :count="handoffCount ?? 0"
            :placement="tip.placement"
            :tooltip-disabled="tooltipsSuppressed"
            :is-dark-mode="isDarkMode"
            @click="handleButton(() => {
              if (isHandoffMode) emit('toggle-handoff')
              else emit('toggle-handoff-mode')
            })"
          >
            <template #tooltip>
              {{ isHandoffMode
                ? (showHandoff ? 'Hide handoff notes' : 'Show handoff notes')
                : 'Handoff notes' }}
              <span v-if="sc.label('handoff')" class="shortcut">{{ sc.label('handoff') }}</span>
            </template>
          </ToolbarItemHandoff>

          <!-- History -->
          <AgentationTooltip v-else-if="id === 'history'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="history"
              :data-active="showHistory"
              data-history-button
              @click.stop="handleButton(() => emit('toggle-history'))"
            >
              <IconClockHistory :size="20" />
              <span v-if="historyCount > 0" class="button-badge">{{ historyCount }}</span>
            </button>
            <template #content>Annotation history</template>
          </AgentationTooltip>

          <!-- Layers / Undo / Redo / Discard (Draw mode) -->
          <AgentationTooltip v-else-if="id === 'layers'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="layers"
              :data-active="draw.panelShown"
              :aria-pressed="draw.panelShown"
              :disabled="busy"
              @click.stop="handleButton(() => emit('draw-layers'))"
            >
              <IconLayers :size="22" />
            </button>
            <template #content>{{ draw.panelShown ? 'Hide layers' : 'Show layers' }}</template>
          </AgentationTooltip>

          <AgentationTooltip v-else-if="id === 'undo'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="undo"
              :disabled="!draw.canUndo || busy"
              @click.stop="handleButton(() => emit('draw-undo'))"
            >
              <IconUndo :size="22" />
            </button>
            <template #content>
              Undo
              <span class="shortcut">{{ modKey }}Z</span>
            </template>
          </AgentationTooltip>

          <AgentationTooltip v-else-if="id === 'redo'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="redo"
              :disabled="!draw.canRedo || busy"
              @click.stop="handleButton(() => emit('draw-redo'))"
            >
              <IconRedo :size="22" />
            </button>
            <template #content>
              Redo
              <span class="shortcut">{{ modKey }}{{ shiftKey }}Z</span>
            </template>
          </AgentationTooltip>

          <AgentationTooltip v-else-if="id === 'discard'" v-bind="tip" class="button-wrapper">
            <button
              class="control-button"
              data-toolbar-item="discard"
              :disabled="!draw.hasMarks || busy"
              data-danger
              @click.stop="handleButton(() => emit('draw-discard'))"
            >
              <IconTrashAlt :size="24" />
            </button>
            <template #content>Discard drawing</template>
          </AgentationTooltip>
        </template>

        <!-- Settings: always shown -->
        <AgentationTooltip v-bind="tip" class="button-wrapper" content="Settings">
          <button
            class="control-button"
            data-toolbar-item="settings"
            :disabled="busy"
            @click.stop="handleButton(() => emit('toggle-settings'))"
          >
            <IconGear :size="24" />
          </button>
          <!-- MCP connection indicator -->
          <span
            v-if="endpoint && connectionStatus !== 'disconnected'"
            :class="['mcp-indicator', connectionStatus, showSettings ? 'hidden' : '']"
            :title="connectionStatus === 'connected' ? 'MCP Connected' : 'MCP Connecting...'"
          />
        </AgentationTooltip>

        <div class="divider" />

        <!-- Close: the only way to collapse the toolbar -->
        <AgentationTooltip
          v-bind="tip"
          :class="['button-wrapper', isNearRightEdge ? 'button-wrapper-align-right' : '']"
        >
          <button
            class="control-button"
            data-toolbar-item="close"
            @click.stop="handleButton(() => emit('close'))"
          >
            <IconXmarkLarge :size="24" />
          </button>
          <template #content>
            Close
            <span v-if="sc.label('toggle-toolbar')" class="shortcut">{{ sc.label('toggle-toolbar') }}</span>
          </template>
        </AgentationTooltip>
      </div>

      <!-- Single shared shell hosts ALL toolbar dropdowns and menus. Content
           swaps inside AgentationPanel — chrome and animation defined once.
           v-if on `isActive` so deactivating UNMOUNTS the panel immediately. -->
      <AgentationPanel
        v-if="isActive"
        :active-key="activeDropdown"
        :slot-order="SLOT_ORDER"
        :near-bottom="isNearBottom"
        :is-light="!isDarkMode"
      >
        <template #palette>
          <!-- Layout-mode palette, filled from Agentation.vue -->
          <slot name="palette" />
        </template>

        <template #settings>
          <SettingsPanel
            :settings="settings"
            :is-dark-mode="isDarkMode"
            :is-dev-mode="isDevMode"
            :connection-status="connectionStatus"
            :endpoint="endpoint"
            :settings-page="settingsPage ?? 'main'"
            :version="version"
            @update:settings="(patch) => emit('settings-change', patch)"
            @toggle-theme="emit('toggle-theme')"
            @hide-toolbar="emit('hide-toolbar')"
            @settings-page-change="(page) => emit('settings-page-change', page)"
          />
        </template>

        <template #history>
          <AnnotationHistoryDropdown
            :history="annotationHistory ?? []"
            :current-annotation-count="annotationCount ?? 0"
            @copy="(id) => { emit('history-copy', id) }"
            @restore="(id) => { emit('history-restore', id) }"
            @delete="(id) => { emit('history-delete', id) }"
            @clear-all="emit('history-clear')"
            @close="emit('toggle-history')"
          />
        </template>

        <template #handoff>
          <!-- HandoffPanel content lives in Agentation.vue -->
          <slot name="handoff" />
        </template>

        <template #measure>
          <div class="measure-panel" data-agentation-root>
            <div class="more-header">
              <span class="more-title">Measurement shortcuts</span>
            </div>
            <div class="more-divider" />
            <div class="more-list">
              <div v-for="(item, idx) in MEASURE_SHORTCUTS" :key="idx" class="more-row">
                <span class="more-label">{{ item.label }}</span>
                <span class="more-kbd">{{ item.shortcut }}</span>
              </div>
            </div>
          </div>
        </template>

        <template #shapes>
          <ToolbarMenuList title="Shapes" :items="shapeMenuItems" @select="onShapePick" />
        </template>

        <template #send-menu>
          <ToolbarMenuList
            :title="mainTarget === 'send' ? 'Instead of adding to chat' : 'Instead of copying'"
            :items="sendMenuItems"
            @select="onSendPick"
          />
        </template>

        <template #draw-color>
          <ToolbarDrawColor
            :color="draw.style.color"
            :fill="draw.style.fill"
            :show-fill="showFill"
            @pick="(color) => emit('draw-style', { color })"
            @fill="(fill) => emit('draw-style', { fill })"
          />
        </template>

        <template #draw-thickness>
          <ToolbarMenuList
            :title="fontSizeMode ? 'Font size' : 'Thickness'"
            :items="thicknessMenuItems"
            @select="onThicknessPick"
          />
        </template>

        <template #draw-confirm>
          <ToolbarDrawConfirm
            v-if="drawConfirm"
            :kind="drawConfirm.kind"
            :layers="drawConfirm.layers"
            :send-target="sendTarget"
            @choose="(choice) => emit('draw-confirm', choice)"
          />
        </template>
      </AgentationPanel>

      <!-- Inspect / CSS property editor popover (filled from Agentation.vue via named slot) -->
      <slot name="inspect-panel" :toolbar-near-bottom="isNearBottom" />
    </div>

    <!-- Drag handle (only visible when expanded) -->
    <div
      v-if="isActive"
      class="drag-handle"
      @mousedown.stop="(e) => emit('drag-start', e)"
      @touchstart.stop="(e) => emit('drag-start', e)"
      title="Drag to reposition"
    />
  </div>
</template>

<style scoped>
/* =============================================================================
   Animation keyframes
   ============================================================================= */

@keyframes badgeEnter {
  from {
    opacity: 0;
    transform: scale(0);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes pulseAttention {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(var(--agentation-accent-rgb, 0, 136, 255), 0.4);
    transform: scale(1);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(var(--agentation-accent-rgb, 0, 136, 255), 0);
    transform: scale(1.08);
  }
}

@keyframes mcpIndicatorPulseConnected {
  0%, 100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-green) 50%, transparent);
  }
  50% {
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--agentation-color-green) 0%, transparent);
  }
}

@keyframes mcpIndicatorPulseConnecting {
  0%, 100% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--agentation-color-yellow) 50%, transparent);
  }
  50% {
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--agentation-color-yellow) 0%, transparent);
  }
}

/* =============================================================================
   Toolbar root
   ============================================================================= */

/* Protect stroke-based icons from host page svg { fill: currentColor } rules */
.toolbar svg[fill="none"] {
  fill: none !important;
}

.toolbar svg[fill="none"] :not([fill]) {
  fill: none !important;
}

.toolbar {
  position: fixed;
  bottom: 1.25rem;
  right: 1.25rem;
  width: var(--toolbar-expanded-width, 375px);
  z-index: var(--ag-z-toolbar, 100010);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: none;
  transition: left 0s, top 0s, right 0s, bottom 0s;
}

/* Positional defaults with zero specificity so consumer class can override */
:where(.toolbar) {
  bottom: 1.25rem;
  right: 1.25rem;
}

/* =============================================================================
   Toolbar container (morphing pill)
   ============================================================================= */

.toolbar-container {
  position: relative;
  user-select: none;
  margin-left: auto;
  align-self: flex-end;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #1a1a1a;
  color: #fff;
  border: none;
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.2),
    0 4px 16px rgba(0, 0, 0, 0.1);
  pointer-events: auto;

  &.hiding {
    pointer-events: none;
  }

  &.collapsed {
    width: 44px;
    height: 44px;
    border-radius: 22px;
    padding: 0;
    cursor: pointer;

    svg {
      margin-top: -1px;
    }

    &:hover {
      background: #2a2a2a;
    }
  }

  &.expanded {
    height: 44px;
    border-radius: 1.5rem;
    padding: 0.375rem;
    width: var(--toolbar-expanded-width, 411px);
  }

  &[data-busy] {
    cursor: progress;
  }

  /* Entering Draw takes a few seconds (the page is screenshotted first); pulse so the key press visibly registered. */
  &[data-capturing] {
    cursor: progress;
    animation: capturePulse 0.9s ease-in-out infinite;
  }
}

@keyframes capturePulse {
  0%,
  100% {
    box-shadow:
      0 2px 8px rgba(0, 0, 0, 0.2),
      0 4px 16px rgba(0, 0, 0, 0.1),
      0 0 0 0 rgba(255, 255, 255, 0.55);
  }
  50% {
    box-shadow:
      0 2px 8px rgba(0, 0, 0, 0.2),
      0 4px 16px rgba(0, 0, 0, 0.1),
      0 0 0 6px rgba(255, 255, 255, 0);
  }
}

/* =============================================================================
   Toggle content (collapsed icon + badge)
   ============================================================================= */

.toggle-content {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* =============================================================================
   Controls content (expanded buttons row)
   ============================================================================= */

.controls-content {
  z-index: 2;
}

/* =============================================================================
   Badge (annotation count on collapsed pill)
   ============================================================================= */

.badge {
  position: absolute;
  top: -13px;
  right: -13px;
  user-select: none;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background-color: var(--agentation-color-accent);
  color: white;
  font-size: 0.625rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    0 1px 3px rgba(0, 0, 0, 0.15),
    inset 0 0 0 1px rgba(255, 255, 255, 0.04);
  opacity: 1;
  transition:
    transform 0.3s ease,
    opacity 0.2s ease;
  transform: scale(1);

  &.fade-out {
    opacity: 0;
    transform: scale(0);
    pointer-events: none;
  }

  &.entrance {
    animation: badgeEnter 0.3s cubic-bezier(0.34, 1.2, 0.64, 1) 0.4s both;
  }
}

/* =============================================================================
   Control buttons
   ============================================================================= */

.handoff-count-badge {
  position: absolute;
  top: 2px;
  right: 2px;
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
  pointer-events: none;
  /* Ring matches the toolbar surface so the badge reads as cut-out, not a
     floating pill. Dark default; light override below. */
  box-shadow: 0 0 0 1.5px #1a1a1a;
}

[data-agentation-theme="light"] .handoff-count-badge {
  box-shadow: 0 0 0 1.5px #fff;
}

.control-button {
  position: relative;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.85);
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    transform 0.1s ease,
    opacity 0.2s ease;

  &:hover:not(:disabled):not([data-active="true"]):not([data-failed="true"]):not([data-auto-sync="true"]):not([data-error="true"]):not([data-no-hover="true"]) {
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
  }

  &:active:not(:disabled) {
    transform: scale(0.92);
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  &[data-active="true"] {
    color: var(--agentation-color-blue);
    background-color: color-mix(in srgb, var(--agentation-color-blue) 25%, transparent);
  }

  &[data-error="true"] {
    color: var(--agentation-color-red);
    background-color: color-mix(in srgb, var(--agentation-color-red) 25%, transparent);
  }

  &[data-danger]:hover:not(:disabled):not([data-active="true"]):not([data-failed="true"]) {
    background-color: color-mix(in srgb, var(--agentation-color-red) 25%, transparent);
    color: var(--agentation-color-red);
  }

  &[data-no-hover="true"],
  &.status-showing {
    cursor: default;
    pointer-events: none;
    background: transparent !important;
  }

  &[data-auto-sync="true"] {
    color: var(--agentation-color-green);
    background: transparent;
    cursor: default;
  }

  &[data-failed="true"] {
    color: var(--agentation-color-red);
    background-color: color-mix(in srgb, var(--agentation-color-red) 25%, transparent);
  }

  &[data-attention="true"] {
    animation: pulseAttention 1.5s ease-in-out infinite;

    @media (prefers-reduced-motion: reduce) {
      animation: none;
      outline: 2px solid var(--agentation-color-accent, var(--agentation-color-blue));
      outline-offset: 2px;
    }
  }
}

/* =============================================================================
   Button badge (count dot on button)
   ============================================================================= */

.button-badge {
  position: absolute;
  top: 0px;
  right: 0px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background-color: var(--agentation-color-accent);
  color: white;
  font-size: 0.625rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    0 0 0 2px #1a1a1a,
    0 1px 3px rgba(0, 0, 0, 0.2);
  pointer-events: none;

  [data-agentation-theme="light"] & {
    box-shadow:
      0 0 0 2px #fff,
      0 1px 3px rgba(0, 0, 0, 0.2);
  }
}

/* =============================================================================
   MCP connection indicator
   ============================================================================= */

.mcp-indicator {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  pointer-events: none;
  transition:
    background-color 0.3s ease,
    opacity 0.15s ease,
    transform 0.15s ease;
  opacity: 1;
  transform: scale(1);

  &.connected {
    background-color: var(--agentation-color-green);
    animation: mcpIndicatorPulseConnected 2.5s ease-in-out infinite;
  }

  &.connecting {
    background-color: var(--agentation-color-yellow);
    animation: mcpIndicatorPulseConnecting 1.5s ease-in-out infinite;
  }

  &.hidden {
    opacity: 0;
    transform: scale(0);
    animation: none;
  }
}

/* =============================================================================
   Button wrappers + tooltips
   ============================================================================= */

.button-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Shortcut chip rendered inside AgentationTooltip's #content slot. */
.shortcut {
  margin-left: 4px;
  opacity: 0.5;
}

/* Second line in a tooltip, e.g. what Send does when nothing is connected. */
.tooltip-note {
  display: block;
  margin-top: 2px;
  opacity: 0.55;
}

/* button-wrapper-align-left / -align-right used to flip the legacy tooltip's
   horizontal anchor near the toolbar's edges. Tooltips are now portaled via
   AgentationTooltip and position themselves around the trigger automatically,
   so the alignment classes are kept ONLY so existing v-bind expressions stay
   valid — they are intentionally empty. */
.button-wrapper-align-left,
.button-wrapper-align-right {
  /* no-op */
}

/* =============================================================================
   Split buttons (main part + ▾) and the wide colour button.
   Widths must match SPLIT_WIDTH in use-toolbar-pinning.ts.
   ============================================================================= */

.split-button {
  position: relative;
  display: flex;
  align-items: center;
  width: 48px;
  height: 34px;
  border-radius: 17px;
  transition: background-color 0.15s ease;

  &:hover:has(.split-chevron:hover:not(:disabled)),
  &[data-open] {
    background: rgba(255, 255, 255, 0.08);
  }
}

.split-chevron {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 0 17px 17px 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.55);
  cursor: pointer;
  transition: color 0.15s ease;

  &:hover:not(:disabled),
  [data-open] > & {
    color: #fff;
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  & svg {
    margin-left: -3px;
  }
}

.control-button.wide-button {
  width: 48px;
  border-radius: 17px;
  gap: 0;
  padding-left: 4px;
}

.wide-chevron {
  margin-left: -1px;
  opacity: 0.55;
}

/* =============================================================================
   Divider
   ============================================================================= */

.divider {
  width: 1px;
  height: 12px;
  background: rgba(255, 255, 255, 0.15);
  margin: 0 0.125rem;
}

/* =============================================================================
   Drag handle
   ============================================================================= */

.drag-handle {
  position: absolute;
  inset: 0;
  cursor: grab;
  pointer-events: auto;
  z-index: 0;
  border-radius: inherit;

  &:active {
    cursor: grabbing;
  }
}

/* =============================================================================
   Light mode overrides
   ============================================================================= */

[data-agentation-theme="light"] {
  .toolbar-container {
    background: #fff;
    color: rgba(0, 0, 0, 0.85);
    box-shadow:
      0 2px 8px rgba(0, 0, 0, 0.08),
      0 4px 16px rgba(0, 0, 0, 0.06),
      0 0 0 1px rgba(0, 0, 0, 0.04);

    &.collapsed:hover {
      background: #f5f5f5;
    }
  }

  .control-button {
    color: rgba(0, 0, 0, 0.5);

    &:hover:not(:disabled):not([data-active="true"]):not([data-failed="true"]):not([data-auto-sync="true"]):not([data-error="true"]):not([data-no-hover="true"]) {
      background: rgba(0, 0, 0, 0.06);
      color: rgba(0, 0, 0, 0.85);
    }

    &[data-active="true"] {
      color: var(--agentation-color-blue);
      background: color-mix(in srgb, var(--agentation-color-blue) 15%, transparent);
    }

    &[data-error="true"] {
      color: var(--agentation-color-red);
      background: color-mix(in srgb, var(--agentation-color-red) 15%, transparent);
    }

    &[data-danger]:hover:not(:disabled):not([data-active="true"]):not([data-failed="true"]) {
      color: var(--agentation-color-red);
      background: color-mix(in srgb, var(--agentation-color-red) 15%, transparent);
    }

    &[data-auto-sync="true"] {
      color: var(--agentation-color-green);
      background: transparent;
    }

    &[data-failed="true"] {
      color: var(--agentation-color-red);
      background: color-mix(in srgb, var(--agentation-color-red) 15%, transparent);
    }
  }

  .divider {
    background: rgba(0, 0, 0, 0.1);
  }

  .split-button:hover:has(.split-chevron:hover:not(:disabled)),
  .split-button[data-open] {
    background: rgba(0, 0, 0, 0.05);
  }

  .split-chevron {
    color: rgba(0, 0, 0, 0.45);

    &:hover:not(:disabled),
    [data-open] > & {
      color: rgba(0, 0, 0, 0.85);
    }
  }
}

/* ───────────── Inline panel content (more / measure shortcuts) ───────────── */

.measure-panel {
  padding: 0 var(--ag-space-4);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.more-header {
  display: flex;
  align-items: center;
  height: var(--ag-space-6);
}

.more-title {
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: -0.0094em;
  color: #fff;

  [data-agentation-theme="light"] & {
    color: #E5484D;
  }
}

.more-divider {
  margin-block: var(--ag-space-2);
  width: 100%;
  height: 1px;
  background: rgb(255 255 255 / 0.07);

  [data-agentation-theme="light"] & {
    background: rgb(26 26 26 / 0.07);
  }
}

.more-list {
  display: flex;
  flex-direction: column;
}

.more-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
  cursor: default;
}

.more-label {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  font-weight: 400;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.more-kbd {
  flex-shrink: 0;
  font-size: 11px;
  opacity: 0.5;
  font-family: system-ui, sans-serif;
}


/* =============================================================================
   Add to chat: the primary call to action, a labelled pill with ▾ for Copy.
   Last in the sheet so it wins over the light-mode button rules above.
   Widths must match SEND_CTA_WIDTH in use-toolbar-pinning.ts.
   ============================================================================= */

.split-button.send-cta {
  width: 112px;
  border-radius: 4px;
  background: var(--agentation-color-blue);
  transition: filter 0.15s ease;

  &[data-target="copy"] {
    width: 86px;
  }

  &[data-attention="true"] {
    animation: pulseAttention 1.5s ease-in-out infinite;

    @media (prefers-reduced-motion: reduce) {
      animation: none;
      outline: 2px solid var(--agentation-color-accent, var(--agentation-color-blue));
      outline-offset: 2px;
    }
  }

  &:hover:not(:has(:disabled)),
  &[data-open] {
    background: var(--agentation-color-blue);
    filter: brightness(1.1);
  }

  &:has(.send-cta-main:disabled) {
    opacity: 0.45;
  }
}

.split-button.send-cta .send-cta-main {
  width: 90px;
  height: 34px;
  border-radius: 4px 0 0 4px;
  background: transparent;
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  opacity: 1;
}

.split-button.send-cta[data-target="copy"] .send-cta-main {
  width: 64px;
}

.split-button.send-cta .send-cta-label {
  display: block;
}

.split-button.send-cta .split-chevron.send-cta-chevron {
  width: 22px;
  border-radius: 0 4px 4px 0;
  border-left: 1px solid rgb(255 255 255 / 0.35);
  color: #fff;
  opacity: 1;

  & svg {
    margin-left: 0;
  }
}

.split-button.send-cta .split-chevron.send-cta-chevron:disabled {
  opacity: 0.6;
}
</style>
