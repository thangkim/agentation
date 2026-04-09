<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, type CSSProperties } from "vue";
import styles from "../styles/annotation-popup.module.scss";
import { originalSetTimeout } from "../utils/freeze-animations";

// =============================================================================
// Helpers
// =============================================================================

/** Focus an element while temporarily blocking focus-trap libraries (e.g. Radix
 *  FocusScope) from reclaiming focus via focusin/focusout handlers. */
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
    /** Element name to display in header */
    element: string;
    /** Optional timestamp display (e.g., "@ 1.23s" for animation feedback) */
    timestamp?: string;
    /** Optional selected/highlighted text */
    selectedText?: string;
    /** Placeholder text for the textarea */
    placeholder?: string;
    /** Initial value for textarea (for edit mode) */
    initialValue?: string;
    /** Label for submit button (default: "Add") */
    submitLabel?: string;
    /** Position styles (left, top) */
    style?: CSSProperties;
    /** Custom color for submit button and textarea focus (hex) */
    accentColor?: string;
    /** External exit state (parent controls exit animation) */
    isExiting?: boolean;
    /** Light mode styling */
    lightMode?: boolean;
    /** Computed styles for the selected element */
    computedStyles?: Record<string, string>;
    /** Whether to show the delete button (React checks if onDelete prop was passed) */
    showDelete?: boolean;
    /** CSS changes made via control panel for the selected element */
    cssChanges?: Array<{ property: string; value: string }>;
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
  /** Called when annotation is submitted with text and optional CSS changes */
  submit: [text: string, cssChanges?: Array<{ property: string; value: string }>];
  /** Called when popup is cancelled/dismissed */
  cancel: [];
  /** Called when delete button is clicked (only shown if provided) */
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
    styles.popup,
    props.lightMode ? styles.light : "",
    animState.value === "enter" ? styles.enter : "",
    animState.value === "entered" ? styles.entered : "",
    animState.value === "exit" ? styles.exit : "",
    isShaking.value ? styles.shake : "",
  ].filter(Boolean);
}

// =============================================================================
// Watchers
// =============================================================================

// Sync with parent exit state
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
  // Start enter animation (use originalSetTimeout to bypass freeze patch)
  originalSetTimeout(() => {
    animState.value = "enter";
  }, 0);

  // Transition to entered state after animation completes
  enterTimer = originalSetTimeout(() => {
    animState.value = "entered";
  }, 200); // Match animation duration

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

/** Shake the popup (e.g., when user clicks outside) */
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
  }, 150); // Match exit animation duration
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
    // Refocus textarea when closing
    originalSetTimeout(() => focusBypassingTraps(textareaRef.value), 0);
  }
}

// Expose shake to parent via template ref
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
    <div :class="styles.header">
      <template v-if="computedStyles && Object.keys(computedStyles).length > 0">
        <button :class="styles.headerToggle" type="button" @click="toggleStyles">
          <svg
            :class="[styles.chevron, isStylesExpanded ? styles.expanded : '']"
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
          <span :class="styles.element" v-text="element" />
        </button>
      </template>
      <template v-else>
        <span :class="styles.element" v-text="element" />
      </template>

      <span v-if="timestamp" :class="styles.timestamp" v-text="timestamp" />
    </div>

    <!-- Collapsible computed styles section -->
    <div
      v-if="computedStyles && Object.keys(computedStyles).length > 0"
      :class="[styles.stylesWrapper, isStylesExpanded ? styles.expanded : '']"
    >
      <div :class="styles.stylesInner">
        <div :class="styles.stylesBlock">
          <div
            v-for="[key, value] in Object.entries(computedStyles)"
            :key="key"
            :class="styles.styleLine"
          >
            <span
              :class="styles.styleProperty"
              v-text="key.replace(/([A-Z])/g, '-$1').toLowerCase()"
            />: <span :class="styles.styleValue" v-text="value" />;
          </div>
        </div>
      </div>
    </div>

    <!-- Selected text quote -->
    <div v-if="selectedText" :class="styles.quote">
      &ldquo;<span v-text="selectedText.slice(0, 80)" /><template v-if="selectedText.length > 80">...</template>&rdquo;
    </div>

    <!-- Textarea -->
    <textarea
      ref="textareaRef"
      :class="styles.textarea"
      :style="{ borderColor: isFocused ? accentColor : undefined }"
      :placeholder="placeholder"
      :value="text"
      :rows="2"
      @input="text = ($event.target as HTMLTextAreaElement).value"
      @focus="isFocused = true"
      @blur="isFocused = false"
      @keydown="handleKeyDown"
    />

    <!-- CSS Changes (from control panel) -->
      <div v-if="cssChanges && cssChanges.length > 0" :class="styles.cssChangesSection">
        <div :class="styles.cssChangesHeader">{{ hasNonCssChanges ? 'Changes' : 'CSS Changes' }}</div>
      <div :class="styles.cssChangesList">
        <div v-for="change in cssChanges" :key="change.property" :class="styles.cssChangeLine">
          <span :class="styles.styleProperty">{{ change.property }}</span>: <span :class="styles.styleValue">{{ change.value }}</span>
        </div>
      </div>
    </div>

    <!-- Actions -->
    <div :class="styles.actions">
      <div v-if="showDelete" :class="styles.deleteWrapper">
        <button
          :class="styles.deleteButton"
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

      <button :class="styles.cancel" type="button" @click="handleCancel">Cancel</button>
      <button
        :class="styles.submit"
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
