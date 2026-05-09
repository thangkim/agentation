<script setup lang="ts">
// =============================================================================
// DesignPalette — content for the Layout Mode panel.
// Chrome + open/close animation come from AgentationPanel; this component
// renders the header, wireframe toggle, search, component grid, and footer
// (clear button + rolling count). Mount/unmount is driven by the parent.
// =============================================================================

import { ref, watch, onMounted, onBeforeUnmount, nextTick, computed } from 'vue'
import { COMPONENT_REGISTRY, type ComponentType } from '../utils/design-mode-types'
import { originalSetTimeout } from '../utils/freeze-animations'
import DesignPaletteIcon from './DesignPaletteIcon.vue'
import { IconSearch } from './icons'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type { ComponentType }

// ---------------------------------------------------------------------------
// Props / Emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  activeType: ComponentType | null
  isDarkMode: boolean
  sectionCount: number
  placementCount: number
  blankCanvas: boolean
  wireframePurpose: string
  onDetectSections?: () => void
}>()

const emit = defineEmits<{
  'update:activeType': [type: ComponentType | null]
  select: [type: ComponentType]
  clearPlacements: []
  dragStart: [type: ComponentType, e: MouseEvent]
  'update:blankCanvas': [on: boolean]
  'update:wireframePurpose': [purpose: string]
}>()

// ---------------------------------------------------------------------------
// Footer state
// ---------------------------------------------------------------------------

const footerVisible = ref(false)
const footerCollapsed = ref(true)
const lastFooterCount = ref(0)
const lastFooterSuffix = ref('')
let footerTimer: ReturnType<typeof originalSetTimeout> | undefined

// ---------------------------------------------------------------------------
// Search filter
// ---------------------------------------------------------------------------

const searchQuery = ref('')
const filteredRegistry = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return COMPONENT_REGISTRY
  return COMPONENT_REGISTRY
    .map(section => ({
      ...section,
      items: section.items.filter(item =>
        item.label.toLowerCase().includes(q) || item.type.toLowerCase().includes(q),
      ),
    }))
    .filter(section => section.items.length > 0)
})

// ---------------------------------------------------------------------------
// Scroll fade
// ---------------------------------------------------------------------------

const placeScrollRef = ref<HTMLDivElement | null>(null)
const placeFadeTop = ref(false)
const placeFadeBottom = ref(false)
let resizeObserver: ResizeObserver | null = null

function updateScrollFade() {
  const el = placeScrollRef.value
  if (!el) return
  placeFadeTop.value = el.scrollTop > 2
  placeFadeBottom.value = el.scrollTop + el.clientHeight < el.scrollHeight - 2
}

function setupScrollFade() {
  const el = placeScrollRef.value
  if (!el) return
  updateScrollFade()
  el.addEventListener('scroll', updateScrollFade, { passive: true })
  resizeObserver = new ResizeObserver(updateScrollFade)
  resizeObserver.observe(el)
}

function teardownScrollFade() {
  const el = placeScrollRef.value
  if (el) el.removeEventListener('scroll', updateScrollFade)
  resizeObserver?.disconnect()
  resizeObserver = null
}

// ---------------------------------------------------------------------------
// Rolling count
// ---------------------------------------------------------------------------

const rollingPrev = ref<number | null>(null)
const rollingPrevSuffix = ref<string | undefined>(undefined)
const rollingDir = ref<'up' | 'down'>('up')
const rollingCur = ref(0)
const rollingCurSuffix = ref<string | undefined>(undefined)
let rollingTimer: ReturnType<typeof originalSetTimeout> | undefined

const rollingSuffixChanged = computed(
  () => rollingPrev.value !== null && rollingPrevSuffix.value !== rollingCurSuffix.value,
)

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

const hasFooterContent = computed(() => props.placementCount > 0 || props.sectionCount > 0)
const totalCount = computed(() => props.placementCount + props.sectionCount)

const footerSuffix = computed(() => {
  const n = totalCount.value
  if (props.blankCanvas) return n === 1 ? 'Component' : 'Components'
  return n === 1 ? 'Change' : 'Changes'
})

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------

watch(
  [totalCount, footerSuffix],
  ([count, suffix]) => {
    if (count > 0) {
      lastFooterCount.value = count
      lastFooterSuffix.value = suffix
    }
  },
  { immediate: true },
)

