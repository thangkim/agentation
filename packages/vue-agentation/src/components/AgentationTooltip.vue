<template>
  <!-- Trigger wrapper — default slot is the trigger content (matches the
       original AgentationTooltip API used by HelpTooltip and the spec card).
       The Teleport lives INSIDE the trigger so this component stays
       single-root — parent scoped-CSS attributes (data-v-…) propagate to the
       span via Vue's automatic single-root scope inheritance. -->
  <span
    ref="triggerRef"
    v-bind="$attrs"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
    @focusin="handleMouseEnter"
    @focusout="handleMouseLeave"
  >
    <slot />

    <!-- Tooltip portal rendered into document.body so ancestor overflow can't
         clip it. Teleport children render at the target; the Teleport itself
         contributes nothing to the inline DOM, so nesting it inside the span
         is purely a template-structure detail. -->
    <Teleport to="body">
      <div
        v-if="shouldRender"
        :class="[
          'ag-tooltip-portal',
          `ag-tooltip-portal--${props.placement}`,
          isDarkMode ? 'ag-tooltip-portal--dark' : 'ag-tooltip-portal--light',
        ]"
        data-feedback-toolbar
        :style="portalStyle"
        role="tooltip"
      >
        <!-- Rich tooltip body via `#content` slot, or fall back to the simple
             `content` prop. Default slot is reserved for the TRIGGER above. -->
        <slot name="content">{{ content }}</slot>
      </div>
    </Teleport>
  </span>
</template>

<script setup lang="ts">
import { ref, computed, onUnmounted, watch, type CSSProperties } from "vue";
import { originalSetTimeout } from "../utils/freeze-animations";

// Attrs (class, style, etc.) passed through to the trigger span
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** Simple-text tooltip body. Default slot overrides this when provided. */
    content?: string;
    /** Where the tooltip anchors relative to its trigger.
     *  - 'left' (default): vertically centered, anchored to the LEFT — the
     *    original HelpTooltip sidebar shape (180px wide, multi-line).
     *  - 'top' : compact bubble centered above the trigger.
     *  - 'bottom': compact bubble centered below the trigger. */
    placement?: "left" | "top" | "bottom";
    /** Hover-in delay before the tooltip becomes visible (ms). */
    delay?: number;
    /** Auto-size to content instead of the 180px fixed width used for 'left'. */
    compact?: boolean;
    /** When true, the tooltip never shows (used by the toolbar's click-then-
     *  suppress pattern). Internal hover state still tracks, so toggling back
     *  to false during a hover doesn't immediately pop the tooltip. */
    disabled?: boolean;
    /** Render dark vs. light theme. Defaults to dark (existing behaviour).
     *  Pass `false` to swap to the light-mode look the toolbar uses in light
     *  theme (white bg, dark text, subtle border + shadow). */
    isDarkMode?: boolean;
  }>(),
  {
    content: "",
    placement: "left",
    delay: 500,
    compact: undefined,
    disabled: false,
    isDarkMode: true,
  },
);

const isCompact = computed(
  () => props.compact ?? props.placement !== "left",
);

const triggerRef = ref<HTMLSpanElement | null>(null);
const visible = ref(false);
const shouldRender = ref(false);
const position = ref({ top: 0, left: 0, right: 0 });

let timeoutId: ReturnType<typeof originalSetTimeout> | null = null;
let exitTimeoutId: ReturnType<typeof originalSetTimeout> | null = null;

function updatePosition(): void {
  if (!triggerRef.value) return;
  const rect = triggerRef.value.getBoundingClientRect();

  if (props.placement === "top") {
    // Bottom-center of the tooltip anchors 6px above the trigger top.
    position.value = {
      top: rect.top - 6,
      left: rect.left + rect.width / 2,
      right: 0,
    };
  } else if (props.placement === "bottom") {
    // Top-center of the tooltip anchors 6px below the trigger bottom.
    position.value = {
      top: rect.bottom + 6,
      left: rect.left + rect.width / 2,
      right: 0,
    };
  } else {
    // 'left' — vertically centered, anchored 8px to the left of the trigger.
    position.value = {
      top: rect.top + rect.height / 2,
      left: 0,
      right: window.innerWidth - rect.left + 8,
    };
  }
}

