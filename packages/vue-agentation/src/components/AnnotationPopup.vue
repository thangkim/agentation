<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, type CSSProperties } from "vue";
import { originalSetTimeout } from "../utils/freeze-animations";
import PopupShell from "./PopupShell.vue";
import AnnotationContextChip from "./feedback/AnnotationContextChip.vue";
import ComponentBreadcrumb from "./handoff/ComponentBreadcrumb.vue";
import type { AppContext } from "../types";
import type { ComponentAncestor } from "../utils/component-boundary";
import { getBreadcrumbView } from "../utils/breadcrumb-view";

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
    /** Live DOM reference for the click target — required to render the
     *  ancestor breadcrumb above the header. Pass only for *pending* (newly
     *  created) annotations; omit for edit mode so chips don't appear. */
    targetEl?: HTMLElement | null;
    /** When the current target was reached via a breadcrumb chip click,
     *  the chip's name. Overrides the auto-detected `current` label so the
     *  breadcrumb reflects exactly what the user picked. */
    forcedCurrentName?: string | null;
    /** Edit-mode flag: when true, never render breadcrumb chips even if
     *  `targetEl` is provided. The popup still uses targetEl to derive a
     *  clean header label, but the chips themselves stay hidden so a saved
     *  annotation can't be re-anchored mid-edit. */
    readonlyBreadcrumb?: boolean;
    /** Focus the textarea on open (and after a shake). Off while the Edit
     *  panel is open, so single-key shortcuts like "E" still reach the
     *  toolbar instead of being typed into the comment. */
    autofocus?: boolean;
  }>(),
  {
    autofocus: true,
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
  /** Designer clicked an ancestor chip — caller should re-anchor the
   *  pending annotation onto the ancestor (el + name). */
  "re-target": [ancestor: ComponentAncestor];
}>();

// =============================================================================
// Ancestor breadcrumb — pending mode only (gated by presence of `targetEl`).
// Mirrors HandoffSpecCard semantics: outer ancestors are clickable; the
// current target chip is marked with ★.
// =============================================================================

// Breadcrumb view — same shared helper inspect + handoff consume. Pending
// mode only (gated by presence of `targetEl`); edit-mode pendings receive
// no `targetEl` from AgentationOverlay so chips never appear there.
const breadcrumb = computed(() =>
  getBreadcrumbView(props.targetEl ?? null, {
    forcedCurrentName: props.forcedCurrentName ?? null,
  }),
);

const showBreadcrumb = computed(
  () => !props.readonlyBreadcrumb && !!props.targetEl && breadcrumb.value.ancestors.length > 0,
);

/** Clean header label — derived from the live target element when available,
 *  so edit popups stop showing the noisy persisted `element` string (e.g.
 *  "<Tree> <TreeNode> hui tree") and instead show the same concise
 *  component/element label as the breadcrumb's current chip would. */
const headerLabel = computed(() => {
  if (props.targetEl && breadcrumb.value.current) return breadcrumb.value.current;
  return props.element;
});

function onChipClick(ancestor: ComponentAncestor) {
  emit("re-target", ancestor);
}

// =============================================================================
// State
// =============================================================================

const text = ref(props.initialValue);
const isFocused = ref(false);
const isStylesExpanded = ref(false);
const hasNonCssChanges = ref(false);

const textareaRef = ref<HTMLTextAreaElement | null>(null);
const popupShellRef = ref<InstanceType<typeof PopupShell> | null>(null);

// =============================================================================
// Watchers
// =============================================================================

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

let focusTimer: ReturnType<typeof setTimeout> | null = null;

// Grows with the comment from its 120px min-height up to its 320px
// max-height, then scrolls. scrollHeight excludes the 1px borders.
function autoResize() {
  const textarea = textareaRef.value;
  if (!textarea) return;
  textarea.style.height = "auto";
  textarea.style.height = `${textarea.scrollHeight + 2}px`;
}

watch(text, autoResize, { flush: "post" });

onMounted(() => {
  autoResize();
  if (!props.autofocus) return;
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
  if (focusTimer) clearTimeout(focusTimer);
});

// =============================================================================
// Methods
// =============================================================================

function shake() {
  popupShellRef.value?.shake();
}

function onShakeEnd() {
  if (props.autofocus) focusBypassingTraps(textareaRef.value);
}

function handleCancel() {
  popupShellRef.value?.cancel();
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

defineExpose({ shake, getText: () => text.value });
</script>

<template>
  <PopupShell
    ref="popupShellRef"
    :light-mode="lightMode"
    :accent-color="accentColor"
    :is-exiting="isExiting"
    :style="props.style"
    paired
    :show-delete="showDelete"
    :submit-label="submitLabel"
    :submit-disabled="!text.trim() && !cssChanges?.length"
    @cancel="emit('cancel')"
    @submit="handleSubmit"
    @delete="emit('delete')"
    @shake-end="onShakeEnd"
  >
    <template #body>
      <div :class="['body', { light: lightMode }]">
        <!-- Ancestor breadcrumb — pending mode only (gated by `targetEl`).
             When shown, replaces the legacy element-label header line below
             to avoid duplicating the component path. -->
        <ComponentBreadcrumb
          v-if="showBreadcrumb"
          :ancestors="breadcrumb.ancestors"
          :current="breadcrumb.current"
          :light-mode="lightMode"
          @chip-click="onChipClick"
        />

        <!-- Header — only shown when there's no breadcrumb (edit mode, or
             pending without a Vue chain). The computed-styles toggle stays
             accessible either way: it remains in the header here, and slots
             into the breadcrumb-adjacent area for pending mode via the
             dedicated toggle below the breadcrumb. -->
        <div v-if="!showBreadcrumb" class="header">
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
              <span class="element" v-text="headerLabel" />
            </button>
          </template>
          <template v-else>
            <span class="element" v-text="headerLabel" />
          </template>

          <span v-if="timestamp" class="timestamp" v-text="timestamp" />
        </div>

        <!-- Compact computed-styles toggle for pending mode when the breadcrumb
             is shown — replaces the now-hidden header-toggle. -->
        <button
          v-if="showBreadcrumb && computedStyles && Object.keys(computedStyles).length > 0"
          class="header-toggle header-toggle--compact"
          type="button"
          @click="toggleStyles"
        >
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
          <span class="header-toggle-label">Computed styles</span>
        </button>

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
      </div>
    </template>
  </PopupShell>
</template>

<style scoped>
/* =============================================================================
   Body wrapper (carries light-mode class for descendant selectors)
   ============================================================================= */

.body {
  display: contents;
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

/* Compact variant — shown below the breadcrumb so designers can still expand
   computed styles without the verbose element label cluttering the row. */
.header-toggle--compact {
  flex: none;
  margin-bottom: 0.5rem;
  font-size: 0.6875rem;
  color: rgba(255, 255, 255, 0.5);
}

.body.light .header-toggle--compact {
  color: rgba(0, 0, 0, 0.55);
}

.header-toggle-label {
  font-size: inherit;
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
  min-height: 120px;
  max-height: 320px;
  overflow-y: auto;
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
}

.css-changes-header {
  font-size: 0.6875rem;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.4);
  margin-bottom: 0.25rem;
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
}

/* =============================================================================
   Light Mode (body content only — chrome handled by PopupShell)
   ============================================================================= */

.body.light {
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

  & .css-changes-section {
    background: rgba(0, 0, 0, 0.03);
    border-color: rgba(0, 0, 0, 0.08);
  }

  & .css-changes-header {
    color: rgba(0, 0, 0, 0.4);
  }

  & .css-change-line {
    color: rgba(0, 0, 0, 0.6);
  }
}
</style>
