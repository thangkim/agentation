<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, type CSSProperties } from "vue";
import { originalSetTimeout } from "../utils/freeze-animations";
import { useFloatingDrag } from "../composables/use-floating-drag";
import { usePopupPair } from "../composables/use-popup-pair";

// =============================================================================
// Props / Emits
// =============================================================================

const props = withDefaults(
  defineProps<{
    lightMode?: boolean;
    accentColor?: string;
    isExiting?: boolean;
    style?: CSSProperties;
    showDelete?: boolean;
    cancelLabel?: string;
    submitLabel?: string;
    submitDisabled?: boolean;
    /** Join the popup pair: the Edit panel docks beside this popup and both
     *  share one drag (see use-popup-pair.ts). */
    paired?: boolean;
  }>(),
  {
    lightMode: false,
    accentColor: "#3c82f7",
    isExiting: false,
    showDelete: false,
    cancelLabel: "Cancel",
    submitLabel: "Add",
    submitDisabled: false,
    paired: false,
  }
);

const emit = defineEmits<{
  cancel: [];
  submit: [];
  delete: [];
  "shake-end": [];
}>();

// =============================================================================
// State
// =============================================================================

const animState = ref<"initial" | "enter" | "entered" | "exit">("initial");
const isShaking = ref(false);
const pair = usePopupPair();
const pairToken = Symbol("popup");
const drag = props.paired ? pair.drag : useFloatingDrag();
const rootRef = ref<HTMLElement | null>(null);
let resizeObserver: ResizeObserver | null = null;

function toPx(value: CSSProperties[keyof CSSProperties] | undefined): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return parseFloat(value) || 0;
  return 0;
}

// Adds the drag offset (and the pair shift, when paired) on top of whatever
// left/top/bottom the caller anchored the popup at — `transform` stays
// reserved for the enter/exit/shake keyframes (see popupClass), so dragging
// moves the box edges instead.
const draggedStyle = computed<CSSProperties>(() => {
  const base = props.style ?? {};
  const merged: CSSProperties = { ...base };
  const shift = props.paired && pair.owner.value === pairToken ? pair.shiftX.value : 0;
  if (base.left !== undefined) merged.left = `${toPx(base.left) + drag.offset.value.x + shift}px`;
  if (base.top !== undefined) merged.top = `${toPx(base.top) + drag.offset.value.y}px`;
  if (base.bottom !== undefined) merged.bottom = `${toPx(base.bottom) - drag.offset.value.y}px`;
  return merged;
});

const cancelTimerRef = ref<ReturnType<typeof setTimeout> | null>(null);
const shakeTimerRef = ref<ReturnType<typeof setTimeout> | null>(null);
let enterTimer: ReturnType<typeof setTimeout> | null = null;

function popupClass() {
  return [
    "popup",
    props.lightMode ? "light" : "",
    animState.value === "enter" ? "enter" : "",
    animState.value === "entered" ? "entered" : "",
    animState.value === "exit" ? "exit" : "",
    isShaking.value ? "shake" : "",
    drag.isDragging.value ? "dragging" : "",
  ].filter(Boolean);
}

// =============================================================================
// Watchers / Lifecycle
// =============================================================================

watch(
  () => props.isExiting,
  (exiting) => {
    if (exiting && animState.value !== "exit") {
      animState.value = "exit";
    }
  }
);

if (props.paired) {
  pair.claim(pairToken);
  watch(
    () => props.style,
    (base) => {
      if (pair.owner.value !== pairToken || !base || base.left === undefined) return;
      pair.anchor.value = {
        centerX: toPx(base.left),
        top: base.top !== undefined ? toPx(base.top) : undefined,
        bottom: base.bottom !== undefined ? toPx(base.bottom) : undefined,
      };
    },
    { immediate: true }
  );
}

onMounted(() => {
  const el = rootRef.value;
  if (props.paired && el) {
    // offsetWidth/Height ignore the enter/exit scale transform.
    resizeObserver = new ResizeObserver(() => {
      if (pair.owner.value !== pairToken) return;
      pair.size.value = { width: el.offsetWidth, height: el.offsetHeight };
    });
    resizeObserver.observe(el);
  }

  originalSetTimeout(() => {
    animState.value = "enter";
  }, 0);

  enterTimer = originalSetTimeout(() => {
    animState.value = "entered";
  }, 200);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  if (props.paired) pair.release(pairToken);
  if (enterTimer) clearTimeout(enterTimer);
  if (cancelTimerRef.value) clearTimeout(cancelTimerRef.value);
  if (shakeTimerRef.value) clearTimeout(shakeTimerRef.value);
});

// =============================================================================
// Methods
// =============================================================================

