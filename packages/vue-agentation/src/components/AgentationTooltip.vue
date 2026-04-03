<template>
  <!-- Trigger wrapper — inherits class/style from parent via $attrs -->
  <span
    ref="triggerRef"
    v-bind="$attrs"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
  >
    <slot />
  </span>

  <!-- Tooltip portal rendered into document.body -->
  <Teleport to="body">
    <div
      v-if="shouldRender"
      data-feedback-toolbar
      :style="{
        position: 'fixed',
        top: `${position.top}px`,
        right: `${position.right}px`,
        transform: 'translateY(-50%)',
        padding: '6px 10px',
        background: '#383838',
        color: 'rgba(255, 255, 255, 0.7)',
        fontSize: '11px',
        fontWeight: 400,
        lineHeight: '14px',
        borderRadius: '10px',
        width: '180px',
        textAlign: 'left',
        zIndex: 100020,
        pointerEvents: 'none',
        boxShadow: '0px 1px 8px rgba(0, 0, 0, 0.28)',
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.15s ease',
      }"
    >
      {{ content }}
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onUnmounted } from "vue";
import { originalSetTimeout } from "../utils/freeze-animations";

// Attrs (class, style, etc.) passed through to the trigger span
defineOptions({ inheritAttrs: false });

defineProps<{
  content: string;
}>();

const triggerRef = ref<HTMLSpanElement | null>(null);
const visible = ref(false);
const shouldRender = ref(false);
const position = ref({ top: 0, right: 0 });

// Timer refs — use originalSetTimeout to bypass animation-freeze patch
let timeoutId: ReturnType<typeof originalSetTimeout> | null = null;
let exitTimeoutId: ReturnType<typeof originalSetTimeout> | null = null;

function updatePosition(): void {
  if (!triggerRef.value) return;
  const rect = triggerRef.value.getBoundingClientRect();
  position.value = {
    top: rect.top + rect.height / 2,
    right: window.innerWidth - rect.left + 8,
  };
}

function handleMouseEnter(): void {
  shouldRender.value = true;
  if (exitTimeoutId !== null) {
    clearTimeout(exitTimeoutId);
    exitTimeoutId = null;
  }
  updatePosition();
  timeoutId = originalSetTimeout(() => {
    visible.value = true;
  }, 500);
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

onUnmounted(() => {
  if (timeoutId !== null) clearTimeout(timeoutId);
  if (exitTimeoutId !== null) clearTimeout(exitTimeoutId);
});
</script>
