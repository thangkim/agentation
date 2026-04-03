<script setup lang="ts">
// =============================================================================
// SettingsPanelMain — Main settings page (output detail, theme, color, etc.)
// =============================================================================

import { computed } from 'vue'
import { OUTPUT_DETAIL_OPTIONS } from '../../utils/generate-output'
import type { ToolbarSettings } from '../SettingsPanel.vue'
import styles from '../../styles/settings-panel.module.scss'
import CheckboxField from './CheckboxField.vue'
import HelpTooltip from './HelpTooltip.vue'
import SwitchControl from './SwitchControl.vue'

// ---------------------------------------------------------------------------
// Color options constant (matches React COLOR_OPTIONS)
// ---------------------------------------------------------------------------

export const COLOR_OPTIONS = [
  { id: 'indigo',  label: 'Indigo',  srgb: '#6155F5', p3: 'color(display-p3 0.38 0.33 0.96)' },
  { id: 'blue',    label: 'Blue',    srgb: '#0088FF', p3: 'color(display-p3 0.00 0.53 1.00)' },
  { id: 'cyan',    label: 'Cyan',    srgb: '#00C3D0', p3: 'color(display-p3 0.00 0.76 0.82)' },
  { id: 'green',   label: 'Green',   srgb: '#34C759', p3: 'color(display-p3 0.20 0.78 0.35)' },
  { id: 'yellow',  label: 'Yellow',  srgb: '#FFCC00', p3: 'color(display-p3 1.00 0.80 0.00)' },
  { id: 'orange',  label: 'Orange',  srgb: '#FF8D28', p3: 'color(display-p3 1.00 0.55 0.16)' },
  { id: 'red',     label: 'Red',     srgb: '#FF383C', p3: 'color(display-p3 1.00 0.22 0.24)' },
] as const

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected'

const props = defineProps<{
  settings: ToolbarSettings
  isDarkMode: boolean
  isDevMode: boolean
  settingsPage: 'main' | 'automations'
  connectionStatus: ConnectionStatus
  endpoint?: string
  version?: string
}>()

const emit = defineEmits<{
  'settings-change': [patch: Partial<ToolbarSettings>]
  'toggle-theme': []
  'settings-page-change': [page: 'main' | 'automations']
  'hide-toolbar': []
  'cycle-output-detail': []
}>()

const currentOutputLabel = computed(
  () => OUTPUT_DETAIL_OPTIONS.find((opt) => opt.value === props.settings.outputDetail)?.label ?? '',
)

const showMcpNavIndicator = computed(
  () => !!props.endpoint && props.connectionStatus !== 'disconnected',
)
</script>

