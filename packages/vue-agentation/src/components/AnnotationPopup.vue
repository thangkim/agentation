<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, type CSSProperties } from "vue";
import { originalSetTimeout } from "../utils/freeze-animations";
import AnnotationContextChip from "./feedback/AnnotationContextChip.vue";
import type { AppContext } from "../types";

// =============================================================================
// Helpers
// =============================================================================

function focusBypassingTraps(el: HTMLElement | null) {
  if (!el) return;
  const trap = (e: Event) => e.stopImmediatePropagation();
  document.addEventListener("focusin", trap, true);
  document.addEventListener("focusout", trap, true);
  try {
    el.focus();
  } finally {
    document.removeEventListener("focusin", trap, true);
    document.removeEventListener("focusout", trap, true);
  }
}

// =============================================================================
// Props / Emits
// =============================================================================

const props = withDefaults(
  defineProps<{
    element: string;
    timestamp?: string;
    selectedText?: string;
    placeholder?: string;
    initialValue?: string;
    submitLabel?: string;
    style?: CSSProperties;
    accentColor?: string;
    isExiting?: boolean;
    lightMode?: boolean;
    computedStyles?: Record<string, string>;
    showDelete?: boolean;
    cssChanges?: Array<{ property: string; value: string }>;
    // Feedback context (production overlay) — optional everywhere else
    authorName?: string;
    authorRoleLabel?: string;
    appContext?: AppContext;
    semanticContext?: Record<string, string>;
    screenshot?: string;
    onRestoreContext?: () => void;
  }>(),
  {
    placeholder: "What should change?",
    initialValue: "",
    submitLabel: "Add",
    accentColor: "#3c82f7",
    isExiting: false,
    lightMode: false,
  }
);

const emit = defineEmits<{
  submit: [text: string, cssChanges?: Array<{ property: string; value: string }>];
  cancel: [];
  delete: [];
}>();

// =============================================================================
// State
// =============================================================================

const text = ref(props.initialValue);
const isShaking = ref(false);
const animState = ref<"initial" | "enter" | "entered" | "exit">("initial");
const isFocused = ref(false);
const isStylesExpanded = ref(false);
const hasNonCssChanges = ref(false);

const textareaRef = ref<HTMLTextAreaElement | null>(null);
const cancelTimerRef = ref<ReturnType<typeof setTimeout> | null>(null);
const shakeTimerRef = ref<ReturnType<typeof setTimeout> | null>(null);

// =============================================================================
// Computed class list
// =============================================================================

function popupClass() {
  return [
    "popup",
    props.lightMode ? "light" : "",
    animState.value === "enter" ? "enter" : "",
    animState.value === "entered" ? "entered" : "",
    animState.value === "exit" ? "exit" : "",
    isShaking.value ? "shake" : "",
  ].filter(Boolean);
}

// =============================================================================
// Watchers
// =============================================================================

watch(
  () => props.isExiting,
  (exiting) => {
    if (exiting && animState.value !== "exit") {
      animState.value = "exit";
    }
  }
);

watch(
  () => props.cssChanges,
  (changes) => {
    hasNonCssChanges.value = !!changes?.some(change => change.property === 'textContent')
  },
  { immediate: true },
)

// =============================================================================
// Lifecycle
// =============================================================================

let enterTimer: ReturnType<typeof setTimeout> | null = null;
let focusTimer: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
  originalSetTimeout(() => {
    animState.value = "enter";
  }, 0);

  enterTimer = originalSetTimeout(() => {
    animState.value = "entered";
  }, 200);

  focusTimer = originalSetTimeout(() => {
    const textarea = textareaRef.value;
    if (textarea) {
      focusBypassingTraps(textarea);
      textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
      textarea.scrollTop = textarea.scrollHeight;
    }
  }, 50);
});

onBeforeUnmount(() => {
  if (enterTimer) clearTimeout(enterTimer);
  if (focusTimer) clearTimeout(focusTimer);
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
    focusBypassingTraps(textareaRef.value);
  }, 250);
}

function handleCancel() {
  animState.value = "exit";
  cancelTimerRef.value = originalSetTimeout(() => {
    emit("cancel");
  }, 150);
}

const MAX_COMMENT_LENGTH = 5000

