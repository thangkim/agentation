<script setup lang="ts">
// =============================================================================
// HandoffSpecRow — single row in the dark spec card.
//
// Layout: label · value · token chip · tailwind-class chip(s) · copy button.
//
// Copy semantics (per the in-app handoff contract):
//   - Tailwind chip click  → copies the class name (e.g. `px-6`)
//   - Token chip click     → copies the HDS token name (e.g. `text-default`)
//   - Row right-side copy  → format depends on `kind`:
//       * 'css'  → CSS declaration (`padding: 40px 24px;`)
//       * 'prop' → Vue template prop (`size="sm"` or `:icon-only="true"` for
//         non-string literal values). Always kebab-case so the snippet pastes
//         straight into a `<HButton …>` template.
//
// Every clickable surface has a native `title` tooltip explaining the action.
// =============================================================================

import { computed, ref } from 'vue'
import AgentationTooltip from '../AgentationTooltip.vue'

const props = defineProps<{
  label: string
  value: string
  /** Every Tailwind class contributing to this row's computed value. */
  tailwindClasses?: string[]
  /** Optional HDS semantic token (one per row). */
  tokenName?: string
  /** Proper CSS declaration for the row copy button (e.g. `padding: 40px 24px;`). */
  cssDeclaration?: string
  /** Show value in monospace (numeric / hex / class-like values). */
  monospace?: boolean
  /**
   * 'css' (default) — copy renders as `${label}: ${value};` CSS declaration.
   * 'prop' — copy renders as a Vue template prop attribute (e.g.
   * `size="sm"`, `:disabled="true"`). Used for component-prop rows where a
   * CSS declaration doesn't make sense.
   */
  kind?: 'css' | 'prop'
}>()

// ---------------------------------------------------------------------------
// Copy payload — derived from `kind`. 'prop' uses Vue template prop syntax
// (kebab-cased key, quoted string value, `:key="literal"` for non-strings so
// numbers / booleans / null aren't quoted).
// ---------------------------------------------------------------------------

function toKebab(name: string): string {
  return name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
}

/**
 * True when `value` reads as a non-string JS literal (number, boolean, null).
 * Used to decide between `prop="..."` and `:prop="..."` in Vue templates.
 */
function isNonStringLiteral(v: string): boolean {
  return /^(true|false|null|-?\d+(\.\d+)?)$/.test(v)
}

function propDeclaration(label: string, value: string): string {
  const key = toKebab(label)
  if (isNonStringLiteral(value)) return `:${key}="${value}"`
  // Escape embedded double quotes so the snippet is paste-safe.
  return `${key}="${value.replace(/"/g, '&quot;')}"`
}

const copyPayload = computed(() => {
  if (props.kind === 'prop') return propDeclaration(props.label, props.value)
  return props.cssDeclaration ?? `${props.label}: ${props.value};`
})

const copyTooltipIdle = computed(() =>
  props.kind === 'prop' ? 'Copy prop' : 'Copy raw CSS value',
)

const emit = defineEmits<{
  copy: [payload: { label: string; value: string }]
}>()

// ---------------------------------------------------------------------------
// Row-copy state
// ---------------------------------------------------------------------------

const rowCopied = ref(false)
const rowCopyFailed = ref(false)
let rowResetTimer: ReturnType<typeof setTimeout> | null = null

async function handleRowCopy() {
  // Payload format depends on `kind` — CSS declaration vs Vue template prop.
  const payload = copyPayload.value
  if (rowResetTimer) clearTimeout(rowResetTimer)
  const ok = await writeClipboard(payload)
  if (ok) {
    rowCopied.value = true
    rowCopyFailed.value = false
    emit('copy', { label: props.label, value: payload })
  } else {
    rowCopyFailed.value = true
    rowCopied.value = false
  }
  rowResetTimer = setTimeout(() => {
    rowCopied.value = false
    rowCopyFailed.value = false
    rowResetTimer = null
  }, 1200)
}