function shake() {
  if (shakeTimerRef.value) clearTimeout(shakeTimerRef.value);
  isShaking.value = true;
  shakeTimerRef.value = originalSetTimeout(() => {
    isShaking.value = false;
    emit("shake-end");
  }, 250);
}

function cancel() {
  if (animState.value === "exit") return;
  animState.value = "exit";
  cancelTimerRef.value = originalSetTimeout(() => {
    emit("cancel");
  }, 150);
}

defineExpose({ shake, cancel });
</script>

<template>
  <div
    ref="rootRef"
    :class="popupClass()"
    data-annotation-popup
    :style="draggedStyle"
    @click.stop
    @mousedown="drag.handleMouseDown"
  >
    <slot name="body" />

    <slot name="footer">
      <div class="actions">
        <div v-if="showDelete" class="delete-wrapper">
          <button
            class="delete-button"
            type="button"
            @click="emit('delete')"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M13.5 4C14.7426 4 15.75 5.00736 15.75 6.25V7H18.5C18.9142 7 19.25 7.33579 19.25 7.75C19.25 8.16421 18.9142 8.5 18.5 8.5H17.9678L17.6328 16.2217C17.61 16.7475 17.5912 17.1861 17.5469 17.543C17.5015 17.9087 17.4225 18.2506 17.2461 18.5723C16.9747 19.0671 16.5579 19.4671 16.0518 19.7168C15.7227 19.8791 15.3772 19.9422 15.0098 19.9717C14.6514 20.0004 14.2126 20 13.6865 20H10.3135C9.78735 20 9.34856 20.0004 8.99023 19.9717C8.62278 19.9422 8.27729 19.8791 7.94824 19.7168C7.44205 19.4671 7.02532 19.0671 6.75391 18.5723C6.57751 18.2506 6.49853 17.9087 6.45312 17.543C6.40883 17.1861 6.39005 16.7475 6.36719 16.2217L6.03223 8.5H5.5C5.08579 8.5 4.75 8.16421 4.75 7.75C4.75 7.33579 5.08579 7 5.5 7H8.25V6.25C8.25 5.00736 9.25736 4 10.5 4H13.5ZM7.86621 16.1562C7.89013 16.7063 7.90624 17.0751 7.94141 17.3584C7.97545 17.6326 8.02151 17.7644 8.06934 17.8516C8.19271 18.0763 8.38239 18.2577 8.6123 18.3711C8.70153 18.4151 8.83504 18.4545 9.11035 18.4766C9.39482 18.4994 9.76335 18.5 10.3135 18.5H13.6865C14.2367 18.5 14.6052 18.4994 14.8896 18.4766C15.165 18.4545 15.2985 18.4151 15.3877 18.3711C15.6176 18.2577 15.8073 18.0763 15.9307 17.8516C15.9785 17.7644 16.0245 17.6326 16.0586 17.3584C16.0938 17.0751 16.1099 16.7063 16.1338 16.1562L16.4668 8.5H7.5332L7.86621 16.1562ZM9.97656 10.75C10.3906 10.7371 10.7371 11.0626 10.75 11.4766L10.875 15.4766C10.8879 15.8906 10.5624 16.2371 10.1484 16.25C9.73443 16.2629 9.38794 15.9374 9.375 15.5234L9.25 11.5234C9.23706 11.1094 9.56255 10.7629 9.97656 10.75ZM14.0244 10.75C14.4383 10.7635 14.7635 11.1105 14.75 11.5244L14.6201 15.5244C14.6066 15.9384 14.2596 16.2634 13.8457 16.25C13.4317 16.2365 13.1067 15.8896 13.1201 15.4756L13.251 11.4756C13.2645 11.0617 13.6105 10.7366 14.0244 10.75ZM10.5 5.5C10.0858 5.5 9.75 5.83579 9.75 6.25V7H14.25V6.25C14.25 5.83579 13.9142 5.5 13.5 5.5H10.5Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>

        <button class="cancel" type="button" @click="cancel">
          {{ cancelLabel }}
        </button>
        <button
          class="submit"
          type="button"
          :style="{ backgroundColor: accentColor, opacity: submitDisabled ? 0.4 : 1 }"
          :disabled="submitDisabled"
          @click="emit('submit')"
        >
          {{ submitLabel }}
        </button>
      </div>
    </slot>
  </div>
</template>

<style scoped>
/* Protect stroke-based icons from host page svg { fill: currentColor } rules */
.popup {
  & svg[fill="none"] {
    fill: none !important;
  }

  & svg[fill="none"] :not([fill]) {
    fill: none !important;
  }
}

@keyframes popup-enter {
  from {
    opacity: 0;
    transform: translateX(-50%) scale(0.95) translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) scale(1) translateY(0);
  }
}