function handleSubmit() {
  const trimmed = text.value.trim()
  if (!trimmed && !(props.cssChanges?.length)) return
  emit("submit", trimmed.slice(0, MAX_COMMENT_LENGTH), props.cssChanges?.length ? props.cssChanges : undefined)
}

function handleKeyDown(e: KeyboardEvent) {
  e.stopPropagation();
  if (e.isComposing) return;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleSubmit();
  }
  if (e.key === "Escape") {
    handleCancel();
  }
}

function toggleStyles() {
  const wasExpanded = isStylesExpanded.value;
  isStylesExpanded.value = !wasExpanded;
  if (wasExpanded) {
    originalSetTimeout(() => focusBypassingTraps(textareaRef.value), 0);
  }
}

defineExpose({ shake });
</script>

<template>
  <div
    :class="popupClass()"
    data-annotation-popup
    :style="props.style"
    @click.stop
  >
    <!-- Header -->
    <div class="header">
      <template v-if="computedStyles && Object.keys(computedStyles).length > 0">
        <button class="header-toggle" type="button" @click="toggleStyles">
          <svg
            :class="['chevron', isStylesExpanded ? 'expanded' : '']"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M5.5 10.25L9 7.25L5.75 4"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="element" v-text="element" />
        </button>
      </template>
      <template v-else>
        <span class="element" v-text="element" />
      </template>

      <span v-if="timestamp" class="timestamp" v-text="timestamp" />
    </div>

    <!-- Collapsible computed styles section -->
    <div
      v-if="computedStyles && Object.keys(computedStyles).length > 0"
      :class="['styles-wrapper', isStylesExpanded ? 'expanded' : '']"
    >
      <div class="styles-inner">
        <div class="styles-block">
          <div
            v-for="[key, value] in Object.entries(computedStyles)"
            :key="key"
            class="style-line"
          >
            <span
              class="style-property"
              v-text="key.replace(/([A-Z])/g, '-$1').toLowerCase()"
            />: <span class="style-value" v-text="value" />;
          </div>
        </div>
      </div>
    </div>

    <!-- Selected text quote -->
    <div v-if="selectedText" class="quote">
      &ldquo;<span v-text="selectedText.slice(0, 80)" /><template v-if="selectedText.length > 80">...</template>&rdquo;
    </div>

    <!-- Textarea -->
    <textarea
      ref="textareaRef"
      class="popup-textarea"
      :style="{ borderColor: isFocused ? accentColor : undefined }"
      :placeholder="placeholder"
      :value="text"
      :rows="2"
      @input="text = ($event.target as HTMLTextAreaElement).value"
      @focus="isFocused = true"
      @blur="isFocused = false"
      @keydown="handleKeyDown"
    />

    <!-- Feedback context chip (author + screenshot + breadcrumb) -->
    <AnnotationContextChip
      :author-name="authorName"
      :author-role-label="authorRoleLabel"
      :app-context="appContext"
      :semantic-context="semanticContext"
      :screenshot="screenshot"
      :on-restore="onRestoreContext"
    />

    <!-- CSS Changes (from control panel) -->
    <div v-if="cssChanges && cssChanges.length > 0" class="css-changes-section">
      <div class="css-changes-header">{{ hasNonCssChanges ? 'Changes' : 'CSS Changes' }}</div>
      <div class="css-changes-list">
        <div v-for="change in cssChanges" :key="change.property" class="css-change-line">
          <span class="style-property">{{ change.property }}</span>: <span class="style-value">{{ change.value }}</span>
        </div>
      </div>
    </div>

    <!-- Actions -->
    <div class="actions">
      <div v-if="showDelete" class="delete-wrapper">
        <button
          class="delete-button"
          type="button"
          @click="emit('delete')"
        >
          <!-- IconTrash SVG (22px) -->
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

      <button class="cancel" type="button" @click="handleCancel">Cancel</button>
      <button
        class="submit"
        type="button"
        :style="{ backgroundColor: accentColor, opacity: (text.trim() || cssChanges?.length) ? 1 : 0.4 }"
        :disabled="!text.trim() && !cssChanges?.length"
        @click="handleSubmit"
      >
        {{ submitLabel }}
      </button>
    </div>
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
  /* Cap height so tall annotations (long context chip, expanded snapshot)
     don't run off the viewport with the close button out of reach. */
  max-height: calc(100vh - 32px);
  overflow-y: auto;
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
}

