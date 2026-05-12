<script setup lang="ts">
// =============================================================================
// AgentationToolbar — Floating pill-shaped toolbar
// =============================================================================
// Renders the main toolbar pill with collapse/expand toggle, control buttons,
// tooltips (850ms hover delay), drag handle, and settings slide-out.

import { ref, computed, watch, onMounted, onUnmounted, h, defineComponent } from 'vue'
import type { Annotation } from '../types'
import type { ToolbarSettings } from './SettingsPanel.vue'
import type { AnnotationHistoryItem } from '../utils/storage'
import { isValidUrl } from '../composables/use-orchestrator-actions'
import { detectAvailableMethod, resetDetectionCache } from '../utils/vue-detection'
import { useToolbarPinning, TOOLBAR_ITEMS, type ToolbarItemId } from '../composables/use-toolbar-pinning'
import SettingsPanel from './SettingsPanel.vue'
import AnnotationHistoryDropdown from './AnnotationHistoryDropdown.vue'
import AgentationPanel from './AgentationPanel.vue'
import AgentationTooltip from './AgentationTooltip.vue'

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

const IconCopyAnimated = defineComponent({
  props: { size: { type: Number, default: 24 }, copied: { type: Boolean, default: false }, tint: { type: String, default: undefined } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none', style: props.tint ? { color: props.tint, transition: 'color 0.3s ease' } : undefined }, [
      // Copy icon
      h('g', { class: `${iconStyles.iconState} ${props.copied ? iconStyles.hiddenScaled : iconStyles.visibleScaled}` }, [
        h('path', { d: 'M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z', stroke: 'currentColor', 'stroke-width': '1.5' }),
        h('path', { d: 'M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
      ]),
      // Checkmark circle
      h('g', { class: `${iconStyles.iconState} ${props.copied ? iconStyles.visibleScaled : iconStyles.hiddenScaled}` }, [
        h('path', { d: 'M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z', stroke: 'var(--agentation-color-green)', ...sw15 }),
        h('path', { d: 'M15 10L11 14.25L9.25 12.25', stroke: 'var(--agentation-color-green)', ...sw15 }),
      ]),
    ])
  },
})

const IconSendArrow = defineComponent({
  props: { size: { type: Number, default: 24 }, state: { type: String, default: 'idle' } },
  setup(props) {
    return () => {
      const showArrow = props.state === 'idle'
      const showCheck = props.state === 'sent'
      const showError = props.state === 'failed'
      const isSending = props.state === 'sending'
      return h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
        // Send arrow
        h('g', { class: `${iconStyles.iconStateFast} ${showArrow ? iconStyles.visibleScaled : isSending ? iconStyles.sending : iconStyles.hiddenScaled}` }, [
          h('path', { d: 'M9.875 14.125L12.3506 19.6951C12.7184 20.5227 13.9091 20.4741 14.2083 19.6193L18.8139 6.46032C19.0907 5.6695 18.3305 4.90933 17.5397 5.18611L4.38072 9.79174C3.52589 10.0909 3.47731 11.2816 4.30494 11.6494L9.875 14.125ZM9.875 14.125L13.375 10.625', stroke: 'currentColor', ...sw15 }),
        ]),
        // Green checkmark circle
        h('g', { class: `${iconStyles.iconStateFast} ${showCheck ? iconStyles.visibleScaled : iconStyles.hiddenScaled}` }, [
          h('path', { d: 'M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z', stroke: 'var(--agentation-color-green)', ...sw15 }),
          h('path', { d: 'M15 10L11 14.25L9.25 12.25', stroke: 'var(--agentation-color-green)', ...sw15 }),
        ]),
        // Red error circle
        h('g', { class: `${iconStyles.iconStateFast} ${showError ? iconStyles.visibleScaled : iconStyles.hiddenScaled}` }, [
          h('path', { d: 'M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z', stroke: 'var(--agentation-color-red)', ...sw15 }),
          h('path', { d: 'M12 8V12', stroke: 'var(--agentation-color-red)', ...sw15NoJoin }),
          h('circle', { cx: 12, cy: 15, r: 0.5, fill: 'var(--agentation-color-red)', stroke: 'var(--agentation-color-red)', 'stroke-width': '1' }),
        ]),
      ])
    }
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

const IconCrosshair = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('circle', { cx: 12, cy: 12, r: 7.25, stroke: 'currentColor', ...sw15 }),
      h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor' }),
      h('path', { d: 'M12 4.75V3', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M12 21L12 19.25', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M19.25 12H21', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M3 12H4.75', stroke: 'currentColor', ...sw15NoJoin }),
    ])
  },
})

