<script setup lang="ts">
// =============================================================================
// HandoffSpecCard — dark spec list rendered alongside an annotation.
//
// Header line: HDS component name when detected, else a fallback `tag.class`
// pill for the raw DOM element. Below that, component prop rows (when
// applicable), then the box-model spec rows, then a collapsible
// `All classes (N)` footer.
//
// Pure presentation: takes a HandoffElementContext, emits (copy) for
// analytics. Clipboard writes happen inside HandoffSpecRow.
// =============================================================================

import { ref, computed } from 'vue'
import type { HandoffElementContext } from '../../handoff/types'
import { buildSpecRows } from '../../handoff/spec-rows'
import { getBreadcrumbView } from '../../utils/breadcrumb-view'
import type { ComponentAncestor } from '../../utils/component-boundary'
import HandoffSpecRow from './HandoffSpecRow.vue'
import HandoffSpecAllClasses from './HandoffSpecAllClasses.vue'
import HandoffSpecComplexPropRow from './HandoffSpecComplexPropRow.vue'
import ComponentBreadcrumb from './ComponentBreadcrumb.vue'

const props = defineProps<{
  context: HandoffElementContext
  /** Live DOM reference for the current target — used to derive the
   *  ancestor breadcrumb chips. Optional: when omitted, the breadcrumb is
   *  hidden (e.g. for handoff read-card previews where re-target is N/A). */
  targetEl?: HTMLElement | null
  /** When the current target was reached by clicking a breadcrumb chip,
   *  the chip's name is passed through here so `current` reflects what
   *  the user picked — even if detectComponent on the el would resolve
   *  to a different (deeper) component. */
  forcedCurrentName?: string | null
  /** Show a top-level expand/collapse affordance for the whole card. */
  collapsible?: boolean
  initiallyCollapsed?: boolean
  /** True when mounted on a light-mode surface — passed down to ComponentBreadcrumb. */
  lightMode?: boolean
}>()

const emit = defineEmits<{
  copy: [payload: { label: string; value: string }]
  /** Designer clicked a breadcrumb chip — caller should re-lock the inspect
   *  target on the ancestor's el AND record its name as the forced label. */
  're-target': [ancestor: ComponentAncestor]
}>()

const collapsed = ref(!!props.initiallyCollapsed)

const component = computed(() => props.context.boxModel.component)

// Bare Tailwind utilities that don't have a `-value` suffix (so the prefix
// matcher in phase 2 skips them, but they're still framework noise, not
// component-identity classes). Used to filter the fallback Element header.
const BARE_TAILWIND_UTILITIES = new Set([
  'flex', 'grid', 'block', 'inline', 'inline-block', 'inline-flex', 'inline-grid',
  'hidden', 'contents', 'flow-root',
  'relative', 'absolute', 'fixed', 'sticky', 'static',
  'truncate', 'overflow-hidden', 'overflow-auto', 'overflow-scroll', 'overflow-visible',
  'rounded', 'border', 'shadow', 'ring', 'outline-none', 'outline',
  'transition', 'transform',
  'cursor-pointer', 'cursor-default', 'cursor-not-allowed',
  'pointer-events-none', 'pointer-events-auto',
  'select-none', 'select-text', 'select-all', 'select-auto',
  'uppercase', 'lowercase', 'capitalize', 'normal-case',
  'italic', 'not-italic', 'underline', 'no-underline',
  'isolate', 'antialiased',
])

const fallbackElementLabel = computed(() => {
  // No HDS component detected → show `tag.firstMeaningfulClass` (e.g.
  // `button.btn-primary`). "Meaningful" = not a class we already surfaced as
  // a Tailwind utility or HDS token (those are framework noise, not identity).
  const tag = props.context.tagName || 'element'
  const surfacedByMatcher = new Set<string>([
    ...props.context.boxModel.tailwind.map((m) => m.class),
    ...props.context.boxModel.tokens.map((m) => m.class),
  ])
  const firstMeaningful = props.context.boxModel.allClasses.find((c) => {
    if (!c || c.length <= 1) return false
    if (surfacedByMatcher.has(c)) return false
    if (BARE_TAILWIND_UTILITIES.has(c)) return false
    return true
  })
  return firstMeaningful ? `${tag}.${firstMeaningful}` : tag
})

type PropRow =
  | { kind: 'primitive'; label: string; value: string }
  | { kind: 'complex'; label: string; value: unknown }

const propRows = computed<PropRow[]>(() => {
  const c = component.value
  if (!c?.props) return []
  return Object.entries(c.props).map(([key, raw]) => classifyProp(key, raw))
})

const specRowSet = computed(() => buildSpecRows(props.context.boxModel))

