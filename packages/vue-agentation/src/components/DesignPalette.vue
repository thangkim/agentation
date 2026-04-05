<script setup lang="ts">
// =============================================================================
// Design Palette — Component picker panel for Layout Mode
// =============================================================================

import { ref, watch, onMounted, onBeforeUnmount, nextTick, computed } from "vue";
import { COMPONENT_REGISTRY, type ComponentType } from "../utils/design-mode-types";
import { originalSetTimeout } from "../utils/freeze-animations";
import DesignPaletteIcon from "./DesignPaletteIcon.vue";
import { IconSearch } from "./icons";
import styles from "../styles/design-mode.module.scss";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type { ComponentType };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function scrollFadeClass(el: HTMLDivElement | null): string {
  if (!el) return "";
  const top = el.scrollTop > 2;
  const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
  return [top ? styles.fadeTop : "", bottom ? styles.fadeBottom : ""].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// RollingCount sub-state (managed inline — avoids a separate component)
// ---------------------------------------------------------------------------

// We track rolling animation state in the parent rather than a child component.
// This mirrors the React RollingCount in the original palette.

// ---------------------------------------------------------------------------
// Props / Emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  activeType: ComponentType | null;
  isDarkMode: boolean;
  sectionCount: number;
  visible: boolean;
  placementCount: number;
  blankCanvas: boolean;
  wireframePurpose: string;
  toolbarNearBottom?: boolean;
  onDetectSections?: () => void;
  onExited?: () => void;
}>();

const emit = defineEmits<{
  "update:activeType": [type: ComponentType | null];
  "select": [type: ComponentType];
  "clearPlacements": [];
  "dragStart": [type: ComponentType, e: MouseEvent];
  "update:blankCanvas": [on: boolean];
  "update:wireframePurpose": [purpose: string];
}>();

// ---------------------------------------------------------------------------
// Animation state
// ---------------------------------------------------------------------------

const mounted = ref(false);
const animClass = ref<"enter" | "exit">("exit");

// Footer
const footerVisible = ref(false);
const footerCollapsed = ref(true);
const lastFooterCount = ref(0);
const lastFooterSuffix = ref("");

// Search filter
const searchQuery = ref("");
const filteredRegistry = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return COMPONENT_REGISTRY;
  return COMPONENT_REGISTRY
    .map(section => ({
      ...section,
      items: section.items.filter(item =>
        item.label.toLowerCase().includes(q) || item.type.toLowerCase().includes(q),
      ),
    }))
    .filter(section => section.items.length > 0);
});

// Scroll fade
const placeScrollRef = ref<HTMLDivElement | null>(null);
const placeFade = ref("");

// Rolling count animation
const rollingPrev = ref<number | null>(null);
const rollingPrevSuffix = ref<string | undefined>(undefined);
const rollingDir = ref<"up" | "down">("up");
const rollingCur = ref(0);
const rollingCurSuffix = ref<string | undefined>(undefined);
let rollingTimer: ReturnType<typeof originalSetTimeout> | undefined;

// Timers
let rafHandle = 0;
let exitTimer: ReturnType<typeof originalSetTimeout> | undefined;
let footerTimer: ReturnType<typeof originalSetTimeout> | undefined;

// ---------------------------------------------------------------------------
// Computed
// ---------------------------------------------------------------------------

const hasFooterContent = computed(() => props.placementCount > 0 || props.sectionCount > 0);
const totalCount = computed(() => props.placementCount + props.sectionCount);

const footerSuffix = computed(() => {
  const n = totalCount.value;
  if (props.blankCanvas) return n === 1 ? "Component" : "Components";
  return n === 1 ? "Change" : "Changes";
});

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------

watch(
  () => props.visible,
  (v) => {
    if (v) {
      mounted.value = true;
      if (exitTimer !== undefined) clearTimeout(exitTimer);
      cancelAnimationFrame(rafHandle);
      rafHandle = requestAnimationFrame(() => {
        rafHandle = requestAnimationFrame(() => {
          animClass.value = "enter";
        });
      });
    } else {
      cancelAnimationFrame(rafHandle);
      animClass.value = "exit";
      if (exitTimer !== undefined) clearTimeout(exitTimer);
      exitTimer = originalSetTimeout(() => {
        mounted.value = false;
        props.onExited?.();
      }, 200);
    }
  },
  { immediate: true },
);

// Update last footer count/suffix whenever content changes
watch(
  [totalCount, footerSuffix],
  ([count, suffix]) => {
    if (count > 0) {
      lastFooterCount.value = count;
      lastFooterSuffix.value = suffix;
    }
  },
  { immediate: true },
);