const IconNote = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      // Document outline with corner pin
      h('path', { d: 'M14.25 4.75H6.75C5.92 4.75 5.25 5.42 5.25 6.25V17.75C5.25 18.58 5.92 19.25 6.75 19.25H17.25C18.08 19.25 18.75 18.58 18.75 17.75V9.25L14.25 4.75Z', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M14.25 4.75V9.25H18.75', stroke: 'currentColor', ...sw15 }),
      h('path', { d: 'M8.5 12.5H15', stroke: 'currentColor', ...sw15NoJoin }),
      h('path', { d: 'M8.5 15.5H13', stroke: 'currentColor', ...sw15NoJoin }),
    ])
  },
})

const IconMoreHorizontal = defineComponent({
  props: { size: { type: Number, default: 24 } },
  setup(props) {
    return () => h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
      h('circle', { cx: 5, cy: 12, r: 1.5, fill: 'currentColor' }),
      h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor' }),
      h('circle', { cx: 19, cy: 12, r: 1.5, fill: 'currentColor' }),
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
  drawStrokeCount?: number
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
  showMore?: boolean
  showMeasureShortcuts?: boolean
  /** Layout-mode palette is open — drives the 5th slot of the shared dropdown shell. */
  showPalette?: boolean
  annotationCount?: number
  /**
   * Trim the toolbar to feedback-only features. Hides design palette, draw,
   * measurement, inspect, hide-toolbar, and other dev-only buttons. Used
   * by the production FeedbackOverlay so reviewers only see annotation
   * tools + history.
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
  'toggle-draw-mode': []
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
  'toggle-more': []
  'toggle-measure-shortcuts': []
}>()

// ─── Tooltip state ────────────────────────────────────────────────────────────
//
// Tooltips render via <AgentationTooltip> (teleports to body, owns its own
// 200ms hover delay). The only state this component still drives is:
//   - tooltipsSuppressed: after any toolbar button click, hide tooltips until
//     the cursor leaves the controls area. Prevents the just-clicked button's
//     tooltip from re-popping on hover. Bound via `:disabled` on each tooltip.
//
// The previous per-button timer / session-instant-show logic was dead code
// (onButtonEnter was defined but never wired in the template).

const tooltipsSuppressed = ref(false)

function suppressTooltips() {
  tooltipsSuppressed.value = true
}

function onControlsLeave() {
  tooltipsSuppressed.value = false
}

// ─── Toolbar pinning ─────────────────────────────────────────────────────────

const { isPinned, togglePin, computeExpandedWidth, items: pinnedItemDefs } = useToolbarPinning()

// Buttons that the template force-hides in feedbackMode. Their pinned slot
// must not reserve width on the toolbar, otherwise the pill renders with a
// gap where the dev-only button used to sit.
const FEEDBACK_HIDDEN_IDS = new Set<ToolbarItemId>(['inspect', 'design', 'measurement', 'devmode', 'handoff'])
const expandedWidth = computed(() =>
  computeExpandedWidth(props.feedbackMode ? FEEDBACK_HIDDEN_IDS : new Set()),
)

// ─── Active dropdown — drives the single AgentationPanel ─────────────────────

const activeDropdown = computed<'settings' | 'history' | 'handoff' | 'more' | 'measure' | 'palette' | null>(() => {
  if (!props.isActive) return null
  if (props.showSettings) return 'settings'
  if (props.showHistory) return 'history'
  if (props.showHandoff) return 'handoff'
  if (props.showMore) return 'more'
  if (props.showMeasureShortcuts && props.isMeasurementMode) return 'measure'
  if (props.showPalette) return 'palette'
  return null
})

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const modKey = isMac ? '⌘' : 'Ctrl+'
const altKey = isMac ? '⌥' : 'Alt'

const MEASURE_SHORTCUTS = [
  { label: 'Toggle guide mode', shortcut: 'G' },
  { label: 'Horizontal guide', shortcut: 'H' },
  { label: 'Vertical guide', shortcut: 'V' },
  { label: 'Hold to peek', shortcut: altKey },
  { label: 'Select all guides', shortcut: `${modKey}A` },
  { label: 'Delete selected', shortcut: isMac ? '⌫' : 'Del' },
  { label: 'Undo', shortcut: `${modKey}Z` },
  { label: 'Redo', shortcut: `${modKey}${isMac ? '⇧' : 'Shift+'}Z` },
] as const

// "S" key toggles shortcuts popover when in measurement mode
function handleMeasureShortcutKey(e: KeyboardEvent) {
  if (!props.isMeasurementMode) return
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
  if (e.metaKey || e.ctrlKey) return
  if (e.key === 's' || e.key === 'S') {
    e.preventDefault()
    e.stopImmediatePropagation()
    emit('toggle-measure-shortcuts')
  }
}

onMounted(() => document.addEventListener('keydown', handleMeasureShortcutKey, true))
onUnmounted(() => document.removeEventListener('keydown', handleMeasureShortcutKey, true))

// ─── Computed helpers ─────────────────────────────────────────────────────────

const hasAnnotations = computed(() => props.annotations.length > 0)
// Enable Vue component inspection only when Vue's dev-only instance bridge is present.
const isDevMode = ref(false)
onMounted(() => {
  requestAnimationFrame(() => {
    resetDetectionCache()
    isDevMode.value = detectAvailableMethod() === 'vueParentComponent'
  })
})

// ─── History dropdown ────────────────────────────────────────────────────────
const historyCount = computed(() => props.annotationHistory?.length ?? 0)

const isNearBottom = computed(() => {
  // Matches React: toolbarNearBottom={!!toolbarPosition && toolbarPosition.y < 230}
  // When null (default bottom-right position), returns false → panel shows above toolbar
  if (!props.toolbarPosition) return false
  return props.toolbarPosition.y < 230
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

/** Map connectionStatus to kebab-case class name for mcp indicator */
function cx(key: string): string {
  return key // connectionStatus values are already valid class names: 'connected', 'connecting', 'disconnected'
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
    class="toolbar"
    data-feedback-toolbar
    data-agentation-toolbar
    :style="[toolbarStyle, { '--toolbar-expanded-width': expandedWidth + 'px' }]"
  >
    <!-- Morphing pill container -->
    <div
      :class="[
        'toolbar-container',
        isActive ? 'expanded' : 'collapsed',
        showEntranceAnimation ? 'entrance' : '',
        isToolbarHiding ? 'hiding' : '',
        !settings.webhooksEnabled && (isValidUrl(settings.webhookUrl) || isValidUrl(endpoint || '')) ? 'server-connected' : '',
      ]"
      @mousedown="(e: MouseEvent) => emit('drag-start', e)"
      @click="!isActive ? handleToggleActive() : undefined"
      :role="!isActive ? 'button' : undefined"
      :tabindex="!isActive ? 0 : -1"
      :title="!isActive ? 'Start feedback mode' : undefined"
    >
      <!-- Toggle content: visible when collapsed -->
      <div :class="['toggle-content', !isActive ? 'visible' : 'hidden']">
        <IconListSparkle :size="24" />
        <span
          v-if="hasAnnotations"
          :class="['badge', isActive ? 'fade-out' : '', showEntranceAnimation ? 'entrance' : '']"
        >
          {{ annotations.length }}
        </span>
      </div>

      <!-- Controls content: visible when expanded -->
      <div
        :class="[
          'controls-content',
          isActive ? 'visible' : 'hidden',
        ]"
        @mouseleave="onControlsLeave"
      >
        <!-- Inspect (CSS property editor) — dev only -->
        <AgentationTooltip
          v-if="isPinned('inspect') && !feedbackMode"
          :class="['button-wrapper', isNearLeftEdge ? 'button-wrapper-align-left' : '']"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :data-active="showInspect"
            :disabled="!isActive"
            @click.stop="handleButton(() => emit('toggle-inspect'))"
          >
            <IconSliders :size="20" />
          </button>
          <template #content>
            Inspect
            <span class="shortcut">I</span>
          </template>
        </AgentationTooltip>

        <!-- Pause/Resume animations -->
        <AgentationTooltip
          v-if="isPinned('freeze')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :data-active="isFrozen"
            @click.stop="handleButton(() => emit('toggle-freeze'))"
          >
            <IconPausePlayAnimated :size="24" :is-paused="isFrozen" />
          </button>
          <template #content>
            {{ isFrozen ? 'Resume animations' : 'Pause animations' }}
            <span class="shortcut">P</span>
          </template>
        </AgentationTooltip>

        <!-- Layout mode — dev only -->
        <AgentationTooltip
          v-if="isPinned('design') && !feedbackMode"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :data-active="isDesignMode"
            @click.stop="handleButton(() => emit('toggle-design-mode'))"
          >
            <IconLayout :size="21" />
          </button>
          <template #content>
            {{ isDesignMode ? 'Exit layout mode' : 'Layout mode' }}
            <span class="shortcut">L</span>
          </template>
        </AgentationTooltip>

        <!-- Measurement mode — dev only -->
        <AgentationTooltip
          v-if="isPinned('measurement') && !feedbackMode"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :data-active="isMeasurementMode"
            data-measure-shortcuts-button
            @click.stop="handleButton(() => {
              if (isMeasurementMode) {
                emit('toggle-measure-shortcuts')
              } else {
                emit('toggle-measurement-mode')
              }
            })"
          >
            <IconRuler :size="20" />
          </button>
          <template #content>
            {{ isMeasurementMode
              ? (measurementGuideSubMode ? 'Guide mode (G to switch)' : 'Measure (S for shortcuts)')
              : 'Measure' }}
            <span class="shortcut">M</span>
          </template>
        </AgentationTooltip>

        <!-- Inspect element (DevMode) — dev only -->
        <AgentationTooltip
          v-if="isPinned('devmode') && !feedbackMode"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :data-active="isInspectMode"
            :disabled="!isActive"
            @click.stop="handleButton(() => emit('toggle-inspect-mode'))"
          >
            <IconCrosshair :size="20" />
          </button>
          <template #content>
            Inspect element (DevMode)
            <span class="shortcut">D</span>
          </template>
        </AgentationTooltip>

        <!-- Handoff notes — dev only -->
        <AgentationTooltip
          v-if="isPinned('handoff') && !feedbackMode"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            data-toolbar-item="handoff"
            :data-active="isHandoffMode || showHandoff"
            :disabled="!isActive"
            @click.stop="handleButton(() => {
              if (isHandoffMode) {
                emit('toggle-handoff')
              } else {
                emit('toggle-handoff-mode')
              }
            })"
          >
            <IconNote :size="20" />
            <span
              v-if="(handoffCount ?? 0) > 0"
              class="handoff-count-badge"
            >{{ handoffCount }}</span>
          </button>
          <template #content>
            {{ isHandoffMode
              ? (showHandoff ? 'Hide handoff notes' : 'Show handoff notes')
              : 'Handoff notes' }}
            <span class="shortcut">N</span>
          </template>
        </AgentationTooltip>

        <!-- Show/Hide markers -->
        <AgentationTooltip
          v-if="isPinned('markers')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :disabled="!hasAnnotations || isDesignMode"
            @click.stop="handleButton(() => emit('toggle-markers'))"
          >
            <IconEyeAnimated :size="24" :is-open="showMarkers" />
          </button>
          <template #content>
            {{ showMarkers ? 'Hide markers' : 'Show markers' }}
            <span class="shortcut">H</span>
          </template>
        </AgentationTooltip>

        <!-- Copy -->
        <AgentationTooltip
          v-if="isPinned('copy')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            :class="['control-button', copied ? 'status-showing' : '']"
            :disabled="isDesignMode && blankCanvas
              ? (designPlacementCount ?? 0) === 0 && (rearrangeSectionCount ?? 0) === 0
              : !hasAnnotations && (drawStrokeCount ?? 0) === 0 && (designPlacementCount ?? 0) === 0 && (rearrangeSectionCount ?? 0) === 0"
            :data-active="copied"
            :data-attention="needsCopyAttention && !copied"
            @click.stop="handleButton(() => emit('copy'))"
          >
            <IconCopyAnimated :size="24" :copied="copied" :tint="isDesignMode && blankCanvas && ((designPlacementCount ?? 0) > 0 || (rearrangeSectionCount ?? 0) > 0) ? '#f97316' : undefined" />
          </button>
          <template #content>
            {{ isDesignMode && blankCanvas ? 'Copy layout' : 'Copy feedback' }}
            <span class="shortcut">C</span>
          </template>
        </AgentationTooltip>

        <!-- History -->
        <AgentationTooltip
          v-if="isPinned('history')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content="Annotation history"
        >
          <button
            class="control-button"
            :data-active="showHistory"
            data-history-button
            @click.stop="handleButton(() => emit('toggle-history'))"
          >
            <IconClockHistory :size="20" />
            <span v-if="historyCount > 0" class="button-badge">
              {{ historyCount }}
            </span>
          </button>
        </AgentationTooltip>

        <!-- Send (only visible when webhook configured and webhooks auto-send is off) -->
        <AgentationTooltip
          :class="[
            'button-wrapper',
            'send-button-wrapper',
            isActive && !settings.webhooksEnabled && (isValidUrl(settings.webhookUrl) || isValidUrl(endpoint || '')) ? 'send-button-visible' : '',
          ]"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            :class="['control-button', (sendState === 'sent' || sendState === 'failed') ? 'status-showing' : '']"
            :disabled="!hasAnnotations || (!isValidUrl(settings.webhookUrl) && !isValidUrl(endpoint || '')) || sendState === 'sending'"
            :data-no-hover="sendState === 'sent' || sendState === 'failed'"
            :tabindex="isValidUrl(settings.webhookUrl) || isValidUrl(endpoint || '') ? 0 : -1"
            @click.stop="handleButton(() => emit('send'))"
          >
            <IconSendArrow :size="24" :state="sendState" />
            <span v-if="hasAnnotations && sendState === 'idle'" class="button-badge">
              {{ annotations.length }}
            </span>
          </button>
          <template #content>
            Send Annotations
            <span class="shortcut">S</span>
          </template>
        </AgentationTooltip>

        <!-- Clear all -->
        <AgentationTooltip
          v-if="isPinned('clear')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            :disabled="!hasAnnotations && (drawStrokeCount ?? 0) === 0 && (designPlacementCount ?? 0) === 0 && (rearrangeSectionCount ?? 0) === 0"
            data-danger
            @click.stop="handleButton(() => emit('clear'))"
          >
            <IconTrashAlt :size="24" />
          </button>
          <template #content>
            Clear all
            <span class="shortcut">X</span>
          </template>
        </AgentationTooltip>

        <!-- Settings -->
        <AgentationTooltip
          v-if="isPinned('settings')"
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content="Settings"
        >
          <button
            class="control-button"
            @click.stop="handleButton(() => emit('toggle-settings'))"
          >
            <IconGear :size="24" />
          </button>
          <!-- MCP connection indicator -->
          <span
            v-if="endpoint && connectionStatus !== 'disconnected'"
            :class="['mcp-indicator', cx(connectionStatus), showSettings ? 'hidden' : '']"
            :title="connectionStatus === 'connected' ? 'MCP Connected' : 'MCP Connecting...'"
          />
        </AgentationTooltip>

        <!-- More (toolbar customization) -->
        <AgentationTooltip
          class="button-wrapper"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content="More"
        >
          <button
            class="control-button"
            :data-active="showMore"
            data-more-button
            @click.stop="handleButton(() => emit('toggle-more'))"
          >
            <IconMoreHorizontal :size="20" />
          </button>
        </AgentationTooltip>

        <!-- Divider -->
        <div class="divider" />

        <!-- Close / Exit -->
        <AgentationTooltip
          :class="['button-wrapper', isNearRightEdge ? 'button-wrapper-align-right' : '']"
          :placement="isNearTop ? 'bottom' : 'top'"
          :delay="200"
          :disabled="tooltipsSuppressed"
          :is-dark-mode="isDarkMode"
          content=""
        >
          <button
            class="control-button"
            @click.stop="handleButton(() => emit('close'))"
          >
            <IconXmarkLarge :size="24" />
          </button>
          <template #content>
            Exit
            <span class="shortcut">Esc</span>
          </template>
        </AgentationTooltip>
      </div>

      <!-- Single shared shell hosts ALL toolbar dropdowns (settings, history,
           more, measure, palette). Content swaps via AnimatePresence inside
           AgentationPanel — chrome and animation defined once.
           v-if on `isActive` so deactivating the toolbar UNMOUNTS the panel
           immediately, skipping AnimatePresence's exit animation (panels are
           tied to toolbar lifecycle, not their own enter/exit choreography). -->
      <AgentationPanel
        v-if="isActive"
        :active-key="activeDropdown"
        :near-bottom="isNearBottom"
        :is-light="!isDarkMode"
      >
        <template #palette>
          <!-- Layout-mode palette is rendered here from the parent (Agentation.vue)
               via the named #palette slot — keeps design-mode state in its
               original owner without duplicating it into the toolbar. -->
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
          <!-- HandoffPanel content lives in Agentation.vue so it can wire
               draft notes + jump-to-element + delete handlers without
               re-piping all of useHandoffMode through toolbar props. -->
          <slot name="handoff" />
        </template>

        <template #more>
          <div class="more-panel" data-agentation-root>
            <div class="more-header">
              <span class="more-title">Toolbar items</span>
            </div>
            <div class="more-divider" />
            <div class="more-list">
              <div v-for="item in pinnedItemDefs" :key="item.id" class="more-row">
                <span class="more-label">
                  {{ item.label }}
                  <span v-if="item.shortcut" class="more-shortcut">{{ item.shortcut }}</span>
                </span>
                <label class="switch-container">
                  <input
                    type="checkbox"
                    class="switch-input"
                    :checked="isPinned(item.id)"
                    @change="togglePin(item.id)"
                  />
                  <div class="switch-thumb" />
                </label>
              </div>
            </div>
          </div>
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