watch(hasFooterContent, (has) => {
  if (has) {
    if (!footerVisible.value) {
      footerCollapsed.value = true
      footerVisible.value = true
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          footerCollapsed.value = false
        })
      })
    } else {
      footerCollapsed.value = false
    }
    if (footerTimer !== undefined) clearTimeout(footerTimer)
  } else {
    footerCollapsed.value = true
    if (footerTimer !== undefined) clearTimeout(footerTimer)
    footerTimer = originalSetTimeout(() => {
      footerVisible.value = false
    }, 300)
  }
})

watch(totalCount, (newVal) => {
  if (newVal === rollingCur.value) return
  if (newVal === 0) {
    rollingCur.value = newVal
    rollingCurSuffix.value = footerSuffix.value
    rollingPrev.value = null
    return
  }
  rollingDir.value = newVal > rollingCur.value ? 'up' : 'down'
  rollingPrev.value = rollingCur.value
  rollingPrevSuffix.value = rollingCurSuffix.value
  rollingCur.value = newVal
  rollingCurSuffix.value = footerSuffix.value
  if (rollingTimer !== undefined) clearTimeout(rollingTimer)
  rollingTimer = originalSetTimeout(() => {
    rollingPrev.value = null
  }, 250)
})

watch(footerSuffix, (suffix) => {
  rollingCurSuffix.value = suffix
})

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

onMounted(async () => {
  await nextTick()
  setupScrollFade()
})

onBeforeUnmount(() => {
  if (footerTimer !== undefined) clearTimeout(footerTimer)
  if (rollingTimer !== undefined) clearTimeout(rollingTimer)
  teardownScrollFade()
})

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function handleSelect(type: ComponentType) {
  emit('select', type)
}

function handleDragStart(type: ComponentType, e: MouseEvent) {
  if (e.button === 0) emit('dragStart', type, e)
}

function handleBlankCanvasToggle() {
  emit('update:blankCanvas', !props.blankCanvas)
}

function handleWireframePurposeChange(e: Event) {
  emit('update:wireframePurpose', (e.target as HTMLTextAreaElement).value)
}
</script>

