<template>
  <!-- AnnotationMarker -->
  <div
    v-if="variant === 'marker'"
    :class="[
      styles.marker,
      resolvedIsMulti ? styles.multiSelect : '',
      animClass,
      showDeleteHover ? styles.hovered : '',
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
      :class="renumberFrom !== null && globalIndex! >= renumberFrom ? styles.renumber : undefined"
    >
      {{ globalIndex! + 1 }}
    </span>

    <div
      v-if="isHovered && !isEditingAny"
      :class="[styles.markerTooltip, styles.enter]"
      :style="tooltipStyle"
    >
      <span :class="styles.markerQuote">
        {{ annotation!.element }}
        <template v-if="annotation!.selectedText">
          {{ ` "${annotation!.selectedText.slice(0, 30)}${annotation!.selectedText.length > 30 ? '...' : ''}"` }}
        </template>
      </span>
      <span :class="styles.markerNote">{{ annotation!.comment }}</span>
    </div>
  </div>

  <!-- PendingMarker -->
  <div
    v-else-if="variant === 'pending'"
    :class="[
      styles.marker,
      styles.pending,
      resolvedIsMulti ? styles.multiSelect : '',
      isExiting ? styles.exit : styles.enter,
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
      styles.marker,
      fixed ? styles.fixed : '',
      styles.hovered,
      resolvedIsMulti ? styles.multiSelect : '',
      styles.exit,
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
import styles from "../styles/annotation-marker.module.scss";

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

type MarkerClickBehavior = "edit" | "delete";

type Variant = "marker" | "pending" | "exiting";

interface Props {
  variant: Variant;

  // Shared
  isExiting?: boolean;
  isMulti?: boolean; // derived from annotation.isMultiSelect for pending/exiting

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
// Computed (AnnotationMarker-specific)
// -----------------------------------------------------------------------------

// For "marker" variant, derive isMulti from annotation; otherwise use the prop directly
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
  if (props.isExiting) return styles.exit;
  if (props.isClearing) return styles.clearing;
  if (!props.isAnimated) return styles.enter;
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
