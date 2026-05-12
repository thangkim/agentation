<script setup lang="ts">
// =============================================================================
// HandoffReadCard — saved-note display rendered next to the annotated element.
//
// Read-only mirror of HandoffSectionList: same identity strip header, same
// per-section blocks (type pill + body + property rows). Click anywhere on
// the card to open the editor — the layout flips from card → composer with
// no shape mismatch.
//
// Pure presentation; anchoring + connector + editing lifecycle stay in
// HandoffOverlay.
// =============================================================================

import { computed } from 'vue'
import type { CSSProperties } from 'vue'
import type { HandoffNote } from '../../handoff/types'
import { SECTION_TONE_COLORS } from '../../handoff/section-tone'

const props = defineProps<{
  note: HandoffNote
  /**
   * X anchor: the card's element-FACING edge sits here. With `side: 'right'`
   * this is the card's left edge; with `'left'` the card flips via
   * translateX(-100%) so its right edge lands at x. Lets the connector
   * compute a single terminus without knowing the card's rendered width.
   */
  x: number
  /** Card top in viewport coords. */
  y: number
  /** Which side of the element the card sits on. */
  side: 'right' | 'left'
  /** True when the composer is open editing this note. */
  active?: boolean
  /** Flash on redirect (matches the old marker pulse). */
  pulse?: boolean
}>()

const emit = defineEmits<{
  markerClick: [note: HandoffNote]
  hoverStart: [note: HandoffNote]
  hoverEnd: [note: HandoffNote]
}>()

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const cardStyle = computed<CSSProperties>(() => {
  // For side='right', anchor by the card's LEFT edge at `x`.
  // For side='left', anchor by the card's RIGHT edge at `x` — done via the
  // `right` CSS property (offset from viewport's right edge) rather than
  // `transform: translateX(-100%)` so it works regardless of the actual
  // rendered card width AND can't be overwritten by the entrance animation's
  // own `transform`.
  if (props.side === 'left') {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
    return {
      right: `${vw - props.x}px`,
      top: `${props.y}px`,
    }
  }
  return {
    left: `${props.x}px`,
    top: `${props.y}px`,
  }
})

// ---------------------------------------------------------------------------
// Identity strip — mirrors HandoffSectionList:
//   <tag-pill: HDS-component or HTML-tag>  <element name>
// ---------------------------------------------------------------------------

const identityTag = computed(() => {
  const componentName = props.note.element.boxModel.component?.name
  return componentName ?? props.note.element.tagName
})

const identityName = computed(() => props.note.element.elementName)

// ---------------------------------------------------------------------------
// Section meta — same labels the composer uses for the type pill.
// ---------------------------------------------------------------------------

const TYPE_LABELS: Record<string, string> = {
  development:   'Development',
  accessibility: 'Accessibility',
  design:        'Design',
  question:      'Question',
  asset:         'Asset',
}

