<script setup lang="ts">
// =============================================================================
// PropertyGroup — Collapsible folder (1:1 port from Dialkit Folder.tsx)
// =============================================================================

import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'

const props = withDefaults(defineProps<{
  title: string
  defaultOpen?: boolean
  isRoot?: boolean
  inline?: boolean
}>(), {
  defaultOpen: true,
  isRoot: false,
  inline: false,
})

const emit = defineEmits<{
  'open-change': [isOpen: boolean]
}>()

const isOpen = ref(props.defaultOpen)
const contentRef = ref<HTMLDivElement | null>(null)
const contentHeight = ref<number | undefined>(undefined)

// Track content height for explicit panel sizing
let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  const el = contentRef.value
  if (!el) return

  resizeObserver = new ResizeObserver(() => {
    if (isOpen.value) {
      const h = el.offsetHeight
      if (contentHeight.value !== h) {
        contentHeight.value = h
      }
    }
  })
  resizeObserver.observe(el)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
})

function handleToggle() {
  if (props.inline && props.isRoot) return
  isOpen.value = !isOpen.value
  emit('open-change', isOpen.value)
}

// Dynamic class binding
const folderClass = computed(() => [
  'property-group',
  props.isRoot ? 'property-group-root' : '',
])

const headerClass = computed(() => [
  'property-group-header',
  props.isRoot ? 'panel-header' : '',
])

const titleClass = computed(() => [
  'property-group-title',
  props.isRoot ? 'property-group-title-root' : '',
])
</script>

<template>
  <div :ref="(el) => { if (isRoot) contentRef = el as HTMLDivElement | null }" :class="folderClass">
    <div :class="headerClass" @click="handleToggle">
      <div class="property-group-header-top">
        <!-- Root title only shows when open -->
        <template v-if="isRoot">
          <div v-if="isOpen" class="property-group-title-row">
            <span :class="titleClass">{{ title }}</span>
          </div>
        </template>
        <template v-else>
          <div class="property-group-title-row">
            <span :class="titleClass">{{ title }}</span>
          </div>
        </template>

        <!-- Root panel icon (panel-icon class was undefined in SCSS — no styles applied) -->
        <svg
          v-if="isRoot && !inline"
          class="panel-icon"
          viewBox="0 0 16 16"
          fill="none"
        >
          <path opacity="0.5" d="M6.84766 11.75C6.78583 11.9899 6.75 12.2408 6.75 12.5C6.75 12.7592 6.78583 13.0101 6.84766 13.25H2C1.58579 13.25 1.25 12.9142 1.25 12.5C1.25 12.0858 1.58579 11.75 2 11.75H6.84766ZM14 11.75C14.4142 11.75 14.75 12.0858 14.75 12.5C14.75 12.9142 14.4142 13.25 14 13.25H12.6523C12.7142 13.0101 12.75 12.7592 12.75 12.5C12.75 12.2408 12.7142 11.9899 12.6523 11.75H14ZM3.09766 7.25C3.03583 7.48994 3 7.74075 3 8C3 8.25925 3.03583 8.51006 3.09766 8.75H2C1.58579 8.75 1.25 8.41421 1.25 8C1.25 7.58579 1.58579 7.25 2 7.25H3.09766ZM14 7.25C14.4142 7.25 14.75 7.58579 14.75 8C14.75 8.41421 14.4142 8.75 14 8.75H8.90234C8.96417 8.51006 9 8.25925 9 8C9 7.74075 8.96417 7.48994 8.90234 7.25H14ZM7.59766 2.75C7.53583 2.98994 7.5 3.24075 7.5 3.5C7.5 3.75925 7.53583 4.01006 7.59766 4.25H2C1.58579 4.25 1.25 3.91421 1.25 3.5C1.25 3.08579 1.58579 2.75 2 2.75H7.59766ZM14 2.75C14.4142 2.75 14.75 3.08579 14.75 3.5C14.75 3.91421 14.4142 4.25 14 4.25H13.4023C13.4642 4.01006 13.5 3.75925 13.5 3.5C13.5 3.24075 13.4642 2.98994 13.4023 2.75H14Z" fill="currentColor"/>
          <circle cx="6" cy="8" r="0.998596" fill="currentColor" stroke="currentColor" stroke-width="1.25"/>
          <circle cx="10.4999" cy="3.5" r="0.998657" fill="currentColor" stroke="currentColor" stroke-width="1.25"/>
          <circle cx="9.75015" cy="12.5" r="0.997986" fill="currentColor" stroke="currentColor" stroke-width="1.25"/>
        </svg>

        <!-- Non-root chevron icon -->
        <Motion
          v-if="!isRoot"
          tag="svg"
          class="property-group-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          :initial="false"
          :animate="{ rotate: isOpen ? 0 : 180 }"
          :transition="{ type: 'spring', visualDuration: 0.35, bounce: 0.15 }"
        >
          <path d="M6 9.5L12 15.5L18 9.5" />
        </Motion>
      </div>

      <!-- Toolbar slot for root (panel-toolbar class was undefined in SCSS — no styles applied) -->
      <div v-if="isRoot && isOpen" class="panel-toolbar" @click.stop>
        <slot name="toolbar" />
      </div>
    </div>

    <AnimatePresence :initial="false">
      <Motion
        v-if="isOpen"
        tag="div"
        class="property-group-content"
        :initial="isRoot ? undefined : { height: 0, opacity: 0 }"
        :animate="isRoot ? undefined : { height: 'auto', opacity: 1 }"
        :exit="isRoot ? undefined : { height: 0, opacity: 0 }"
        :transition="isRoot ? undefined : { type: 'spring', visualDuration: 0.35, bounce: 0.1 }"
        :style="isRoot ? undefined : { clipPath: 'inset(0 -20px)' }"
      >
        <div class="property-group-inner">
          <slot />
        </div>
      </Motion>
    </AnimatePresence>
  </div>
</template>

<style scoped>
/* Design tokens — inherited from parent control-panel-root via CSS custom properties */

.property-group {
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);

  &:last-child:not(.property-group-root) {
    padding-bottom: 0;
    margin-bottom: 0;
    border-bottom: none;
  }
}

.property-group-root {
  padding-bottom: 0;
  margin-bottom: 0;
  border-bottom: none;
}

.property-group-header {
  cursor: pointer;
  user-select: none;
}

/* When isRoot, the header gets panel-header styling (duplicated from panel.vue) */
.panel-header {
  position: sticky;
  top: -14px;
  z-index: 2;
  padding: 14px 0 10px 0;
  margin: -14px 0 10px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  background: var(--cp-glass-bg);
}

.property-group-header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0 8px 0;
}

.property-group-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cp-text-section);
  letter-spacing: -0.01em;
  transform: translateY(-0.5px);
  transition: color 0.15s;
}

.property-group-title-root {
  font-size: 15px;
  font-weight: 600;
  color: var(--cp-text-root);
  transform: translateZ(0);
}

.property-group-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
}

/* panel-icon was undefined in original SCSS — no rules needed, class is a no-op */
.panel-icon {}

.property-group-icon {
  width: 20px;
  height: 20px;
  padding: 2px;
  box-sizing: border-box;
  flex-shrink: 0;
  color: var(--cp-text-label);
  opacity: 0.6;
}

.property-group-content {
  will-change: transform;
}

.property-group-inner {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 10px;
}

/* panel-toolbar was undefined in original SCSS — no rules needed, class is a no-op */
.panel-toolbar {}
</style>