const portalStyle = computed<CSSProperties>(() => {
  const compact = props.placement !== "left";
  const light = !props.isDarkMode;

  // Theme palettes — dark is the canonical look the codebase already used;
  // light mirrors the previous `.button-tooltip` light-mode override
  // (white bg, dark text, soft layered shadow + hairline border).
  let background: string;
  let color: string;
  let boxShadow: string;
  if (light) {
    background = "#ffffff";
    color = "rgba(0, 0, 0, 0.85)";
    boxShadow =
      "0 2px 8px rgba(0, 0, 0, 0.08), 0 4px 16px rgba(0, 0, 0, 0.06), 0 0 0 1px rgba(0, 0, 0, 0.04)";
  } else if (compact) {
    background = "#1a1a1a";
    color = "rgba(255, 255, 255, 0.92)";
    boxShadow = "0px 1px 8px rgba(0, 0, 0, 0.28)";
  } else {
    background = "#383838";
    color = "rgba(255, 255, 255, 0.7)";
    boxShadow = "0px 1px 8px rgba(0, 0, 0, 0.28)";
  }

  const base: CSSProperties = {
    position: "fixed",
    background,
    color,
    fontFamily:
      "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: "11px",
    fontWeight: compact ? 500 : 400,
    lineHeight: "1.2",
    borderRadius: compact ? "6px" : "10px",
    padding: compact ? "5px 9px" : "6px 10px",
    textAlign: "left",
    zIndex: 100020,
    pointerEvents: "none",
    boxShadow,
    opacity: visible.value ? 1 : 0,
    transition: "opacity 0.15s ease, transform 0.15s ease",
    whiteSpace: "nowrap",
  };

  if (props.placement === "top") {
    return {
      ...base,
      top: `${position.value.top}px`,
      left: `${position.value.left}px`,
      transform: `translate(-50%, -100%) scale(${visible.value ? 1 : 0.95})`,
    };
  }

  if (props.placement === "bottom") {
    return {
      ...base,
      top: `${position.value.top}px`,
      left: `${position.value.left}px`,
      transform: `translate(-50%, 0) scale(${visible.value ? 1 : 0.95})`,
    };
  }

  // 'left'
  return {
    ...base,
    top: `${position.value.top}px`,
    right: `${position.value.right}px`,
    transform: "translateY(-50%)",
    width: isCompact.value ? "auto" : "180px",
    whiteSpace: isCompact.value ? "nowrap" : "normal",
  };
});

function handleMouseEnter(): void {
  if (props.disabled) return;
  shouldRender.value = true;
  if (exitTimeoutId !== null) {
    clearTimeout(exitTimeoutId);
    exitTimeoutId = null;
  }
  updatePosition();
  timeoutId = originalSetTimeout(() => {
    visible.value = true;
  }, props.delay);
}

function handleMouseLeave(): void {
  if (timeoutId !== null) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
  visible.value = false;
  // Keep rendered during exit animation (0.15s)
  exitTimeoutId = originalSetTimeout(() => {
    shouldRender.value = false;
  }, 150);
}

// When `disabled` flips true while a tooltip is in flight, dismiss it. This
// matches the toolbar's "click suppresses tooltips" pattern.
watch(
  () => props.disabled,
  (now) => {
    if (now) handleMouseLeave();
  },
);

onUnmounted(() => {
  if (timeoutId !== null) clearTimeout(timeoutId);
  if (exitTimeoutId !== null) clearTimeout(exitTimeoutId);
});
</script>

<style scoped>
/* The arrow is a small rotated square anchored on the side that touches the
   trigger. Background colour matches the bubble for each theme so the arrow
   visually merges into the tooltip body. */
.ag-tooltip-portal {
  position: fixed;
}

.ag-tooltip-portal::after {
  content: "";
  position: absolute;
  width: 6px;
  height: 6px;
  /* Square rotated 45deg — visible portion is the half facing the trigger. */
}

/* --- placement === 'top' (bubble above trigger): arrow points DOWN --- */
.ag-tooltip-portal--top::after {
  left: 50%;
  top: calc(100% - 3px);
  transform: translateX(-50%) rotate(45deg);
  border-radius: 0 0 1px 0;
}

/* --- placement === 'bottom' (bubble below trigger): arrow points UP --- */
.ag-tooltip-portal--bottom::after {
  left: 50%;
  bottom: calc(100% - 3px);
  transform: translateX(-50%) rotate(45deg);
  border-radius: 1px 0 0 0;
}

/* --- placement === 'left' (bubble left of trigger): arrow points RIGHT --- */
.ag-tooltip-portal--left::after {
  top: 50%;
  left: calc(100% - 3px);
  transform: translateY(-50%) rotate(45deg);
  border-radius: 0 1px 0 0;
}

/* Theme colours for the arrow — kept in sync with the bubble background. */
.ag-tooltip-portal--dark.ag-tooltip-portal--top::after,
.ag-tooltip-portal--dark.ag-tooltip-portal--bottom::after {
  background: #1a1a1a;
}

.ag-tooltip-portal--dark.ag-tooltip-portal--left::after {
  background: #383838;
}

.ag-tooltip-portal--light::after {
  background: #ffffff;
  /* Subtle border so the arrow stays visible against the page. */
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.04);
}
</style>
