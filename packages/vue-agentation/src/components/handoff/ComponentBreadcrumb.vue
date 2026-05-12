<script setup lang="ts">
// =============================================================================
// ComponentBreadcrumb — ancestor chips + current target chip with ★ marker.
//
// Reused across HandoffSpecCard (inspect spec popup), AnnotationPopup (feedback
// pending popup), and HandoffComposerPopup (handoff note authoring) so all
// three surfaces show the same component navigation pattern.
//
// Each outer chip is a button that emits `chip-click` with its ancestor.
// The current chip is non-interactive (display-only with a ★ marker).
// =============================================================================

import { computed } from 'vue'
import type { ComponentAncestor } from '../../utils/component-boundary'

const props = defineProps<{
  /** Outer component ancestors, innermost first. Render order reverses to
   *  put root-most chip on the left. */
  ancestors: ComponentAncestor[]
  /** Display label for the current target chip (the rightmost ★ chip). */
  current: string
  /** True when the popup is on a light background — swaps chip palette. */
  lightMode?: boolean
}>()

const emit = defineEmits<{
  'chip-click': [ancestor: ComponentAncestor]
}>()

const orderedAncestors = computed(() => [...props.ancestors].reverse())
</script>

<template>
  <nav
    v-if="ancestors.length > 0"
    :class="['breadcrumb', { light: lightMode }]"
    aria-label="Component ancestors"
  >
    <template v-for="(ancestor, idx) in orderedAncestors" :key="`anc-${idx}-${ancestor.name}`">
      <button
        type="button"
        class="breadcrumb-chip"
        @click.stop="emit('chip-click', ancestor)"
      >{{ ancestor.name }}</button>
      <span class="breadcrumb-sep" aria-hidden="true">›</span>
    </template>
    <span class="breadcrumb-chip breadcrumb-chip--current">
      {{ current }}
      <span class="breadcrumb-star" aria-hidden="true">★</span>
    </span>
  </nav>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 4px;
  padding-bottom: 6px;
  margin-bottom: 6px;
  font-size: 11px;
  line-height: 1.2;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.breadcrumb-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.65);
  font: inherit;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}

.breadcrumb-chip:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.95);
}

.breadcrumb-chip--current,
.breadcrumb-chip--current:hover {
  cursor: default;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.16);
  color: rgba(255, 255, 255, 0.95);
}

.breadcrumb-star {
  font-size: 9px;
  color: rgba(255, 200, 80, 0.95);
}

.breadcrumb-sep {
  color: rgba(255, 255, 255, 0.3);
  user-select: none;
}

/* Light theme — used by AnnotationPopup when toolbar is in light mode. */
.breadcrumb.light {
  border-bottom-color: rgba(0, 0, 0, 0.07);
}

.breadcrumb.light .breadcrumb-chip {
  border-color: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.6);
}

.breadcrumb.light .breadcrumb-chip:hover {
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.16);
  color: rgba(0, 0, 0, 0.9);
}

.breadcrumb.light .breadcrumb-chip--current,
.breadcrumb.light .breadcrumb-chip--current:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.16);
  color: rgba(0, 0, 0, 0.88);
}

.breadcrumb.light .breadcrumb-sep {
  color: rgba(0, 0, 0, 0.35);
}
</style>