function classifyProp(label: string, raw: unknown): PropRow {
  if (raw == null) return { kind: 'primitive', label, value: String(raw) }
  if (typeof raw === 'string') return { kind: 'primitive', label, value: raw }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return { kind: 'primitive', label, value: String(raw) }
  }
  if (typeof raw === 'function') return { kind: 'primitive', label, value: '(function)' }
  if (typeof raw === 'symbol' || typeof raw === 'bigint') {
    return { kind: 'primitive', label, value: raw.toString() }
  }
  // Array, plain object, Map, Set — render via the expandable component.
  return { kind: 'complex', label, value: raw }
}

function onCopy(payload: { label: string; value: string }) {
  emit('copy', payload)
}

// Copy component tag — builds `<Name prop="val" :boolProp="true" />` and writes to clipboard.
const copyComponentFlash = ref(false)
let copyComponentTimer: ReturnType<typeof setTimeout> | null = null

function formatComponentTag(comp: NonNullable<typeof component.value>): string {
  const { name, props: propMap, slotText } = comp
  const entries = Object.entries(propMap)

  const parts = entries.map(([key, val]) => {
    // Empty string or boolean true → shorthand (e.g. `unified`, `disabled`)
    if (val === '' || val === true) return key
    if (val === false) return `:${key}="false"`
    if (typeof val === 'string') return `${key}="${val}"`
    if (typeof val === 'number') return `:${key}="${val}"`
    try { return `:${key}='${JSON.stringify(val)}'` } catch { return `:${key}="..."` }
  })

  const attrs = parts.length > 0 ? ` ${parts.join(' ')}` : ''
  if (slotText) return `<${name}${attrs}>${slotText}</${name}>`
  return `<${name}${attrs} />`
}

async function copyComponentTag() {
  const comp = component.value
  if (!comp) return
  const text = formatComponentTag(comp)
  try {
    await navigator.clipboard.writeText(text)
    if (copyComponentTimer) clearTimeout(copyComponentTimer)
    copyComponentFlash.value = true
    copyComponentTimer = setTimeout(() => { copyComponentFlash.value = false }, 900)
  } catch { /* clipboard unavailable */ }
}

// Breadcrumb view — chips + current label come from the shared helper so
// inspect / annotation / handoff all show identical breadcrumbs for the
// same element.
const breadcrumb = computed(() =>
  getBreadcrumbView(props.targetEl ?? null, {
    forcedCurrentName: props.forcedCurrentName ?? null,
  }),
)

// When the breadcrumb is shown, the legacy spec-header below would duplicate
// the current chip's label ("SlotVNodes > SlotVNodes"). Hide it in that case.
const showLegacyHeader = computed(() => breadcrumb.value.ancestors.length === 0)

function onChipClick(ancestor: ComponentAncestor) {
  emit('re-target', ancestor)
}
</script>

<template>
  <section class="spec-card">
    <!-- Breadcrumb — single source of truth (getBreadcrumbView). Click an
         outer chip to re-lock on that ancestor. Hidden when there are no
         outer ancestors. -->
    <ComponentBreadcrumb
      :ancestors="breadcrumb.ancestors"
      :current="breadcrumb.current"
      :light-mode="lightMode"
      @chip-click="onChipClick"
    />

    <!-- Header — only shown when there's no breadcrumb (would otherwise
         duplicate the current ★ chip's label). The collapse button (when
         `collapsible`) lives here too; in inspect mode the card is always
         non-collapsible so this header simply vanishes once the breadcrumb
         is present. -->
    <header v-if="showLegacyHeader" class="spec-header">
      <button
        v-if="collapsible"
        class="spec-collapse"
        type="button"
        :aria-expanded="!collapsed"
        @click.stop="collapsed = !collapsed"
      >
        <svg
          class="spec-caret"
          :class="{ 'spec-caret-open': !collapsed }"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
        >
          <path d="M3.5 2L6.5 5L3.5 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      <template v-if="component">
        <span class="spec-header-component">{{ component.name }}</span>
      </template>
      <template v-else>
        <span class="spec-header-element">{{ fallbackElementLabel }}</span>
      </template>
    </header>

    <div v-if="!collapsed" class="spec-body">
      <!-- Component props — Vue-prop rows; copy yields `key="value"`. -->
      <template v-if="propRows.length > 0">
        <div class="spec-group-label">
          Component
          <button
            class="spec-copy-component"
            :class="{ 'spec-copy-component--flash': copyComponentFlash }"
            type="button"
            @click.stop="copyComponentTag"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" />
              <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke-linecap="round" />
            </svg>
            {{ copyComponentFlash ? 'Copied!' : 'Copy' }}
          </button>
        </div>
        <div class="spec-section">
          <template v-for="row in propRows" :key="`prop-${row.label}`">
            <HandoffSpecRow
              v-if="row.kind === 'primitive'"
              :label="row.label"
              :value="row.value"
              kind="prop"
              monospace
              @copy="onCopy"
            />
            <HandoffSpecComplexPropRow
              v-else
              :label="row.label"
              :value="row.value"
              @copy="onCopy"
            />
          </template>
        </div>
        <div class="spec-divider" />
      </template>

      <!-- Box-model spec — CSS rows; copy yields `prop: value;`. -->
      <div class="spec-group-label">CSS</div>
      <div class="spec-section">
        <HandoffSpecRow
          v-for="row in specRowSet.rows"
          :key="`spec-${row.label}`"
          :label="row.label"
          :value="row.value"
          :tailwind-classes="row.tailwindClasses"
          :token-name="row.tokenName"
          :css-declaration="row.cssDeclaration"
          :monospace="row.monospace"
          @copy="onCopy"
        />
      </div>

      <!-- All classes footer -->
      <template v-if="context.boxModel.allClasses.length > 0">
        <div class="spec-divider" />
        <HandoffSpecAllClasses :classes="context.boxModel.allClasses" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.spec-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--ag-radius-lg);
  background: rgb(20 20 22 / 0.96);
  color: rgb(255 255 255 / 0.9);
  box-shadow: 0 0 0 1px rgb(255 255 255 / 0.06);
  font-family: inherit;
}

