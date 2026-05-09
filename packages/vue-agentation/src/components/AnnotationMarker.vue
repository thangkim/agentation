<template>
  <!-- AnnotationMarker -->
  <div
    v-if="variant === 'marker'"
    :class="[
      'marker',
      resolvedIsMulti ? 'multi-select' : '',
      animClass,
      showDeleteHover ? 'hovered' : '',
    ]"
    data-annotation-marker
    :style="{
      left: `${annotation!.x}%`,
      top: `${annotation!.y}px`,
      backgroundColor: showDeleteHover ? undefined : markerColor,
      animationDelay,
    }"
    @mouseenter="emit('hoverEnter', annotation!)"
    @mouseleave="emit('hoverLeave')"
    @click.stop="!isExiting && emit('markerClick', annotation!)"
    @contextmenu="onContextMenu"
  >
    <template v-if="showDeleteState">
      <IconXmark v-if="showDeleteHover" :size="resolvedIsMulti ? 18 : 16" />
      <IconEdit v-else :size="16" />
    </template>
    <span
      v-else
      :class="renumberFrom !== null && globalIndex! >= renumberFrom ? 'renumber' : undefined"
    >
      {{ globalIndex! + 1 }}
    </span>

    <div
      v-if="isHovered && !isEditingAny"
      :class="['marker-tooltip', 'enter']"
      :style="tooltipStyle"
    >
      <span class="marker-quote">
        {{ annotation!.element }}
        <template v-if="annotation!.selectedText">
          {{ ` "${annotation!.selectedText.slice(0, 30)}${annotation!.selectedText.length > 30 ? '...' : ''}"` }}
        </template>
      </span>
      <span class="marker-note">{{ annotation!.comment }}</span>
    </div>
  </div>

  <!-- PendingMarker -->
  <div
    v-else-if="variant === 'pending'"
    :class="[
      'marker',
      'pending',
      resolvedIsMulti ? 'multi-select' : '',
      isExiting ? 'exit' : 'enter',
    ]"
    :style="{
      left: `${pendingX}%`,
      top: `${pendingY}px`,
      backgroundColor: resolvedIsMulti
        ? 'var(--agentation-color-green)'
        : 'var(--agentation-color-accent)',
    }"
  >
    <IconPlus :size="12" />
  </div>

  <!-- ExitingMarker -->
  <div
    v-else-if="variant === 'exiting'"
    :class="[
      'marker',
      fixed ? 'fixed' : '',
      'hovered',
      resolvedIsMulti ? 'multi-select' : '',
      'exit',
    ]"
    data-annotation-marker
    :style="{
      left: `${annotation!.x}%`,
      top: `${annotation!.y}px`,
    }"
  >
    <IconXmark :size="resolvedIsMulti ? 12 : 10" />
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from "vue";
import type { Annotation } from "../types";
import { computed } from "vue";
import { IconEdit, IconPlus, IconXmark } from "./icons";

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

type MarkerClickBehavior = "edit" | "delete";

type Variant = "marker" | "pending" | "exiting";

interface Props {
  variant: Variant;

  // Shared
  isExiting?: boolean;
  isMulti?: boolean;

  // AnnotationMarker props
  annotation?: Annotation;
  globalIndex?: number;
  layerIndex?: number;
  layerSize?: number;
  isClearing?: boolean;
  isAnimated?: boolean;
  isHovered?: boolean;
  isDeleting?: boolean;
  isEditingAny?: boolean;
  renumberFrom?: number | null;
  markerClickBehavior?: MarkerClickBehavior;
  tooltipStyle?: CSSProperties;

  // PendingMarker props
  pendingX?: number;
  pendingY?: number;

  // ExitingMarker props
  fixed?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  isExiting: false,
  isMulti: false,
  isClearing: false,
  isAnimated: false,
  isHovered: false,
  isDeleting: false,
  isEditingAny: false,
  renumberFrom: null,
  markerClickBehavior: "edit",
  fixed: false,
  pendingX: 0,
  pendingY: 0,
});

const emit = defineEmits<{
  hoverEnter: [annotation: Annotation];
  hoverLeave: [];
  markerClick: [annotation: Annotation];
  contextMenu: [annotation: Annotation];
}>();

// -----------------------------------------------------------------------------
// Computed
// -----------------------------------------------------------------------------

const resolvedIsMulti = computed(() =>
  props.variant === "marker" ? props.annotation?.isMultiSelect ?? false : props.isMulti
);