<template>
  <div
    class="dp-palette"
    :class="!isDarkMode && 'dp-light'"
    data-feedback-toolbar
    data-agentation-palette
    @click.stop
    @mousedown.stop
  >
    <div class="dp-header">
      <div class="dp-title">Layout Mode</div>
      <div class="dp-desc">
        Rearrange and resize existing elements, add new components, and explore layout ideas.
        Agent results may vary.{{ ' ' }}
        <a href="https://agentation.dev/features#layout-mode" target="_blank" rel="noopener noreferrer">Learn more.</a>
      </div>
    </div>

    <!-- Wireframe / Blank Canvas toggle -->
    <div
      :class="['dp-canvas-toggle', blankCanvas && 'dp-active']"
      @click="handleBlankCanvasToggle"
    >
      <span class="dp-canvas-toggle-icon">
        <svg viewBox="0 0 14 14" width="14" height="14" fill="none">
          <rect x="1" y="1" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1" />
          <circle cx="4.5" cy="4.5" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="7" cy="4.5" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="9.5" cy="4.5" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="4.5" cy="7" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="7" cy="7" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="9.5" cy="7" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="4.5" cy="9.5" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="7" cy="9.5" r="0.8" fill="currentColor" opacity=".6" />
          <circle cx="9.5" cy="9.5" r="0.8" fill="currentColor" opacity=".6" />
        </svg>
      </span>
      <span class="dp-canvas-toggle-label">Wireframe New Page</span>
    </div>

    <!-- Wireframe purpose textarea — only when wireframe active -->
    <div :class="['dp-collapse', !blankCanvas && 'dp-collapsed']">
      <div class="dp-collapse-inner">
        <textarea
          class="dp-input"
          placeholder="Describe this page to provide additional context for your agent."
          :value="wireframePurpose"
          rows="2"
          @input="handleWireframePurposeChange"
          @keydown.stop
        />
      </div>
    </div>

    <!-- Search filter -->
    <div class="dp-collapse">
      <div class="dp-collapse-inner">
        <div class="dp-search-wrap">
          <IconSearch :size="14" class="dp-search-icon" />
          <input
            class="dp-search-input"
            type="text"
            placeholder="Search components..."
            :value="searchQuery"
            @input="searchQuery = ($event.target as HTMLInputElement).value"
            @keydown.stop
          />
        </div>
      </div>
    </div>

    <!-- Component grid -->
    <div
      ref="placeScrollRef"
      :class="[
        'dp-scroll',
        placeFadeTop && 'dp-fade-top',
        placeFadeBottom && 'dp-fade-bottom',
      ]"
    >
      <div
        v-for="section in filteredRegistry"
        :key="section.section"
        class="dp-section"
      >
        <div class="dp-section-title">{{ section.section }}</div>
        <div
          v-for="item in section.items"
          :key="item.type"
          :class="[
            'dp-item',
            activeType === item.type && 'dp-item-active',
            blankCanvas && 'dp-item-wireframe',
          ]"
          @click="handleSelect(item.type)"
          @mousedown="(e) => handleDragStart(item.type, e as MouseEvent)"
        >
          <div class="dp-item-icon">
            <DesignPaletteIcon :type="item.type" />
          </div>
          <span class="dp-item-label">{{ item.label }}</span>
        </div>
      </div>
    </div>

    <!-- Footer: change count + clear -->
    <div
      v-if="footerVisible"
      :class="['dp-footer-wrap', footerCollapsed && 'dp-footer-hidden']"
    >
      <div class="dp-footer-inner">
        <div class="dp-footer-content">
          <div class="dp-footer">
            <span class="dp-footer-count">
              <template v-if="rollingPrev === null">
                {{ lastFooterCount }}{{ lastFooterSuffix ? ` ${lastFooterSuffix}` : '' }}
              </template>
              <template v-else-if="rollingSuffixChanged">
                <span class="dp-rolling">
                  <span style="visibility: hidden">{{ rollingCur }} {{ rollingCurSuffix }}</span>
                  <span
                    :key="`o${rollingPrev}-${rollingCur}`"
                    :class="['dp-rolling-num', rollingDir === 'up' ? 'dp-exit-up' : 'dp-exit-down']"
                  >{{ rollingPrev }} {{ rollingPrevSuffix }}</span>
                  <span
                    :key="`n${rollingCur}`"
                    :class="['dp-rolling-num', rollingDir === 'up' ? 'dp-enter-up' : 'dp-enter-down']"
                  >{{ rollingCur }} {{ rollingCurSuffix }}</span>
                </span>
              </template>
              <template v-else>
                <span class="dp-rolling">
                  <span style="visibility: hidden">{{ rollingCur }}</span>
                  <span
                    :key="`o${rollingPrev}-${rollingCur}`"
                    :class="['dp-rolling-num', rollingDir === 'up' ? 'dp-exit-up' : 'dp-exit-down']"
                  >{{ rollingPrev }}</span>
                  <span
                    :key="`n${rollingCur}`"
                    :class="['dp-rolling-num', rollingDir === 'up' ? 'dp-enter-up' : 'dp-enter-down']"
                  >{{ rollingCur }}</span>
                </span>
                {{ rollingCurSuffix ? ` ${rollingCurSuffix}` : '' }}
              </template>
            </span>
            <button class="dp-footer-clear" @click="emit('clearPlacements')">Clear</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes dp-num-exit-up {
  from { transform: translateY(0); opacity: 1; }
  to { transform: translateY(-110%); opacity: 0; }
}
@keyframes dp-num-enter-up {
  from { transform: translateY(110%); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}
@keyframes dp-num-exit-down {
  from { transform: translateY(0); opacity: 1; }
  to { transform: translateY(110%); opacity: 0; }
}
@keyframes dp-num-enter-down {
  from { transform: translateY(-110%); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}

/* Outer wrapper is layout-only — chrome lives in AgentationPanel. */
.dp-palette {
  cursor: default;
}

.dp-header {
  padding: 0 1rem 0.375rem;
}

.dp-title {
  font-size: 0.8125rem;
  font-weight: 500;
  color: #fff;
  letter-spacing: -0.0094em;

  .dp-light & {
    color: rgb(0 0 0 / 0.85);
  }
}

.dp-desc {
  font-size: 0.6875rem;
  font-weight: 300;
  color: rgb(255 255 255 / 0.45);
  margin-top: 2px;
  line-height: 14px;

  .dp-light & {
    color: rgb(0 0 0 / 0.45);
  }

  a {
    color: rgb(255 255 255 / 0.8);
    text-decoration: underline dotted;
    text-decoration-color: rgb(255 255 255 / 0.2);
    text-underline-offset: 2px;
    transition: color 0.15s ease;

    &:hover { color: #fff; }
  }

  .dp-light & a {
    color: rgb(0 0 0 / 0.6);
    text-decoration-color: rgb(0 0 0 / 0.2);

    &:hover { color: rgb(0 0 0 / 0.85); }
  }
}

/* Wireframe toggle */
.dp-canvas-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  margin: 0.25rem 1rem 0.25rem;
  padding: 0.375rem 0.5rem;
  border-radius: 0.5rem;
  cursor: pointer;
  border: 1px dashed rgb(255 255 255 / 0.1);
  background: transparent;
  transition: background 0.15s ease, border-color 0.15s ease;

  &:hover {
    background: rgb(255 255 255 / 0.04);
    border-color: rgb(255 255 255 / 0.15);
  }

  &.dp-active {
    background: #f97316;
    border-color: transparent;
    border-style: solid;
  }

  .dp-light & {
    border-color: rgb(0 0 0 / 0.08);

    &:hover {
      background: rgb(0 0 0 / 0.02);
      border-color: rgb(0 0 0 / 0.12);
    }
  }
}

.dp-canvas-toggle-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgb(255 255 255 / 0.35);

  .dp-active & { color: rgb(255 255 255 / 0.85); }

  .dp-light & { color: rgb(0 0 0 / 0.25); }
  .dp-light .dp-active & { color: rgb(255 255 255 / 0.85); }
}

.dp-canvas-toggle-label {
  font-size: 0.8125rem;
  font-weight: 400;
  color: rgb(255 255 255 / 0.6);
  letter-spacing: -0.0094em;

  .dp-active & { color: #fff; }
  .dp-light & { color: rgb(0 0 0 / 0.5); }
  .dp-light .dp-active & { color: #fff; }
}

/* Collapse wrapper (for wireframe textarea + search) */
.dp-collapse {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 0.2s ease, opacity 0.15s ease;
  opacity: 1;

  &.dp-collapsed {
    grid-template-rows: 0fr;
    opacity: 0;
  }
}

.dp-collapse-inner {
  overflow: hidden;
}

/* Wireframe purpose input */
.dp-input {
  display: block;
  width: calc(100% - 2rem);
  margin: 0.25rem 1rem 0.375rem;
  padding: 0.375rem 0.5rem;
  font-size: 0.8125rem;
  font-family: inherit;
  color: rgb(255 255 255 / 0.85);
  background: rgb(255 255 255 / 0.03);
  border: 1px solid rgb(255 255 255 / 0.1);
  border-radius: 0.375rem;
  resize: none;
  outline: none;
  transition: border-color 0.15s ease;
  letter-spacing: -0.0094em;

  &::placeholder { color: rgb(255 255 255 / 0.3); }

  &:focus {
    border-color: rgb(255 255 255 / 0.3);
    background: rgb(255 255 255 / 0.05);
  }

  .dp-light & {
    color: rgb(0 0 0 / 0.7);
    background: rgb(0 0 0 / 0.03);
    border-color: rgb(0 0 0 / 0.1);

    &::placeholder { color: rgb(0 0 0 / 0.3); }

    &:focus {
      border-color: rgb(0 0 0 / 0.25);
      background: rgb(0 0 0 / 0.05);
    }
  }
}

/* Search */
.dp-search-wrap {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  cursor: text;
  width: calc(100% - 2rem);
  margin: 0.25rem 1rem 0.375rem;
  padding: 0.375rem 0.5rem;
  font-size: 0.8125rem;
  font-family: inherit;
  color: rgb(255 255 255 / 0.85);
  background: rgb(255 255 255 / 0.03);
  border: 1px solid rgb(255 255 255 / 0.1);
  border-radius: 0.375rem;
  transition: border-color 0.15s ease;
  letter-spacing: -0.0094em;

  &:focus-within {
    border-color: rgb(255 255 255 / 0.3);
    background: rgb(255 255 255 / 0.05);
  }

  .dp-light & {
    color: rgb(0 0 0 / 0.7);
    background: rgb(0 0 0 / 0.03);
    border-color: rgb(0 0 0 / 0.1);

    &:focus-within {
      border-color: rgb(0 0 0 / 0.25);
      background: rgb(0 0 0 / 0.05);
    }
  }
}

.dp-search-icon {
  flex-shrink: 0;
  opacity: 0.35;
}

.dp-search-input {
  all: unset;
  flex: 1;
  min-width: 0;
  font: inherit;
  color: inherit;
  letter-spacing: inherit;

  &::placeholder { color: rgb(255 255 255 / 0.3); }

  .dp-light &::placeholder { color: rgb(0 0 0 / 0.3); }
}

/* Component grid scroll area */
.dp-scroll {
  max-height: 240px;
  overflow-y: auto;
  overflow-x: hidden;
  padding-top: 0.25rem;

  &.dp-fade-top {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, black 32px);
    mask-image: linear-gradient(to bottom, transparent 0, black 32px);
  }
  &.dp-fade-bottom {
    -webkit-mask-image: linear-gradient(to bottom, black calc(100% - 32px), transparent 100%);
    mask-image: linear-gradient(to bottom, black calc(100% - 32px), transparent 100%);
  }
  &.dp-fade-top.dp-fade-bottom {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, black 32px, black calc(100% - 32px), transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, black 32px, black calc(100% - 32px), transparent 100%);
  }

  &::-webkit-scrollbar { width: 3px; }
  &::-webkit-scrollbar-thumb {
    background: rgb(255 255 255 / 0.12);
    border-radius: 2px;
  }

  .dp-light & {
    &::-webkit-scrollbar-thumb { background: rgb(0 0 0 / 0.1); }
  }
}

.dp-section {
  padding: 0 1rem;

  & + & {
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid rgb(255 255 255 / 0.07);
  }

  .dp-light & + & {
    border-top-color: rgb(0 0 0 / 0.07);
  }
}

.dp-section-title {
  font-size: 0.6875rem;
  font-weight: 500;
  color: rgb(255 255 255 / 0.5);
  letter-spacing: -0.0094em;
  padding: 0 0 3px 3px;

  .dp-light & { color: rgb(0 0 0 / 0.4); }
}

.dp-item {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem;
  margin-bottom: 1px;
  border-radius: 0.375rem;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
  border: 1px solid transparent;
  user-select: none;
  min-height: 24px;

  &:hover { background: rgb(255 255 255 / 0.1); }

  &.dp-item-active {
    background: #3c82f7;
    border-color: transparent;
  }

  &.dp-item-wireframe.dp-item-active { background: #f97316; }

  .dp-light & {
    &:hover { background: rgb(0 0 0 / 0.05); }
    &.dp-item-active { background: #3c82f7; border-color: transparent; }
    &.dp-item-wireframe.dp-item-active { background: #f97316; }
  }
}

.dp-item-icon {
  width: 20px;
  height: 16px;
  border-radius: 2px;
  border: 1px dashed rgb(255 255 255 / 0.15);
  background: rgb(255 255 255 / 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
  color: rgb(255 255 255 / 0.45);

  svg { display: block; width: 20px; height: 16px; }

  .dp-item-active & {
    border-color: rgb(255 255 255 / 0.3);
    background: rgb(255 255 255 / 0.15);
    color: #fff;
  }

  .dp-light & {
    border-color: rgb(0 0 0 / 0.12);
    background: rgb(0 0 0 / 0.02);
    color: rgb(0 0 0 / 0.4);
  }

  .dp-light .dp-item-active & {
    border-color: rgb(255 255 255 / 0.3);
    background: rgb(255 255 255 / 0.15);
    color: #fff;
  }
}

.dp-item-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: rgb(255 255 255 / 0.85);
  letter-spacing: -0.0094em;
  line-height: 1;
  min-width: 0;

  .dp-item-active & { color: #fff; font-weight: 600; }
  .dp-light & { color: rgb(0 0 0 / 0.7); }
  .dp-light .dp-item-active & { color: #fff; font-weight: 600; }
}

/* Footer */
.dp-footer-wrap {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 0.25s cubic-bezier(0.32, 0.72, 0, 1);

  &.dp-footer-hidden { grid-template-rows: 0fr; }
}

.dp-footer-inner { overflow: hidden; }

.dp-footer-content {
  opacity: 1;
  transform: translateY(0);
  transition: opacity 0.15s ease, transform 0.15s ease;

  .dp-footer-hidden & {
    opacity: 0;
    transform: translateY(4px);
  }
}

.dp-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
  padding: 0 1rem;
  margin-top: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid rgb(255 255 255 / 0.07);

  .dp-light & { border-top-color: rgb(0 0 0 / 0.07); }
}

.dp-footer-count {
  font-size: 0.8125rem;
  font-weight: 400;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.5);

  .dp-light & { color: rgb(0 0 0 / 0.5); }
}

.dp-footer-clear {
  font-size: 0.8125rem;
  font-weight: 400;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.5);
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
  font-family: inherit;
  transition: color 0.15s ease;

  &:hover { color: rgb(255 255 255 / 0.7); }

  .dp-light & {
    color: rgb(0 0 0 / 0.5);
    &:hover { color: rgb(0 0 0 / 0.6); }
  }
}

/* Rolling count number */
.dp-rolling {
  display: inline-block;
  overflow: hidden;
  height: 1.15em;
  position: relative;
  vertical-align: bottom;
}

.dp-rolling-num {
  position: absolute;
  left: 0;
  top: 0;
}

.dp-exit-up { animation: dp-num-exit-up 0.25s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
.dp-enter-up { animation: dp-num-enter-up 0.25s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
.dp-exit-down { animation: dp-num-exit-down 0.25s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
.dp-enter-down { animation: dp-num-enter-down 0.25s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
</style>