@keyframes toolbarEnter {
  from {
    opacity: 0;
    transform: scale(0.5) rotate(90deg);
  }
  to {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
}

@keyframes toolbarHide {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.8);
  }
}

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
  transition:
    width 0.4s cubic-bezier(0.19, 1, 0.22, 1),
    transform 0.4s cubic-bezier(0.19, 1, 0.22, 1);

  &.entrance {
    animation: toolbarEnter 0.5s cubic-bezier(0.34, 1.2, 0.64, 1) forwards;
  }

  &.hiding {
    animation: toolbarHide 0.4s cubic-bezier(0.4, 0, 1, 1) forwards;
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

    &:active {
      transform: scale(0.95);
    }
  }

  &.expanded {
    height: 44px;
    border-radius: 1.5rem;
    padding: 0.375rem;
    width: var(--toolbar-expanded-width, 411px);

    &.server-connected {
      width: calc(var(--toolbar-expanded-width, 411px) + 40px);
    }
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
  transition: opacity 0.1s cubic-bezier(0.19, 1, 0.22, 1);

  &.visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }

  &.hidden {
    opacity: 0;
    pointer-events: none;
  }
}

/* =============================================================================
   Controls content (expanded buttons row)
   ============================================================================= */

/* Host-page CSS reset for interactive elements inside controls */
.controls-content :where(button, input, select, textarea, label) {
  background: unset;
  border: unset;
  border-radius: unset;
  padding: unset;
  margin: unset;
  color: unset;
  font-family: unset;
  font-weight: unset;
  font-style: unset;
  line-height: unset;
  letter-spacing: unset;
  text-transform: unset;
  text-decoration: unset;
  box-shadow: unset;
  outline: unset;
}

