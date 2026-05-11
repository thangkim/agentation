<script setup lang="ts">
// =============================================================================
// HandoffSpecAllClasses — collapsible chip-list footer.
//
// Shows every class on the element. Classes already surfaced as matched rows
// in the parent spec card are tinted lighter so the eye lands on the
// unsurfaced ones.
// =============================================================================

import { ref, computed } from 'vue'

const props = defineProps<{
  classes: string[]
  /** Classes that already appear as matched rows in the parent card. */
  surfaced?: string[]
  initiallyOpen?: boolean
}>()

const open = ref(!!props.initiallyOpen)

const surfacedSet = computed(() => new Set(props.surfaced ?? []))
const count = computed(() => props.classes.length)
</script>

<template>
  <div v-if="count > 0" class="all-classes">
    <button
      class="all-classes-toggle"
      type="button"
      :aria-expanded="open"
      @click.stop="open = !open"
    >
      <svg
        class="all-classes-caret"
        :class="{ 'all-classes-caret-open': open }"
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
      >
        <path d="M3.5 2L6.5 5L3.5 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="all-classes-label">All classes</span>
      <span class="all-classes-count">{{ count }}</span>
    </button>

    <div v-if="open" class="all-classes-list">
      <code
        v-for="cls in classes"
        :key="cls"
        class="all-classes-chip"
        :class="{ 'all-classes-chip-surfaced': surfacedSet.has(cls) }"
        :title="cls"
      >{{ cls }}</code>
    </div>
  </div>
</template>

<style scoped>
.all-classes {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.all-classes-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 4px;
  border: none;
  background: transparent;
  color: rgb(255 255 255 / 0.55);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: -0.0094em;
  cursor: pointer;
  border-radius: 4px;
  align-self: flex-start;
  transition: color var(--ag-duration-fast) ease, background var(--ag-duration-fast) ease;
}

.all-classes-toggle:hover {
  color: rgb(255 255 255 / 0.85);
  background: rgb(255 255 255 / 0.05);
}

[data-agentation-theme="light"] .all-classes-toggle {
  color: rgb(0 0 0 / 0.55);
}

[data-agentation-theme="light"] .all-classes-toggle:hover {
  color: rgb(0 0 0 / 0.85);
  background: rgb(0 0 0 / 0.04);
}

.all-classes-caret {
  transition: transform var(--ag-duration-fast) ease;
}

.all-classes-caret-open {
  transform: rotate(90deg);
}

.all-classes-count {
  color: rgb(255 255 255 / 0.35);
  font-variant-numeric: tabular-nums;
}

[data-agentation-theme="light"] .all-classes-count {
  color: rgb(0 0 0 / 0.4);
}

.all-classes-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px 4px 4px;
}

.all-classes-chip {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1;
  letter-spacing: -0.005em;
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.82);
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-agentation-theme="light"] .all-classes-chip {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.72);
}

/* Classes already surfaced as matched spec rows — de-emphasize so the eye
   lands on the unsurfaced ones. */
.all-classes-chip-surfaced {
  background: rgb(255 255 255 / 0.04);
  color: rgb(255 255 255 / 0.42);
}

[data-agentation-theme="light"] .all-classes-chip-surfaced {
  background: rgb(0 0 0 / 0.03);
  color: rgb(0 0 0 / 0.4);
}
</style>