// ---------------------------------------------------------------------------
// Chip-copy state — tracks which chip flashed "copied" most recently so the
// flash animation is local to that chip, not the whole row.
// ---------------------------------------------------------------------------

const recentlyCopiedChip = ref<string | null>(null)
let chipResetTimer: ReturnType<typeof setTimeout> | null = null

async function handleChipCopy(text: string) {
  if (chipResetTimer) clearTimeout(chipResetTimer)
  const ok = await writeClipboard(text)
  if (ok) {
    recentlyCopiedChip.value = text
    emit('copy', { label: props.label, value: text })
  }
  chipResetTimer = setTimeout(() => {
    recentlyCopiedChip.value = null
    chipResetTimer = null
  }, 900)
}

// ---------------------------------------------------------------------------
// Clipboard helper
// ---------------------------------------------------------------------------

async function writeClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Permission denied, insecure context, missing user gesture, etc.
    }
  }
  return false
}
</script>

<template>
  <div class="spec-row">
    <span class="spec-label">{{ label }}</span>
    <span class="spec-value" :class="{ 'spec-value-mono': monospace }" :title="value">{{ value }}</span>

    <!-- HDS semantic token chip -->
    <AgentationTooltip
      v-if="tokenName"
      placement="top"
      :delay="100"
      :content="recentlyCopiedChip === tokenName ? 'Copied' : 'Click to copy'"
      class="chip-tooltip-host"
    >
      <button
        type="button"
        class="spec-chip spec-chip-token"
        :class="{ 'spec-chip-copied': recentlyCopiedChip === tokenName }"
        @click.stop="handleChipCopy(tokenName)"
      >
        {{ tokenName }}
      </button>
    </AgentationTooltip>

    <!-- Tailwind class chips (one per contributing class) -->
    <AgentationTooltip
      v-for="cls in tailwindClasses"
      :key="cls"
      placement="top"
      :delay="100"
      :content="recentlyCopiedChip === cls ? 'Copied' : 'Click to copy'"
      class="chip-tooltip-host"
    >
      <button
        type="button"
        class="spec-chip spec-chip-class"
        :class="{ 'spec-chip-copied': recentlyCopiedChip === cls }"
        @click.stop="handleChipCopy(cls)"
      >
        {{ cls }}
      </button>
    </AgentationTooltip>

    <!-- Row right-side copy button — copies raw CSS declaration -->
    <AgentationTooltip
      placement="top"
      :delay="100"
      :content="rowCopyFailed ? 'Copy failed' : rowCopied ? 'Copied' : copyTooltipIdle"
      class="row-copy-tooltip-host"
    >
    <button
      class="spec-copy"
      :class="{ 'spec-copy-failed': rowCopyFailed }"
      type="button"
      :aria-label="rowCopyFailed ? 'Copy failed' : (rowCopied ? 'Copied' : copyTooltipIdle)"
      @click.stop="handleRowCopy"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
        <!-- Idle: clipboard icon -->
        <g :class="['ag-icon-state', (rowCopied || rowCopyFailed) ? 'ag-hidden-scaled' : 'ag-visible-scaled']">
          <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
          <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </g>
        <!-- Success: green check -->
        <g :class="['ag-icon-state', rowCopied ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
          <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="rgb(140 220 160)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M15 10L11 14.25L9.25 12.25" stroke="rgb(140 220 160)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </g>
        <!-- Failure: amber alert -->
        <g :class="['ag-icon-state', rowCopyFailed ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
          <path d="M12 4L21 19H3L12 4Z" stroke="rgb(240 180 90)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M12 10V13.5" stroke="rgb(240 180 90)" stroke-width="1.5" stroke-linecap="round" />
          <circle cx="12" cy="16" r="0.75" fill="rgb(240 180 90)" />
        </g>
      </svg>
    </button>
    </AgentationTooltip>
  </div>
</template>