// Footer visibility animation
watch(hasFooterContent, (has) => {
  if (has) {
    if (!footerVisible.value) {
      footerCollapsed.value = true;
      footerVisible.value = true;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          footerCollapsed.value = false;
        });
      });
    } else {
      footerCollapsed.value = false;
    }
    if (footerTimer !== undefined) clearTimeout(footerTimer);
  } else {
    footerCollapsed.value = true;
    if (footerTimer !== undefined) clearTimeout(footerTimer);
    footerTimer = originalSetTimeout(() => {
      footerVisible.value = false;
    }, 300);
  }
});

// Rolling count — react to totalCount changes
watch(totalCount, (newVal) => {
  if (newVal === rollingCur.value) return;
  // Skip animation when hitting 0
  if (newVal === 0) {
    rollingCur.value = newVal;
    rollingCurSuffix.value = footerSuffix.value;
    rollingPrev.value = null;
    return;
  }
  rollingDir.value = newVal > rollingCur.value ? "up" : "down";
  rollingPrev.value = rollingCur.value;
  rollingPrevSuffix.value = rollingCurSuffix.value;
  rollingCur.value = newVal;
  rollingCurSuffix.value = footerSuffix.value;
  if (rollingTimer !== undefined) clearTimeout(rollingTimer);
  rollingTimer = originalSetTimeout(() => {
    rollingPrev.value = null;
  }, 250);
});

watch(footerSuffix, (suffix) => {
  rollingCurSuffix.value = suffix;
});

// Scroll fade: update after mounted changes and on mount
watch(
  mounted,
  async (isMounted) => {
    if (!isMounted) return;
    await nextTick();
    updateScrollFade();
  },
);

// ---------------------------------------------------------------------------
// Scroll fade helpers
// ---------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null;

function updateScrollFade() {
  placeFade.value = scrollFadeClass(placeScrollRef.value);
}

function setupScrollFade() {
  const el = placeScrollRef.value;
  if (!el) return;
  updateScrollFade();
  el.addEventListener("scroll", updateScrollFade, { passive: true });
  resizeObserver = new ResizeObserver(updateScrollFade);
  resizeObserver.observe(el);
}

function teardownScrollFade() {
  const el = placeScrollRef.value;
  if (el) el.removeEventListener("scroll", updateScrollFade);
  resizeObserver?.disconnect();
  resizeObserver = null;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

onMounted(() => {
  // If initially visible, kick off enter animation
  if (props.visible) {
    mounted.value = true;
    rafHandle = requestAnimationFrame(() => {
      rafHandle = requestAnimationFrame(() => {
        animClass.value = "enter";
      });
    });
  }
  setupScrollFade();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafHandle);
  if (exitTimer !== undefined) clearTimeout(exitTimer);
  if (footerTimer !== undefined) clearTimeout(footerTimer);
  if (rollingTimer !== undefined) clearTimeout(rollingTimer);
  teardownScrollFade();
});

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function handleSelect(type: ComponentType) {
  emit("select", type);
}

function handleDragStart(type: ComponentType, e: MouseEvent) {
  if (e.button === 0) emit("dragStart", type, e);
}

function handleBlankCanvasToggle() {
  emit("update:blankCanvas", !props.blankCanvas);
}

function handleWireframePurposeChange(e: Event) {
  emit("update:wireframePurpose", (e.target as HTMLTextAreaElement).value);
}

function handleTransitionEnd(e: TransitionEvent) {
  if (e.target !== e.currentTarget) return;
  if (!props.visible) {
    if (exitTimer !== undefined) clearTimeout(exitTimer);
    mounted.value = false;
    animClass.value = "exit";
    props.onExited?.();
  }
}

// ---------------------------------------------------------------------------
// Rolling count display helpers
// ---------------------------------------------------------------------------

const rollingSuffixChanged = computed(
  () => rollingPrev.value !== null && rollingPrevSuffix.value !== rollingCurSuffix.value,
);
</script>