[data-agentation-theme="light"] .spec-card {
  background: rgb(255 255 255 / 0.96);
  color: rgb(0 0 0 / 0.88);
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.08);
}

.spec-header {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding-inline: 2px;
}

.spec-collapse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgb(255 255 255 / 0.55);
  cursor: pointer;
  transition: background var(--ag-duration-fast) ease, color var(--ag-duration-fast) ease;
}

.spec-collapse:hover {
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.9);
}

[data-agentation-theme="light"] .spec-collapse {
  color: rgb(0 0 0 / 0.5);
}

[data-agentation-theme="light"] .spec-collapse:hover {
  background: rgb(0 0 0 / 0.05);
  color: rgb(0 0 0 / 0.85);
}

.spec-caret {
  transition: transform var(--ag-duration-fast) ease;
}

.spec-caret-open {
  transform: rotate(90deg);
}

.spec-header-component {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.011em;
  color: rgb(255 255 255 / 0.95);
}

[data-agentation-theme="light"] .spec-header-component {
  color: rgb(0 0 0 / 0.9);
}

.spec-header-element {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  letter-spacing: -0.005em;
  color: rgb(255 255 255 / 0.85);
}

[data-agentation-theme="light"] .spec-header-element {
  color: rgb(0 0 0 / 0.78);
}

.spec-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.spec-section {
  display: flex;
  flex-direction: column;
}

/* Group header — sits above each spec section so the Component (prop) and
   CSS (box-model) groups read as distinct categories rather than a single
   flat list. Mirrors Figma's "Properties" / "Layout" section banners. */
.spec-group-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 2px 4px 0;
  padding-bottom: 2px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: rgb(255 255 255 / 0.42);
}

[data-agentation-theme="light"] .spec-group-label {
  color: rgb(0 0 0 / 0.45);
}

.spec-copy-component {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 16px;
  padding: 0 5px;
  border: none;
  border-radius: 3px;
  background: rgb(255 255 255 / 0.07);
  color: rgb(255 255 255 / 0.5);
  font-family: inherit;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease;
}

.spec-copy-component:hover {
  background: rgb(255 255 255 / 0.14);
  color: rgb(255 255 255 / 0.9);
}

.spec-copy-component--flash {
  background: color-mix(in srgb, rgb(140 220 160) 28%, transparent) !important;
  color: rgb(200 255 210) !important;
}

[data-agentation-theme="light"] .spec-copy-component {
  background: rgb(0 0 0 / 0.05);
  color: rgb(0 0 0 / 0.45);
}

[data-agentation-theme="light"] .spec-copy-component:hover {
  background: rgb(0 0 0 / 0.10);
  color: rgb(0 0 0 / 0.85);
}

[data-agentation-theme="light"] .spec-copy-component--flash {
  background: color-mix(in srgb, rgb(50 160 90) 15%, transparent) !important;
  color: rgb(30 120 60) !important;
}

.spec-divider {
  height: 1px;
  margin-block: 2px;
  background: rgb(255 255 255 / 0.07);
}

[data-agentation-theme="light"] .spec-divider {
  background: rgb(0 0 0 / 0.07);
}
</style>