const showDeleteState = computed(
  () => (props.isHovered || props.isDeleting) && !props.isEditingAny
);

const showDeleteHover = computed(
  () => showDeleteState.value && props.markerClickBehavior === "delete"
);

const markerColor = computed(() =>
  resolvedIsMulti.value
    ? "var(--agentation-color-green)"
    : "var(--agentation-color-accent)"
);

const animClass = computed(() => {
  if (props.isExiting) return "exit";
  if (props.isClearing) return "clearing";
  if (!props.isAnimated) return "enter";
  return "";
});

const animationDelay = computed(() =>
  props.isExiting
    ? `${((props.layerSize ?? 1) - 1 - (props.layerIndex ?? 0)) * 20}ms`
    : `${(props.layerIndex ?? 0) * 20}ms`
);

// -----------------------------------------------------------------------------
// Handlers
// -----------------------------------------------------------------------------

function onContextMenu(e: MouseEvent): void {
  if (props.markerClickBehavior === "delete") {
    e.preventDefault();
    e.stopPropagation();
    if (!props.isExiting && props.annotation) {
      emit("contextMenu", props.annotation);
    }
  }
}
</script>

<style scoped>
@keyframes marker-in {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.3);
  }
  100% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

@keyframes marker-out {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.3);
  }
}

@keyframes tooltip-in {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(2px) scale(0.891);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0) scale(0.909);
  }
}

@keyframes renumber-roll {
  0% {
    transform: translateX(-40%);
    opacity: 0;
  }
  100% {
    transform: translateX(0);
    opacity: 1;
  }
}

.marker {
  position: absolute;
  width: 22px;
  height: 22px;
  background: var(--agentation-color-blue);
  color: white;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.6875rem;
  font-weight: 600;
  transform: translate(-50%, -50%) scale(1);
  opacity: 1;
  cursor: pointer;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.2),
    inset 0 0 0 1px rgba(0, 0, 0, 0.04);
  user-select: none;
  will-change: transform, opacity;
  contain: layout style;
  z-index: 1;

  &:hover {
    z-index: 2;
  }

  &:not(.enter):not(.exit):not(.clearing) {
    transition:
      background-color 0.15s ease,
      transform 0.1s ease;
  }

  &.enter {
    animation: marker-in 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  &.exit {
    animation: marker-out 0.2s ease-out both;
    pointer-events: none;
  }

  &.clearing {
    animation: marker-out 0.15s ease-out both;
    pointer-events: none;
  }

  &:not(.enter):not(.exit):not(.clearing):hover {
    transform: translate(-50%, -50%) scale(1.1);
  }

  &.pending {
    position: fixed;
    background-color: var(--agentation-color-blue);
    cursor: default;
  }

  &.fixed {
    position: fixed;
  }

  &.multi-select {
    background-color: var(--agentation-color-green);
    width: 26px;
    height: 26px;
    border-radius: 6px;
    font-size: 0.75rem;

    &.pending {
      background-color: var(--agentation-color-green);
    }
  }

  &.hovered {
    background-color: var(--agentation-color-red);
  }
}

.renumber {
  display: block;
  animation: renumber-roll 0.2s ease-out;
}

.marker-tooltip {
  position: absolute;
  top: calc(100% + 10px);
  left: 50%;
  transform: translateX(-50%) scale(0.909);
  z-index: 100002;
  background: #1a1a1a;
  padding: 8px 0.75rem;
  border-radius: 0.75rem;
  font-family:
    system-ui,
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Roboto,
    sans-serif;
  font-weight: 400;
  color: #fff;
  box-shadow:
    0 4px 20px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  min-width: 120px;
  max-width: 200px;
  pointer-events: none;
  cursor: default;

  &.enter {
    animation: tooltip-in 0.1s ease-out forwards;
  }
}

.marker-quote {
  display: block;
  font-size: 12px;
  font-style: italic;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 0.3125rem;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.marker-note {
  display: block;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.4;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-bottom: 2px;
}

/* Light mode overrides — ancestor selector, not scoped to this component */
[data-agentation-theme="light"] {
  & .marker-tooltip {
    background: #fff;
    box-shadow:
      0 4px 20px rgba(0, 0, 0, 0.12),
      0 0 0 1px rgba(0, 0, 0, 0.06);
  }

  & .marker-quote {
    color: rgba(0, 0, 0, 0.5);
  }

  & .marker-note {
    color: rgba(0, 0, 0, 0.85);
  }
}
</style>