<template>
  <div
    v-if="mounted"
    :class="[styles.palette, styles[animClass], !isDarkMode ? styles.light : '']"
    :style="toolbarNearBottom ? { bottom: 'auto', top: 'calc(100% + 0.5rem)' } : undefined"
    data-feedback-toolbar
    data-agentation-palette
    @click.stop
    @mousedown.stop
    @transitionend="handleTransitionEnd"
  >
    <!-- Panel header -->
    <div :class="styles.paletteHeader">
      <div :class="styles.paletteHeaderTitle">Layout Mode</div>
      <div :class="styles.paletteHeaderDesc">
        Rearrange and resize existing elements, add new components, and explore layout ideas.
        Agent results may vary.{{ " " }}
        <a href="https://agentation.dev/features#layout-mode" target="_blank" rel="noopener noreferrer">Learn more.</a>
      </div>
    </div>

    <!-- Wireframe / Blank Canvas toggle -->
    <div
      :class="[styles.canvasToggle, blankCanvas ? styles.active : '']"
      @click="handleBlankCanvasToggle"
    >
      <span :class="styles.canvasToggleIcon">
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
      <span :class="styles.canvasToggleLabel">Wireframe New Page</span>
    </div>

    <!-- Wireframe purpose textarea — only when wireframe active -->
    <div :class="[styles.wireframePurposeWrap, !blankCanvas ? styles.collapsed : '']">
      <div :class="styles.wireframePurposeInner">
        <textarea
          :class="styles.wireframePurposeInput"
          placeholder="Describe this page to provide additional context for your agent."
          :value="wireframePurpose"
          rows="2"
          @input="handleWireframePurposeChange"
          @keydown.stop
        />
      </div>
    </div>

    <!-- Search filter -->
    <div :class="styles.wireframePurposeWrap">
      <div :class="styles.wireframePurposeInner">
        <div :class="styles.paletteSearchWrap">
          <IconSearch :size="14" :class="styles.paletteSearchIcon" />
          <input
            :class="styles.paletteSearchInput"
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
      :class="[styles.placeScroll, placeFade]"
    >
      <div
        v-for="section in filteredRegistry"
        :key="section.section"
        :class="styles.paletteSection"
      >
        <div :class="styles.paletteSectionTitle">{{ section.section }}</div>
        <div
          v-for="item in section.items"
          :key="item.type"
          :class="[
            styles.paletteItem,
            activeType === item.type ? styles.active : '',
            blankCanvas ? styles.wireframe : '',
          ]"
          @click="handleSelect(item.type)"
          @mousedown="(e) => handleDragStart(item.type, e as MouseEvent)"
        >
          <div :class="styles.paletteItemIcon">
            <DesignPaletteIcon :type="item.type" />
          </div>
          <span :class="styles.paletteItemLabel">{{ item.label }}</span>
        </div>
      </div>
    </div>

    <!-- Footer: change count + clear -->
    <div
      v-if="footerVisible"
      :class="[styles.paletteFooterWrap, footerCollapsed ? styles.footerHidden : '']"
    >
      <div :class="styles.paletteFooterInner">
        <div :class="styles.paletteFooterInnerContent">
          <div :class="styles.paletteFooter">
            <span :class="styles.paletteFooterCount">
              <!-- Rolling count animation -->
              <template v-if="rollingPrev === null">
                {{ lastFooterCount }}{{ lastFooterSuffix ? ` ${lastFooterSuffix}` : "" }}
              </template>
              <template v-else-if="rollingSuffixChanged">
                <!-- Suffix changed — roll the whole label -->
                <span :class="styles.rollingWrap">
                  <span style="visibility: hidden">{{ rollingCur }} {{ rollingCurSuffix }}</span>
                  <span
                    :key="`o${rollingPrev}-${rollingCur}`"
                    :class="[styles.rollingNum, rollingDir === 'up' ? styles.exitUp : styles.exitDown]"
                  >{{ rollingPrev }} {{ rollingPrevSuffix }}</span>
                  <span
                    :key="`n${rollingCur}`"
                    :class="[styles.rollingNum, rollingDir === 'up' ? styles.enterUp : styles.enterDown]"
                  >{{ rollingCur }} {{ rollingCurSuffix }}</span>
                </span>
              </template>
              <template v-else>
                <!-- Only number changed — roll just the number -->
                <span :class="styles.rollingWrap">
                  <span style="visibility: hidden">{{ rollingCur }}</span>
                  <span
                    :key="`o${rollingPrev}-${rollingCur}`"
                    :class="[styles.rollingNum, rollingDir === 'up' ? styles.exitUp : styles.exitDown]"
                  >{{ rollingPrev }}</span>
                  <span
                    :key="`n${rollingCur}`"
                    :class="[styles.rollingNum, rollingDir === 'up' ? styles.enterUp : styles.enterDown]"
                  >{{ rollingCur }}</span>
                </span>
                {{ rollingCurSuffix ? ` ${rollingCurSuffix}` : "" }}
              </template>
            </span>
            <button :class="styles.paletteFooterClear" @click="emit('clearPlacements')">
              Clear
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