<template>
  <!-- Slide left when automations page is active -->
  <div :class="[styles.settingsPage, settingsPage === 'automations' ? styles.slideLeft : '']">

    <!-- Header: brand + version + theme toggle -->
    <div :class="styles.settingsHeader">
      <a :class="styles.settingsBrand" href="https://agentation.com" target="_blank" rel="noopener noreferrer">
        <svg width="72" height="16" viewBox="0 0 676 151" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M79.6666 100.561L104.863 15.5213C107.828 4.03448 99.1201 -3.00582 88.7449 1.25541L3.52015 39.6065C1.48217 40.5329 0 42.7562 0 45.1647C0 48.6848 2.77907 51.4639 6.29922 51.4639C7.22558 51.4639 8.15193 51.2786 9.07829 50.9081L93.7472 12.7422C97.2674 11.0748 93.7472 8.29572 92.6356 12.1864L67.624 97.2259C66.5123 100.931 69.4767 105.193 73.7379 105.193C76.517 105.193 79.1108 103.155 79.6666 100.561ZM663.641 100.005C665.679 107.231 677.537 104.081 675.499 96.8553L666.05 66.2856C663.456 57.7631 655.489 55.7251 648.82 61.098L618.991 86.6654C617.324 87.9623 621.029 89.815 621.214 88.1476L625.846 61.6538C626.958 55.3546 624.179 50.5375 615.841 50.5375L579.158 51.0934C576.008 51.0934 578.417 53.8724 578.417 57.022C578.417 60.1716 580.825 61.6538 583.975 61.6538L616.212 60.9127C616.397 60.9127 614.544 59.6158 614.544 59.8011L609.727 88.7034C607.875 99.6344 617.694 102.784 626.031 95.7437L655.86 70.1763L654.192 69.6205L663.641 100.005ZM571.191 89.0739C555.443 88.7034 562.298 61.4685 578.787 61.8391C594.72 62.0243 587.124 89.2592 571.191 89.0739ZM571.006 100.375C601.575 100.931 611.024 51.6492 579.158 51.0934C547.847 50.5375 540.065 99.8197 571.006 100.375ZM521.909 46.4616C525.985 46.4616 529.505 42.9414 529.505 38.6802C529.505 34.4189 525.985 31.0841 521.909 31.0841C517.833 31.0841 514.127 34.6042 514.127 38.6802C514.127 42.7562 517.648 46.4616 521.909 46.4616ZM472.256 103.525C493.192 103.71 515.98 73.3259 519.13 62.3949L509.866 60.9127C505.234 73.3259 497.638 101.672 519.871 102.043C536.545 102.228 552.479 85.3685 563.595 70.1763C564.151 69.2499 564.706 68.1383 564.706 66.8414C564.706 63.6918 563.965 61.098 560.816 61.098C558.963 61.098 557.296 62.0243 556.184 63.5065C546.365 77.0313 530.802 90.9266 522.094 90.7414C511.904 90.5561 517.462 71.4732 519.871 64.9887C523.391 55.7251 512.831 53.5019 509.681 60.9127C506.531 68.6941 488.19 92.4088 475.035 92.2235C467.439 92.0383 464.29 83.8863 472.441 59.9864L486.707 17.7445C487.634 14.4097 485.41 10.519 481.334 10.519C478.741 10.519 476.517 12.1864 475.962 14.4097L461.696 56.4662C451.506 86.4801 455.211 103.155 472.256 103.525ZM447.43 42.5709L496.527 41.4593C499.306 41.4593 501.529 39.0507 501.529 36.2717C501.529 33.3073 499.306 31.0841 496.341 31.0841L447.245 32.1957C444.466 32.1957 442.242 34.4189 442.242 37.3833C442.242 40.1624 444.466 42.5709 447.43 42.5709ZM422.974 106.304C435.387 106.489 457.249 94.8173 472.441 53.8724C473.553 50.7228 472.071 48.3143 468.365 48.3143C466.142 48.3143 464.29 49.6112 463.548 51.6492C450.394 87.2212 431.682 96.1142 424.456 95.929C419.454 95.929 417.972 93.3352 418.713 85.5538C419.454 78.1429 410.376 74.9933 406.114 81.1073C401.297 87.777 394.442 94.2615 385.549 94.0763C370.172 93.891 376.471 67.0267 399.815 67.3972C408.338 67.5825 414.452 71.4732 417.045 76.6608C417.786 78.3282 419.454 79.6251 421.492 79.6251C424.271 79.6251 426.679 77.2166 426.679 74.4375C426.679 73.6964 426.494 72.9553 426.124 72.2143C421.862 63.6918 412.414 57.3926 400 57.2073C363.502 56.6515 353.497 104.451 383.326 104.822C397.036 105.193 410.005 94.0763 413.34 85.9243C412.599 86.8507 408.338 86.6654 408.523 84.4422C407.411 97.4111 410.931 106.119 422.974 106.304ZM335.897 104.266C335.897 115.012 347.569 117.606 347.569 103.34C347.569 89.0739 358.5 54.4282 361.464 45.1647L396.666 43.6825C405.929 43.1267 404.262 33.1221 397.036 33.3073L364.984 34.4189L368.875 22.7469C369.801 20.1531 370.542 17.9298 370.542 16.2624C370.542 13.4833 368.504 11.8159 365.911 11.8159C362.946 11.8159 360.352 12.7422 357.573 21.0794L352.942 35.16L330.153 36.0864C326.263 36.4569 323.483 38.1244 323.483 41.6445C323.483 45.5352 326.448 47.0174 330.709 46.8321L349.421 45.9058C345.901 56.6515 335.897 90.7414 335.897 104.266ZM186.939 78.6988C193.979 56.4662 212.877 54.984 212.877 62.9507C212.877 68.3236 203.984 77.0313 186.939 78.6988ZM113.942 150.955C142.844 152.437 159.704 111.492 160.63 80.5515C161.556 73.3259 153.96 70.3616 148.773 75.7344C141.918 83.1453 129.505 93.1499 119.685 93.1499C103.011 93.1499 116.165 59.8011 143.956 59.8011C149.514 59.8011 153.59 61.6538 156.184 64.0623C160.815 68.3236 170.82 62.0243 165.818 56.0957C161.927 51.4639 155.072 48.129 144.882 48.129C102.455 48.129 83.7426 105.007 116.721 105.007C134.692 105.007 151.367 88.3329 155.257 82.7747C154.516 83.5158 149.329 81.2925 149.699 79.4398L149.143 83.5158C148.958 107.045 134.322 141.506 116.536 139.838C113.386 139.468 112.089 137.43 112.089 134.836C112.089 128.907 122.094 119.273 145.067 113.53C159.518 109.824 152.293 101.487 143.4 104.081C111.163 113.53 99.6759 127.425 99.6759 137.8C99.6759 145.026 105.605 150.584 113.942 150.955ZM194.72 109.454C214.359 109.454 239 95.3732 251.228 77.9577C250.301 82.96 246.596 96.8553 246.596 101.487C246.596 110.01 254.748 109.454 261.232 102.784L288.097 75.5491L290.32 85.7391C293.284 99.4491 299.213 104.822 308.847 104.822C326.263 104.822 342.196 85.7391 349.421 74.8081L344.049 63.6918C339.787 74.8081 321.631 92.5941 311.626 92.5941C306.994 92.5941 304.771 89.815 303.289 83.7011L300.325 71.2879C297.916 60.7275 289.023 58.3189 279.018 68.1383L261.788 84.8127L264.382 69.991C266.235 59.2453 255.674 58.1337 250.116 65.915C241.779 77.0313 216.767 97.7817 196.387 97.7817C187.865 97.7817 185.456 93.7057 185.456 88.3329C230.848 84.998 239.185 47.2027 208.986 47.2027C172.858 47.2027 157.11 109.454 194.72 109.454Z" fill="currentColor"/>
        </svg>
      </a>
      <p :class="styles.settingsVersion">v{{ version }}</p>
      <button
        :class="styles.themeToggle"
        :title="isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'"
        @click="emit('toggle-theme')"
      >
        <span :class="styles.themeIconWrapper">
          <!-- key-equivalent: v-if/v-else swap triggers animation via CSS -->
          <span :class="styles.themeIcon">
            <!-- Sun icon (dark mode active) -->
            <svg v-if="isDarkMode" width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M9.99999 12.7082C11.4958 12.7082 12.7083 11.4956 12.7083 9.99984C12.7083 8.50407 11.4958 7.2915 9.99999 7.2915C8.50422 7.2915 7.29166 8.50407 7.29166 9.99984C7.29166 11.4956 8.50422 12.7082 9.99999 12.7082Z" stroke="currentColor" stroke-width="1.25"/>
              <path d="M10 5V3.75M10 16.25V15M5 10H3.75M16.25 10H15M6.46 6.46L5.58 5.58M14.42 14.42L13.54 13.54M13.54 6.46L14.42 5.58M5.58 14.42L6.46 13.54" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
            </svg>
            <!-- Moon icon (light mode active) -->
            <svg v-else width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M15.5 10.4955C15.4037 11.5379 15.0124 12.5314 14.3721 13.3596C13.7317 14.1878 12.8688 14.8165 11.8841 15.1722C10.8995 15.5278 9.83397 15.5957 8.81217 15.3679C7.79038 15.1401 6.8546 14.6259 6.11434 13.8857C5.37408 13.1454 4.85995 12.2096 4.63211 11.1878C4.40427 10.166 4.47215 9.10048 4.82781 8.11585C5.18346 7.13123 5.81218 6.26825 6.64039 5.62791C7.4686 4.98756 8.46206 4.59634 9.5045 4.5C8.89418 5.32569 8.60049 6.34302 8.67685 7.36695C8.75321 8.39087 9.19454 9.35339 9.92058 10.0794C10.6466 10.8055 11.6091 11.2468 12.6331 11.3231C13.657 11.3995 14.6743 11.1058 15.5 10.4955Z" stroke="currentColor" stroke-width="1.13793"/>
            </svg>
          </span>
        </span>
      </button>
    </div>

    <div :class="styles.divider" />

    <!-- Output detail + Vue toggle + Hide toolbar -->
    <div :class="styles.settingsSection">
      <div :class="styles.settingsRow">
        <div :class="styles.settingsLabel">
          Output Detail
          <HelpTooltip content="Controls how much detail is included in the copied output" />
        </div>
        <button :class="styles.cycleButton" @click="emit('cycle-output-detail')">
          <span :class="styles.cycleButtonText">{{ currentOutputLabel }}</span>
          <span :class="styles.cycleDots">
            <span
              v-for="option in OUTPUT_DETAIL_OPTIONS"
              :key="option.value"
              :class="[styles.cycleDot, settings.outputDetail === option.value ? styles.active : '']"
            />
          </span>
        </button>
      </div>

      <div :class="[styles.settingsRow, styles.settingsRowMarginTop, !isDevMode ? styles.settingsRowDisabled : '']">
        <div :class="styles.settingsLabel">
          Vue Components
          <HelpTooltip
            :content="!isDevMode
              ? 'Disabled — production builds minify component names, making detection unreliable. Use in development mode.'
              : 'Include Vue component names in annotations'"
          />
        </div>
        <SwitchControl
          :checked="isDevMode && settings.vueEnabled"
          :disabled="!isDevMode"
          @change="(checked) => emit('settings-change', { vueEnabled: checked })"
        />
      </div>

      <div :class="[styles.settingsRow, styles.settingsRowMarginTop]">
        <div :class="styles.settingsLabel">
          Hide Until Restart
          <HelpTooltip content="Hides the toolbar until you open a new tab" />
        </div>
        <SwitchControl
          :checked="false"
          @change="(checked) => { if (checked) emit('hide-toolbar') }"
        />
      </div>
    </div>

    <div :class="styles.divider" />

    <!-- Marker color picker -->
    <div :class="styles.settingsSection">
      <div :class="styles.settingsLabel">Marker Color</div>
      <div :class="styles.colorOptions">
        <button
          v-for="color in COLOR_OPTIONS"
          :key="color.id"
          type="button"
          :class="[styles.colorOption, settings.annotationColorId === color.id ? styles.selected : '']"
          :style="{ '--swatch': color.srgb, '--swatch-p3': color.p3 } as Record<string, string>"
          :title="color.label"
          @click="emit('settings-change', { annotationColorId: color.id })"
        />
      </div>
    </div>

    <div :class="styles.divider" />

    <!-- Checkbox fields -->
    <div :class="styles.settingsSection">
      <CheckboxField
        label="Clear on copy/send"
        :checked="settings.autoClearAfterCopy"
        tooltip="Automatically clear annotations after copying"
        @change="(checked) => emit('settings-change', { autoClearAfterCopy: checked })"
      />
      <CheckboxField
        :class="styles.checkboxField"
        label="Block page interactions"
        :checked="settings.blockInteractions"
        @change="(checked) => emit('settings-change', { blockInteractions: checked })"
      />
    </div>

    <div :class="styles.divider" />

    <!-- Nav to automations page -->
    <button :class="styles.settingsNavLink" @click="emit('settings-page-change', 'automations')">
      <span>Manage MCP &amp; Webhooks</span>
      <span :class="styles.settingsNavLinkRight">
        <span
          v-if="showMcpNavIndicator"
          :class="[styles.mcpNavIndicator, styles[connectionStatus]]"
        />
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M7.5 12.5L12 8L7.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
    </button>
  </div>
</template>