<style scoped>
.spec-row {
  /* Flex (not grid) — needed because each row can have N chips (multi-chip
     padding rendering: px-6 + pt-10 + pb-10 …). Original used a fixed
     5-column grid which couldn't accommodate the variable chip count.
     Sizing/gap/height match the original grid layout for visual parity. */
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding-inline: 2px;
  border-radius: 4px;
  transition: background var(--ag-duration-fast) ease;
}

.spec-row:hover {
  background: rgb(255 255 255 / 0.04);
}

[data-agentation-theme="light"] .spec-row:hover {
  background: rgb(0 0 0 / 0.035);
}

.spec-label {
  flex: 0 0 96px;
  font-size: 11px;
  line-height: 16px;
  font-weight: 400;
  letter-spacing: -0.0094em;
  text-align: right;
  color: rgb(255 255 255 / 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme="light"] .spec-label {
  color: rgb(0 0 0 / 0.5);
}

.spec-value {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  line-height: 18px;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme="light"] .spec-value {
  color: rgb(0 0 0 / 0.85);
}

.spec-value-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
}

.spec-chip {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border: none;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1;
  letter-spacing: -0.005em;
  cursor: pointer;
  flex-shrink: 0;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;
}

.spec-chip-class {
  background: rgb(255 255 255 / 0.10);
  color: rgb(255 255 255 / 0.85);
}
.spec-chip-class:hover {
  background: rgb(255 255 255 / 0.18);
  color: rgb(255 255 255 / 0.95);
}

[data-agentation-theme="light"] .spec-chip-class {
  background: rgb(0 0 0 / 0.07);
  color: rgb(0 0 0 / 0.72);
}
[data-agentation-theme="light"] .spec-chip-class:hover {
  background: rgb(0 0 0 / 0.12);
  color: rgb(0 0 0 / 0.92);
}

.spec-chip-token {
  background: color-mix(in srgb, var(--agentation-color-blue, #3c82f7) 22%, transparent);
  color: color-mix(in srgb, var(--agentation-color-blue, #3c82f7) 92%, #ffffff);
}
.spec-chip-token:hover {
  background: color-mix(in srgb, var(--agentation-color-blue, #3c82f7) 32%, transparent);
}

/* Flash when copied */
.spec-chip-copied {
  background: color-mix(in srgb, rgb(140 220 160) 32%, transparent) !important;
  color: rgb(220 255 220) !important;
}

/* AgentationTooltip wraps each chip and the copy button in a <span> trigger.
   These wrapper spans must participate in the flex layout naturally and the
   row-copy wrapper specifically must push to the right edge of the row. */
.chip-tooltip-host {
  display: inline-flex;
  flex-shrink: 0;
}

.row-copy-tooltip-host {
  display: inline-flex;
  margin-left: auto;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity var(--ag-duration-fast) ease;
}

.spec-row:hover .row-copy-tooltip-host,
.row-copy-tooltip-host:focus-within {
  opacity: 1;
}

.spec-copy {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgb(255 255 255 / 0.6);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;
}

.spec-copy-failed {
  /* Keep the failure state visible even when not hovering the row. */
}

/* Always-visible while in a failed state so the user sees the alert icon. */
.row-copy-tooltip-host:has(.spec-copy-failed) {
  opacity: 1;
}

.spec-copy:hover {
  background: rgb(255 255 255 / 0.10);
  color: rgb(255 255 255 / 0.95);
}

[data-agentation-theme="light"] .spec-copy {
  color: rgb(0 0 0 / 0.6);
}
[data-agentation-theme="light"] .spec-copy:hover {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.92);
}

/* Icon state swap animations (kept consistent with prior version) */
.ag-icon-state {
  transform-origin: 12px 12px;
  transition: transform 0.16s ease, opacity 0.12s ease;
}
.ag-visible-scaled { opacity: 1; transform: scale(1); }
.ag-hidden-scaled  { opacity: 0; transform: scale(0.4); }
</style>