function toneFor(type: string): string {
  return SECTION_TONE_COLORS[type as keyof typeof SECTION_TONE_COLORS] ?? 'var(--agentation-color-accent, #6366f1)'
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function onClick(e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  emit('markerClick', props.note)
}

function onMouseEnter() {
  emit('hoverStart', props.note)
}

function onMouseLeave() {
  emit('hoverEnd', props.note)
}
</script>

<template>
  <div
    class="handoff-read-card"
    :class="{ active, pulse }"
    data-handoff-marker
    data-annotation-marker
    :style="cardStyle"
    @click="onClick"
    @mouseenter="onMouseEnter"
    @mouseleave="onMouseLeave"
  >
    <!-- Identity strip — mirrors HandoffSectionList.vue line 56-60. -->
    <div class="identity-strip" :title="note.element.elementPath">
      <span class="identity-tag">{{ identityTag }}</span>
      <span class="identity-name">{{ identityName }}</span>
    </div>

    <!-- Sections — same shape as HandoffSection.vue, read-only. -->
    <div
      v-for="section in note.sections"
      :key="section.id"
      class="section-block"
    >
      <!-- Header row: type pill -->
      <div class="section-header">
        <span
          class="type-pill"
          :style="{ '--pill-color': toneFor(section.type) }"
        >
          <span class="type-dot" />
          <span class="type-text">{{ TYPE_LABELS[section.type] ?? section.type }}</span>
        </span>
      </div>

      <!-- Body -->
      <p v-if="section.body.trim()" class="section-body">{{ section.body.trim() }}</p>

      <!-- Properties — one row per saved {key, value} entry, matching the
           composer's HandoffSectionProperty layout (key : value). -->
      <div v-if="section.properties.length > 0" class="properties-list">
        <div
          v-for="(prop, idx) in section.properties"
          :key="idx"
          class="property-row"
        >
          <span class="property-key">{{ prop.key || '—' }}</span>
          <span class="property-sep">:</span>
          <span class="property-value" :title="prop.value">{{ prop.value || '—' }}</span>
        </div>
      </div>

      <!-- Empty state for a section saved without body or props. -->
      <p
        v-if="!section.body.trim() && section.properties.length === 0"
        class="section-empty"
      >
        (empty)
      </p>
    </div>
  </div>
</template>

<style scoped>
/* Dark by default to match the composer popover (PopupShell + HandoffSectionList).
   Light overrides live under [data-agentation-theme='light'] below. */
.handoff-read-card {
  position: fixed;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 320px;
  min-width: 200px;
  padding: 12px;
  background: #1a1a1a;
  border-radius: 12px;
  box-shadow:
    0 2px 10px rgba(0, 0, 0, 0.4),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  cursor: pointer;
  user-select: none;
  z-index: 100001;
  animation: handoff-read-card-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
  transition:
    box-shadow 0.15s ease,
    transform 0.1s ease;
}

.handoff-read-card:hover {
  box-shadow:
    0 4px 16px rgba(0, 0, 0, 0.5),
    0 0 0 1px rgba(255, 255, 255, 0.14);
}

.handoff-read-card.active {
  box-shadow:
    0 0 0 2px rgba(129, 140, 248, 0.7),
    0 4px 16px rgba(0, 0, 0, 0.5);
}

.handoff-read-card.pulse {
  animation:
    handoff-read-card-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both,
    handoff-read-card-pulse 0.9s ease-out;
}

@keyframes handoff-read-card-in {
  from { opacity: 0; transform: translateY(4px) scale(0.97); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes handoff-read-card-pulse {
  0%   { box-shadow: 0 0 0 0 rgba(129, 140, 248, 0.6), 0 2px 10px rgba(0, 0, 0, 0.4); }
  60%  { box-shadow: 0 0 0 10px rgba(129, 140, 248, 0), 0 2px 10px rgba(0, 0, 0, 0.4); }
  100% { box-shadow: 0 0 0 0 transparent, 0 2px 10px rgba(0, 0, 0, 0.4); }
}

/* --- Badge --- */

/* --- Identity strip --- */

.identity-strip {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 11px;
  line-height: 1.3;
  color: rgba(255, 255, 255, 0.55);
  overflow: hidden;
}

.identity-tag {
  flex-shrink: 0;
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.72);
}

.identity-name {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.78);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* --- Section block --- */

.section-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 8px;
}

.section-header {
  display: flex;
  align-items: center;
}

.type-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px 2px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--pill-color) 16%, transparent);
  color: var(--pill-color);
}

.type-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.type-text {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.section-body {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: rgba(255, 255, 255, 0.88);
  white-space: pre-wrap;
  word-break: break-word;
}

.section-empty {
  margin: 0;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.35);
  font-style: italic;
}

/* --- Properties --- */

.properties-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.property-row {
  display: flex;
  align-items: center;
  gap: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.4;
  min-width: 0;
}

.property-key {
  flex: 0 0 auto;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.6);
  white-space: nowrap;
}

.property-sep {
  color: rgba(255, 255, 255, 0.3);
  user-select: none;
}

.property-value {
  flex: 1;
  min-width: 0;
  color: rgba(255, 255, 255, 0.88);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* --- Light theme overrides (host page opts in via [data-agentation-theme='light']) --- */

[data-agentation-theme='light'] .handoff-read-card {
  background: #fff;
  box-shadow:
    0 2px 10px rgba(0, 0, 0, 0.08),
    0 0 0 1px rgba(0, 0, 0, 0.06);
}

[data-agentation-theme='light'] .handoff-read-card:hover {
  box-shadow:
    0 4px 16px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.1);
}

[data-agentation-theme='light'] .identity-strip {
  border-bottom-color: rgba(0, 0, 0, 0.07);
  color: rgba(0, 0, 0, 0.55);
}

[data-agentation-theme='light'] .identity-tag {
  background: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.72);
}

[data-agentation-theme='light'] .identity-name {
  color: rgba(0, 0, 0, 0.78);
}

[data-agentation-theme='light'] .section-block {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.06);
}

[data-agentation-theme='light'] .section-body {
  color: rgba(0, 0, 0, 0.88);
}

[data-agentation-theme='light'] .section-empty {
  color: rgba(0, 0, 0, 0.35);
}

[data-agentation-theme='light'] .property-key {
  color: rgba(0, 0, 0, 0.6);
}

[data-agentation-theme='light'] .property-sep {
  color: rgba(0, 0, 0, 0.3);
}

[data-agentation-theme='light'] .property-value {
  color: rgba(0, 0, 0, 0.88);
}

</style>
