<script setup lang="ts">
// =============================================================================
// HandoffSpecAllClasses — collapsible chip-list footer.
//
// Shows every class on the element. Each chip is a click-to-copy button.
// Header has a "Copy all" affordance that copies the entire class list
// joined by space (directly pasteable into `class="…"`).
// =============================================================================

import { ref, computed } from 'vue'
import AgentationTooltip from '../AgentationTooltip.vue'

const props = defineProps<{
  classes: string[]
  initiallyOpen?: boolean
}>()

const open = ref(!!props.initiallyOpen)
const count = computed(() => props.classes.length)

// ---------------------------------------------------------------------------
// Click-to-copy on individual chips — flashes the chip on success.
// Separate "copy all" flash tracked alongside so the button can flash too.
// ---------------------------------------------------------------------------

const recentlyCopied = ref<string | null>(null)
const copyAllFlash = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

function flashThen(setter: () => void, clear: () => void) {
  if (resetTimer) clearTimeout(resetTimer)
  setter()
  resetTimer = setTimeout(() => {
    clear()
    resetTimer = null
  }, 900)
}

async function handleCopy(cls: string) {
  const ok = await writeClipboard(cls)
  if (ok) flashThen(() => { recentlyCopied.value = cls }, () => { recentlyCopied.value = null })
}

async function handleCopyAll() {
  const joined = props.classes.join(' ')
  const ok = await writeClipboard(joined)
  if (ok) flashThen(() => { copyAllFlash.value = true }, () => { copyAllFlash.value = false })
}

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
  <div v-if="count > 0" class="all-classes">
    <div class="all-classes-header">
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

      <!-- Copy-all — copies every class joined by space -->
      <AgentationTooltip
        placement="top"
        :delay="100"
        :content="copyAllFlash ? 'Copied' : `Copy all ${count} classes`"
        class="copy-all-tooltip-host"
      >
        <button
          class="all-classes-copy-all"
          :class="{ 'all-classes-copy-all-flash': copyAllFlash }"
          type="button"
          @click.stop="handleCopyAll"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
            <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
            <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
          <span>Copy all</span>
        </button>
      </AgentationTooltip>
    </div>

    <div v-if="open" class="all-classes-list">
      <AgentationTooltip
        v-for="cls in classes"
        :key="cls"
        placement="top"
        :delay="100"
        :content="recentlyCopied === cls ? 'Copied' : 'Click to copy'"
        class="all-classes-chip-tooltip-host"
      >
        <button
          type="button"
          class="all-classes-chip"
          :class="{ 'all-classes-chip-copied': recentlyCopied === cls }"
          @click.stop="handleCopy(cls)"
        >{{ cls }}</button>
      </AgentationTooltip>
    </div>
  </div>
</template>

<style scoped>
.all-classes {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.all-classes-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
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

/* Copy-all button — secondary text button */
.all-classes-copy-all {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border: none;
  border-radius: 4px;
  background: rgb(255 255 255 / 0.06);
  color: rgb(255 255 255 / 0.7);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: -0.005em;
  cursor: pointer;
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;
}

.all-classes-copy-all:hover {
  background: rgb(255 255 255 / 0.12);
  color: rgb(255 255 255 / 0.95);
}

[data-agentation-theme="light"] .all-classes-copy-all {
  background: rgb(0 0 0 / 0.05);
  color: rgb(0 0 0 / 0.7);
}
[data-agentation-theme="light"] .all-classes-copy-all:hover {
  background: rgb(0 0 0 / 0.09);
  color: rgb(0 0 0 / 0.92);
}

.all-classes-copy-all-flash {
  background: color-mix(in srgb, rgb(140 220 160) 32%, transparent) !important;
  color: rgb(220 255 220) !important;
}

/* Wrapper <span>s injected by AgentationTooltip — keep them inline so they
   don't disrupt the header-row / chip-list flex layout. */
.copy-all-tooltip-host,
.all-classes-chip-tooltip-host {
  display: inline-flex;
}

/* Chip list */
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
  border: none;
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
  cursor: pointer;
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;
}

.all-classes-chip:hover {
  background: rgb(255 255 255 / 0.16);
  color: rgb(255 255 255 / 0.95);
}

[data-agentation-theme="light"] .all-classes-chip {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.72);
}
[data-agentation-theme="light"] .all-classes-chip:hover {
  background: rgb(0 0 0 / 0.10);
  color: rgb(0 0 0 / 0.92);
}

/* Flash when copied */
.all-classes-chip-copied {
  background: color-mix(in srgb, rgb(140 220 160) 32%, transparent) !important;
  color: rgb(220 255 220) !important;
}
</style>