.controls-content {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  z-index: 2;
  transition:
    filter 0.8s cubic-bezier(0.19, 1, 0.22, 1),
    opacity 0.8s cubic-bezier(0.19, 1, 0.22, 1),
    transform 0.6s cubic-bezier(0.19, 1, 0.22, 1);

  &.visible {
    opacity: 1;
    filter: blur(0px);
    transform: scale(1);
    visibility: visible;
    pointer-events: auto;
  }

  &.hidden {
    pointer-events: none;
    opacity: 0;
    filter: blur(10px);
    transform: scale(0.4);
  }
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

.send-button-wrapper {
  width: 0;
  opacity: 0;
  overflow: hidden;
  pointer-events: none;
  margin-left: -0.375rem;
  transition:
    width 0.4s cubic-bezier(0.19, 1, 0.22, 1),
    opacity 0.3s cubic-bezier(0.19, 1, 0.22, 1),
    margin 0.4s cubic-bezier(0.19, 1, 0.22, 1);

  .control-button {
    transform: scale(0.8);
    transition: transform 0.4s cubic-bezier(0.19, 1, 0.22, 1);
  }

  &.send-button-visible {
    width: 34px;
    opacity: 1;
    overflow: visible;
    pointer-events: auto;
    margin-left: 0;

    .control-button {
      transform: scale(1);
    }
  }
}

/* Shortcut chip rendered inside AgentationTooltip's #content slot. */
.shortcut {
  margin-left: 4px;
  opacity: 0.5;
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
}

/* ───────────── Inline panel content (more / measure shortcuts) ───────────── */

.more-panel,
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

.more-shortcut {
  margin-left: 4px;
  opacity: 0.5;
}

.more-kbd {
  flex-shrink: 0;
  font-size: 11px;
  opacity: 0.5;
  font-family: system-ui, sans-serif;
}

/* ───────────── Inline switch styles (mirrors switch.module.scss) ─── */

.switch-container {
  display: flex;
  align-items: center;
  position: relative;
  padding: 2px;
  width: var(--ag-space-6);
  height: var(--ag-space-4);
  border-radius: var(--ag-space-2);
  background-color: #cdcdcd;
  transition:
    background-color var(--ag-duration-fast),
    opacity var(--ag-duration-fast);

  [data-agentation-theme="dark"] & {
    background-color: #484848;
  }

  &:has(.switch-input:checked) {
    background-color: var(--agentation-color-blue);
  }

  &:has(.switch-input:disabled) {
    opacity: 0.3;
  }
}

.switch-input {
  position: absolute;
  z-index: 1;
  inset: 0;
  border-radius: inherit;
  opacity: 0;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
  }
}

.switch-thumb {
  border-radius: 50%;
  width: var(--ag-space-3);
  height: var(--ag-space-3);
  background-color: #fff;
  transition: transform var(--ag-duration-fast);

  .switch-container:has(.switch-input:checked) & {
    transform: translateX(8px);
  }
}
</style>