@keyframes popup-exit {
  from {
    opacity: 1;
    transform: translateX(-50%) scale(1) translateY(0);
  }
  to {
    opacity: 0;
    transform: translateX(-50%) scale(0.95) translateY(4px);
  }
}

@keyframes shake {
  0%,
  100% {
    transform: translateX(-50%) scale(1) translateY(0) translateX(0);
  }
  20% {
    transform: translateX(-50%) scale(1) translateY(0) translateX(-3px);
  }
  40% {
    transform: translateX(-50%) scale(1) translateY(0) translateX(3px);
  }
  60% {
    transform: translateX(-50%) scale(1) translateY(0) translateX(-2px);
  }
  80% {
    transform: translateX(-50%) scale(1) translateY(0) translateX(2px);
  }
}

/* =============================================================================
   Popup Container
   ============================================================================= */

.popup {
  position: fixed;
  transform: translateX(-50%);
  width: 280px;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  /* Smoothly slide to a new anchor when the popup is re-positioned (e.g.
     handoff composer retarget via breadcrumb chip). Only `left`/`top` are
     transitioned — `transform` is reserved for the entrance/exit/shake
     keyframes and must NOT be transitioned here. */
  transition: left 180ms cubic-bezier(0.4, 0, 0.2, 1), top 180ms cubic-bezier(0.4, 0, 0.2, 1);
  overscroll-behavior: contain;
  padding: 0.75rem 1rem 14px;
  background: #1a1a1a;
  border-radius: 16px;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  z-index: 100001;
  font-family:
    system-ui,
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Roboto,
    sans-serif;
  will-change: transform, opacity;
  opacity: 0;

  &::-webkit-scrollbar { width: 6px; }
  &::-webkit-scrollbar-track { background: transparent; }
  &::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.18);
    border-radius: 3px;
  }

  &.enter {
    animation: popup-enter 0.2s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
  }

  &.entered {
    opacity: 1;
    transform: translateX(-50%) scale(1) translateY(0);
  }

  &.exit {
    animation: popup-exit 0.15s ease-in forwards;
  }

  &.entered.shake {
    animation: shake 0.25s ease-out;
  }

  &.dragging {
    /* Left/top are transitioned for retargeting — drop that during an
       active drag so the popup tracks the cursor 1:1 instead of lagging. */
    transition: none;
    cursor: grabbing;
    user-select: none;
  }
}

/* =============================================================================
   Actions
   ============================================================================= */

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.375rem;
  margin-top: 0.5rem;
}

.cancel,
.submit {
  padding: 0.4rem 0.875rem;
  font-size: 0.75rem;
  font-weight: 500;
  border-radius: 1rem;
  border: none;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    opacity 0.15s ease;
}

.cancel {
  background: transparent;
  color: rgba(255, 255, 255, 0.5);

  &:hover {
    background: rgba(255, 255, 255, 0.1);
    color: rgba(255, 255, 255, 0.8);
  }
}

.submit {
  color: white;

  &:hover:not(:disabled) {
    filter: brightness(0.9);
  }

  &:disabled {
    cursor: not-allowed;
  }
}

.delete-wrapper {
  margin-right: auto;
}

.delete-button {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.4);
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    transform 0.1s ease;

  &:hover {
    background-color: color-mix(
      in srgb,
      var(--agentation-color-red) 25%,
      transparent
    );
    color: var(--agentation-color-red);
  }

  &:active {
    transform: scale(0.92);
  }
}

/* =============================================================================
   Light Mode (chrome only — body content handles its own light variants)
   Two entry points:
     1. `.light` class — explicit opt-in via the `lightMode` prop (legacy)
     2. `[data-agentation-theme="light"]` ancestor — auto-applied by
        Agentation.vue mirroring isDarkMode onto <body>, so callers that
        forget to pass `lightMode` still get themed correctly.
   ============================================================================= */

.popup.light,
[data-agentation-theme="light"] .popup {
  background: #fff;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.06);

  &::-webkit-scrollbar-thumb {
    background: rgba(0, 0, 0, 0.18);
  }
}

.popup.light .cancel,
[data-agentation-theme="light"] .popup .cancel {
  color: rgba(0, 0, 0, 0.5);

  &:hover {
    background: rgba(0, 0, 0, 0.06);
    color: rgba(0, 0, 0, 0.75);
  }
}

.popup.light .delete-button,
[data-agentation-theme="light"] .popup .delete-button {
  color: rgba(0, 0, 0, 0.4);

  &:hover {
    background-color: color-mix(
      in srgb,
      var(--agentation-color-red) 25%,
      transparent
    );
    color: var(--agentation-color-red);
  }
}
</style>