/* =============================================================================
   Header
   ============================================================================= */

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5625rem;
}

.element {
  font-size: 0.75rem;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.5);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.header-toggle {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  text-align: left;

  & .element {
    flex: 1;
  }
}

.chevron {
  color: rgba(255, 255, 255, 0.5);
  transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  flex-shrink: 0;

  &.expanded {
    transform: rotate(90deg);
  }
}

/* =============================================================================
   Computed Styles Block
   ============================================================================= */

.styles-wrapper {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.3s cubic-bezier(0.16, 1, 0.3, 1);

  &.expanded {
    grid-template-rows: 1fr;
  }
}

.styles-inner {
  overflow: hidden;
}

.styles-block {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 0.375rem;
  padding: 0.5rem 0.625rem;
  margin-bottom: 0.5rem;
  font-family:
    ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  font-size: 0.6875rem;
  line-height: 1.5;
}

.style-line {
  color: rgba(255, 255, 255, 0.85);
  word-break: break-word;
}

.style-property {
  color: #c792ea;
}

.style-value {
  color: rgba(255, 255, 255, 0.85);
}

.timestamp {
  font-size: 0.625rem;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.35);
  font-variant-numeric: tabular-nums;
  margin-left: 0.5rem;
  flex-shrink: 0;
}

/* =============================================================================
   Quote
   ============================================================================= */

.quote {
  font-size: 12px;
  font-style: italic;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 0.5rem;
  padding: 0.4rem 0.5rem;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 0.25rem;
  line-height: 1.45;
}

/* =============================================================================
   Textarea
   ============================================================================= */

.popup-textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 0.5rem 0.625rem;
  font-size: 0.8125rem;
  font-family: inherit;
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  resize: none;
  outline: none;
  transition: border-color 0.15s ease;

  &:focus {
    border-color: var(--agentation-color-blue);
  }

  &::placeholder {
    color: rgba(255, 255, 255, 0.35);
  }

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.2);
    border-radius: 3px;
  }
}

/* =============================================================================
   CSS Changes (from control panel)
   ============================================================================= */

.css-changes-section {
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0.375rem;

  .light & {
    background: rgba(0, 0, 0, 0.03);
    border-color: rgba(0, 0, 0, 0.08);
  }
}

.css-changes-header {
  font-size: 0.6875rem;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.4);
  margin-bottom: 0.25rem;

  .light & {
    color: rgba(0, 0, 0, 0.4);
  }
}

.css-changes-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.css-change-line {
  font-size: 0.6875rem;
  font-family: ui-monospace, 'SF Mono', monospace;
  color: rgba(255, 255, 255, 0.6);

  .light & {
    color: rgba(0, 0, 0, 0.6);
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
   Light Mode
   ============================================================================= */

.light {
  &.popup {
    background: #fff;
    box-shadow:
      0 4px 24px rgba(0, 0, 0, 0.12),
      0 0 0 1px rgba(0, 0, 0, 0.06);
  }

  & .element {
    color: rgba(0, 0, 0, 0.6);
  }

  & .timestamp {
    color: rgba(0, 0, 0, 0.4);
  }

  & .chevron {
    color: rgba(0, 0, 0, 0.4);
  }

  & .styles-block {
    background: rgba(0, 0, 0, 0.03);
  }

  & .style-line {
    color: rgba(0, 0, 0, 0.75);
  }

  & .style-property {
    color: #7c3aed;
  }

  & .style-value {
    color: rgba(0, 0, 0, 0.75);
  }

  & .quote {
    color: rgba(0, 0, 0, 0.55);
    background: rgba(0, 0, 0, 0.04);
  }

  & .popup-textarea {
    background: rgba(0, 0, 0, 0.03);
    color: #1a1a1a;
    border-color: rgba(0, 0, 0, 0.12);

    &::placeholder {
      color: rgba(0, 0, 0, 0.4);
    }

    &::-webkit-scrollbar-thumb {
      background: rgba(0, 0, 0, 0.15);
    }
  }

  & .cancel {
    color: rgba(0, 0, 0, 0.5);

    &:hover {
      background: rgba(0, 0, 0, 0.06);
      color: rgba(0, 0, 0, 0.75);
    }
  }

  & .delete-button {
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
}
</style>
