<script setup lang="ts">
// =============================================================================
// Wireframe Skeleton Renderers
// =============================================================================
//
// Each component type gets a skeleton wireframe that scales to the given dimensions.
// Uses inline styles referencing CSS custom properties from the design mode overlay.

import { computed, type CSSProperties } from "vue";
import type { ComponentType } from "../utils/design-mode-types";

// Re-export ComponentType so consumers can import from here if needed

// ---------------------------------------------------------------------------
// Sub-component types
// ---------------------------------------------------------------------------

interface SkeletonProps {
  width: number;
  height: number;
  text?: string;
}

// ---------------------------------------------------------------------------
// Primitive helpers (Bar, Block, Circle are rendered inline via functions)
// ---------------------------------------------------------------------------

function barStyle(w: number | string, h = 3, strong = false): CSSProperties {
  return {
    width: typeof w === "number" ? `${w}px` : w,
    height: `${h}px`,
    borderRadius: "2px",
    background: strong ? "var(--agd-bar-strong)" : "var(--agd-bar)",
    flexShrink: "0",
  };
}

function blockStyle(
  w: number | string,
  h: number | string,
  radius = 3,
  extra?: CSSProperties,
): CSSProperties {
  return {
    width: typeof w === "number" ? `${w}px` : w,
    height: typeof h === "number" ? `${h}px` : h,
    borderRadius: `${radius}px`,
    border: "1px dashed var(--agd-stroke)",
    background: "var(--agd-fill)",
    flexShrink: "0",
    ...extra,
  };
}

function circleStyle(size: number): CSSProperties {
  return {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    border: "1px dashed var(--agd-stroke)",
    background: "var(--agd-fill)",
    flexShrink: "0",
  };
}

// ---------------------------------------------------------------------------
// Props (single Skeleton component, dispatches by type)
// ---------------------------------------------------------------------------

const props = defineProps<{
  type: ComponentType;
  width: number;
  height: number;
  text?: string;
}>();

// ---------------------------------------------------------------------------
// Helper: compute renderer for each skeleton type
// ---------------------------------------------------------------------------

const skeletonData = computed(() => {
  const { type, width, height, text } = props;
  return { type, width, height, text };
});
</script>

<template>
  <div style="width: 100%; height: 100%; padding: 8px; position: relative; pointer-events: none;">
    <!-- navigation -->
    <template v-if="props.type === 'navigation'">
      <div :style="{ display: 'flex', alignItems: 'center', height: '100%', padding: `0 ${Math.max(8, props.height * 0.2)}px`, gap: `${props.width * 0.02}px` }">
        <div :style="blockStyle(Math.max(20, props.height * 0.5), Math.max(12, props.height * 0.4), 2)" />
        <div :style="{ flex: 1, display: 'flex', gap: `${props.width * 0.03}px`, marginLeft: `${props.width * 0.04}px` }">
          <div :style="barStyle(props.width * 0.06)" />
          <div :style="barStyle(props.width * 0.07)" />
          <div :style="barStyle(props.width * 0.05)" />
          <div :style="barStyle(props.width * 0.06)" />
        </div>
        <div :style="blockStyle(props.width * 0.1, Math.min(28, props.height * 0.5), 4)" />
      </div>
    </template>

    <!-- hero -->
    <template v-else-if="props.type === 'hero'">
      <div :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: `${props.height * 0.05}px` }">
        <span v-if="props.text" :style="{ fontSize: `${Math.min(20, props.height * 0.08)}px`, fontWeight: 600, color: 'var(--agd-text-3)', textAlign: 'center', maxWidth: '80%' }">{{ props.text }}</span>
        <div v-else :style="barStyle(props.width * 0.5, Math.max(6, props.height * 0.04), true)" />
        <div :style="barStyle(props.width * 0.6)" />
        <div :style="barStyle(props.width * 0.4)" />
        <div :style="blockStyle(Math.min(140, props.width * 0.2), Math.min(36, props.height * 0.12), 6, { marginTop: `${props.height * 0.06}px` })" />
      </div>
    </template>

    <!-- sidebar -->
    <template v-else-if="props.type === 'sidebar'">
      <div :style="{ padding: `${props.width * 0.08}px`, display: 'flex', flexDirection: 'column', gap: `${props.height * 0.03}px` }">
        <div :style="barStyle(props.width * 0.6, 4, true)" />
        <div v-for="i in Math.max(3, Math.floor(props.height / 36))" :key="i" :style="{ display: 'flex', alignItems: 'center', gap: '6px' }">
          <div :style="blockStyle(10, 10, 2)" />
          <div :style="barStyle(props.width * (0.4 + ((i * 17) % 30) / 100))" />
        </div>
      </div>
    </template>

    <!-- footer -->
    <template v-else-if="props.type === 'footer'">
      <div :style="{ display: 'flex', padding: `${props.height * 0.12}px ${props.width * 0.03}px`, gap: `${props.width * 0.05}px` }">
        <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 160)))" :key="i" :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }">
          <div :style="barStyle('60%', 3, true)" />
          <div :style="barStyle('80%', 2)" />
          <div :style="barStyle('70%', 2)" />
          <div :style="barStyle('60%', 2)" />
        </div>
      </div>
    </template>

    <!-- modal -->
    <template v-else-if="props.type === 'modal'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ padding: '10px 12px', borderBottom: '1px solid var(--agd-stroke)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }">
          <div :style="barStyle(props.width * 0.3, 4, true)" />
          <div :style="{ width: '14px', height: '14px', border: '1px solid var(--agd-stroke)', borderRadius: '3px' }" />
        </div>
        <div :style="{ flex: 1, padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }">
          <div :style="barStyle('90%')" />
          <div :style="barStyle('70%')" />
          <div :style="barStyle('80%')" />
        </div>
        <div :style="{ padding: '10px 12px', borderTop: '1px solid var(--agd-stroke)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }">
          <div :style="blockStyle(70, 26, 4)" />
          <div :style="blockStyle(70, 26, 4, { background: 'var(--agd-bar)' })" />
        </div>
      </div>
    </template>

    <!-- card -->
    <template v-else-if="props.type === 'card'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ height: '40%', background: 'var(--agd-fill)', borderBottom: '1px dashed var(--agd-stroke)' }" />
        <div :style="{ flex: 1, padding: '10px', display: 'flex', flexDirection: 'column', gap: '5px' }">
          <div :style="barStyle('70%', 4, true)" />
          <div :style="barStyle('95%', 2)" />
          <div :style="barStyle('85%', 2)" />
          <div :style="barStyle('50%', 2)" />
        </div>
      </div>
    </template>

    <!-- text -->
    <template v-else-if="props.type === 'text'">
      <div v-if="props.text" :style="{ padding: '4px', fontSize: `${Math.min(14, props.height * 0.3)}px`, lineHeight: 1.5, color: 'var(--agd-text-3)', wordBreak: 'break-word', overflow: 'hidden' }">{{ props.text }}</div>
      <div v-else :style="{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '4px' }">
        <div :style="barStyle(props.width * 0.6, 5, true)" />
        <div v-for="i in Math.max(2, Math.floor(props.height / 18))" :key="i" :style="barStyle(`${70 + ((i * 13) % 25)}%`, 2)" />
      </div>
    </template>

    <!-- image -->
    <template v-else-if="props.type === 'image'">
      <div :style="{ height: '100%', position: 'relative' }">
        <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" preserveAspectRatio="none" fill="none">
          <line x1="0" y1="0" :x2="props.width" :y2="props.height" stroke="var(--agd-stroke)" stroke-width="1" />
          <line :x1="props.width" y1="0" x2="0" :y2="props.height" stroke="var(--agd-stroke)" stroke-width="1" />
          <circle :cx="props.width * 0.3" :cy="props.height * 0.3" :r="Math.min(props.width, props.height) * 0.08" fill="var(--agd-fill)" stroke="var(--agd-stroke)" stroke-width="0.8" />
        </svg>
      </div>
    </template>

    <!-- video -->
    <template v-else-if="props.type === 'video'">
      <div :style="{ height: '100%', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
        <div :style="blockStyle('100%', '100%', 4)" />
        <div :style="{ position: 'absolute', width: `${Math.min(props.width, props.height) * 0.24}px`, height: `${Math.min(props.width, props.height) * 0.24}px`, borderRadius: '50%', border: '1.5px solid var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
          <div :style="{ width: 0, height: 0, borderLeft: `${Math.min(props.width, props.height) * 0.072}px solid var(--agd-bar-strong)`, borderTop: `${Math.min(props.width, props.height) * 0.048}px solid transparent`, borderBottom: `${Math.min(props.width, props.height) * 0.048}px solid transparent`, marginLeft: `${Math.min(props.width, props.height) * 0.018}px` }" />
        </div>
      </div>
    </template>

    <!-- table -->
    <template v-else-if="props.type === 'table'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ display: 'flex', borderBottom: '1px solid var(--agd-stroke)', padding: '6px 0' }">
          <div v-for="c in Math.max(2, Math.min(5, Math.floor(props.width / 100)))" :key="c" :style="{ flex: 1, padding: '0 8px' }">
            <div :style="barStyle('70%', 3, true)" />
          </div>
        </div>
        <div v-for="r in Math.max(2, Math.min(6, Math.floor(props.height / 32)))" :key="r" :style="{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.03)', padding: '6px 0' }">
          <div v-for="c in Math.max(2, Math.min(5, Math.floor(props.width / 100)))" :key="c" :style="{ flex: 1, padding: '0 8px' }">
            <div :style="barStyle(`${50 + ((r * 7 + c * 13) % 40)}%`, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- list -->
    <template v-else-if="props.type === 'list'">
      <div :style="{ display: 'flex', flexDirection: 'column', gap: '4px', padding: '4px' }">
        <div v-for="i in Math.max(2, Math.floor(props.height / 28))" :key="i" :style="{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0' }">
          <div :style="circleStyle(8)" />
          <div :style="barStyle(`${55 + ((i * 17) % 35)}%`, 2)" />
        </div>
      </div>
    </template>

    <!-- button -->
    <template v-else-if="props.type === 'button'">
      <div :style="{ height: '100%', borderRadius: `${Math.min(8, props.height / 3)}px`, border: '1px solid var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
        <span v-if="props.text" :style="{ fontSize: `${Math.min(13, props.height * 0.4)}px`, fontWeight: 500, color: 'var(--agd-text-3)', letterSpacing: '-0.01em' }">{{ props.text }}</span>
        <div v-else :style="barStyle(Math.max(20, props.width * 0.5), 3, true)" />
      </div>
    </template>

    <!-- input -->
    <template v-else-if="props.type === 'input'">
      <div :style="{ display: 'flex', flexDirection: 'column', gap: '4px', height: '100%', justifyContent: 'center' }">
        <div :style="barStyle(Math.min(80, props.width * 0.3), 2)" />
        <div :style="{ height: `${Math.min(36, props.height * 0.6)}px`, borderRadius: '4px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', paddingLeft: '8px' }">
          <div :style="barStyle('40%', 2)" />
        </div>
      </div>
    </template>

    <!-- form -->
    <template v-else-if="props.type === 'form'">
      <div :style="{ display: 'flex', flexDirection: 'column', gap: `${props.height * 0.04}px`, padding: '8px' }">
        <div v-for="i in Math.max(2, Math.min(5, Math.floor(props.height / 56)))" :key="i" :style="{ display: 'flex', flexDirection: 'column', gap: '4px' }">
          <div :style="barStyle(60 + ((i * 17) % 30), 2)" />
          <div :style="blockStyle('100%', 28, 4)" />
        </div>
        <div :style="blockStyle(Math.min(120, props.width * 0.35), 30, 6, { marginTop: '8px', alignSelf: 'flex-end', background: 'var(--agd-bar)' })" />
      </div>
    </template>

    <!-- tabs -->
    <template v-else-if="props.type === 'tabs'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ display: 'flex', gap: '2px', borderBottom: '1px solid var(--agd-stroke)' }">
          <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 120)))" :key="i" :style="{ padding: '8px 12px', borderBottom: i === 1 ? '2px solid var(--agd-bar-strong)' : 'none' }">
            <div :style="barStyle(60, 3, i === 1)" />
          </div>
        </div>
        <div :style="{ flex: 1, padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }">
          <div :style="barStyle('80%', 2)" />
          <div :style="barStyle('65%', 2)" />
          <div :style="barStyle('75%', 2)" />
        </div>
      </div>
    </template>

    <!-- avatar -->
    <template v-else-if="props.type === 'avatar'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <circle :cx="props.width / 2" :cy="props.height / 2" :r="Math.min(props.width, props.height) / 2 - 1" stroke="var(--agd-stroke)" fill="var(--agd-fill)" stroke-width="1.5" stroke-dasharray="3 2" />
        <circle :cx="props.width / 2" :cy="props.height * 0.38" :r="(Math.min(props.width, props.height) / 2) * 0.28" stroke="var(--agd-stroke)" fill="var(--agd-fill)" stroke-width="0.8" />
        <path :d="`M${props.width / 2 - (Math.min(props.width, props.height) / 2) * 0.55} ${props.height * 0.78} C${props.width / 2 - (Math.min(props.width, props.height) / 2) * 0.55} ${props.height * 0.55} ${props.width / 2 + (Math.min(props.width, props.height) / 2) * 0.55} ${props.height * 0.55} ${props.width / 2 + (Math.min(props.width, props.height) / 2) * 0.55} ${props.height * 0.78}`" stroke="var(--agd-stroke)" fill="var(--agd-fill)" stroke-width="0.8" />
      </svg>
    </template>

    <!-- badge -->
    <template v-else-if="props.type === 'badge'">
      <div :style="{ height: '100%', borderRadius: `${props.height / 2}px`, border: '1px solid var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
        <div :style="barStyle(Math.max(16, props.width * 0.5), 2, true)" />
      </div>
    </template>

    <!-- header -->
    <template v-else-if="props.type === 'header'">
      <div :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: `${props.height * 0.08}px` }">
        <div :style="barStyle(props.width * 0.5, Math.max(5, props.height * 0.06), true)" />
        <div :style="barStyle(props.width * 0.35)" />
      </div>
    </template>

    <!-- section -->
    <template v-else-if="props.type === 'section'">
      <div :style="{ display: 'flex', flexDirection: 'column', height: '100%', gap: `${props.height * 0.04}px`, padding: `${props.width * 0.04}px` }">
        <div :style="barStyle(props.width * 0.3, 4, true)" />
        <div :style="barStyle(props.width * 0.7)" />
        <div :style="barStyle(props.width * 0.5)" />
        <div :style="{ flex: 1, display: 'flex', gap: `${props.width * 0.03}px`, marginTop: `${props.height * 0.06}px` }">
          <div :style="blockStyle('33%', '100%', 4)" />
          <div :style="blockStyle('33%', '100%', 4)" />
          <div :style="blockStyle('33%', '100%', 4)" />
        </div>
      </div>
    </template>

    <!-- grid -->
    <template v-else-if="props.type === 'grid'">
      <div :style="{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(2, Math.min(4, Math.floor(props.width / 140)))}, 1fr)`, gridTemplateRows: `repeat(${Math.max(1, Math.min(3, Math.floor(props.height / 120)))}, 1fr)`, gap: '6px', height: '100%' }">
        <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 140))) * Math.max(1, Math.min(3, Math.floor(props.height / 120)))" :key="i" :style="blockStyle('100%', '100%', 4)" />
      </div>
    </template>

    <!-- dropdown -->
    <template v-else-if="props.type === 'dropdown'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ padding: '6px 8px', borderBottom: '1px solid var(--agd-stroke)' }">
          <div :style="barStyle(props.width * 0.5, 3, true)" />
        </div>
        <div :style="{ flex: 1, padding: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }">
          <div v-for="i in Math.max(2, Math.floor((props.height - 32) / 28))" :key="i" :style="{ padding: '4px 6px', borderRadius: '3px', background: i === 1 ? 'var(--agd-fill)' : 'transparent' }">
            <div :style="barStyle(`${50 + ((i * 17) % 35)}%`, 2, i === 1)" />
          </div>
        </div>
      </div>
    </template>

    <!-- toggle -->
    <template v-else-if="props.type === 'toggle'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <rect x="1" y="1" :width="props.width - 2" :height="props.height - 2" :rx="Math.min(props.width, props.height) / 2" stroke="var(--agd-stroke)" stroke-width="1" />
        <circle :cx="props.width - Math.min(props.width, props.height) / 2" :cy="props.height / 2" :r="Math.min(props.width, props.height) / 2 * 0.7" fill="var(--agd-bar)" />
      </svg>
    </template>

    <!-- search -->
    <template v-else-if="props.type === 'search'">
      <div :style="{ height: '100%', borderRadius: `${Math.min(props.height / 2, 20)}px`, border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: `0 ${Math.min(props.height / 2, 20) * 0.6}px`, gap: '6px' }">
        <div :style="circleStyle(Math.min(14, props.height * 0.4))" />
        <div :style="barStyle('50%', 2)" />
      </div>
    </template>

    <!-- toast -->
    <template v-else-if="props.type === 'toast'">
      <div :style="{ height: '100%', borderRadius: '8px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: '0 10px', gap: '8px' }">
        <div :style="circleStyle(Math.min(20, props.height * 0.5))" />
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }">
          <div :style="barStyle('60%', 3, true)" />
          <div :style="barStyle('80%', 2)" />
        </div>
        <div :style="{ width: '14px', height: '14px', border: '1px solid var(--agd-stroke)', borderRadius: '3px', flexShrink: 0 }" />
      </div>
    </template>

    <!-- progress -->
    <template v-else-if="props.type === 'progress'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <rect x="0" y="0" :width="props.width" :height="props.height" :rx="props.height / 2" stroke="var(--agd-stroke)" stroke-width="0.8" />
        <rect x="1" y="1" :width="props.width * 0.65" :height="props.height - 2" :rx="(props.height - 2) / 2" fill="var(--agd-bar)" />
      </svg>
    </template>

    <!-- chart -->
    <template v-else-if="props.type === 'chart'">
      <div :style="{ height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', padding: '0 4px', borderBottom: '1px solid var(--agd-stroke)' }">
        <div v-for="i in Math.max(3, Math.min(7, Math.floor(props.width / 50)))" :key="i" :style="blockStyle(props.width / (Math.max(3, Math.min(7, Math.floor(props.width / 50))) * 2), `${30 + ((i * 37 + 17) % 55)}%`, 2)" />
      </div>
    </template>

    <!-- tooltip -->
    <template v-else-if="props.type === 'tooltip'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }">
        <div :style="{ flex: 1, width: '100%', borderRadius: '6px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
          <div :style="barStyle('60%', 2)" />
        </div>
        <div :style="{ width: '8px', height: '8px', background: 'var(--agd-fill)', border: '1px dashed var(--agd-stroke)', borderTop: 'none', borderLeft: 'none', transform: 'rotate(45deg)', marginTop: '-5px' }" />
      </div>
    </template>

    <!-- breadcrumb -->
    <template v-else-if="props.type === 'breadcrumb'">
      <div :style="{ display: 'flex', alignItems: 'center', height: '100%', gap: '4px' }">
        <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 80)))" :key="i" :style="{ display: 'flex', alignItems: 'center', gap: '4px' }">
          <span v-if="i > 1" :style="{ color: 'var(--agd-stroke)', fontSize: '10px' }">/</span>
          <div :style="barStyle(40 + ((i * 13) % 20), 2, i === Math.max(2, Math.min(4, Math.floor(props.width / 80))))" />
        </div>
      </div>
    </template>

    <!-- pagination -->
    <template v-else-if="props.type === 'pagination'">
      <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '4px' }">
        <div v-for="i in Math.max(3, Math.min(5, Math.floor(props.width / 40)))" :key="i" :style="blockStyle(Math.min(28, props.height * 0.8), Math.min(28, props.height * 0.8), 4, i === 2 ? { background: 'var(--agd-bar)' } : undefined)" />
      </div>
    </template>

    <!-- divider -->
    <template v-else-if="props.type === 'divider'">
      <div :style="{ display: 'flex', alignItems: 'center', height: '100%' }">
        <div :style="{ width: '100%', height: '1px', background: 'var(--agd-stroke)' }" />
      </div>
    </template>

    <!-- accordion -->
    <template v-else-if="props.type === 'accordion'">
      <div :style="{ display: 'flex', flexDirection: 'column', height: '100%' }">
        <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.height / 40)))" :key="i" :style="{ borderBottom: '1px solid var(--agd-stroke)', padding: '8px 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: i === 1 ? 2 : 1 }">
          <div :style="barStyle(`${40 + ((i * 17) % 25)}%`, 3, true)" />
          <span :style="{ fontSize: '8px', color: 'var(--agd-stroke)' }">{{ i === 1 ? '▼' : '▶' }}</span>
        </div>
      </div>
    </template>

    <!-- carousel -->
    <template v-else-if="props.type === 'carousel'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', gap: '6px' }">
        <div :style="{ flex: 1, display: 'flex', gap: '6px', alignItems: 'center' }">
          <span :style="{ fontSize: '12px', color: 'var(--agd-stroke)' }">‹</span>
          <div :style="blockStyle('100%', '100%', 4)" />
          <span :style="{ fontSize: '12px', color: 'var(--agd-stroke)' }">›</span>
        </div>
        <div :style="{ display: 'flex', justifyContent: 'center', gap: '4px' }">
          <div :style="circleStyle(5)" />
          <div :style="circleStyle(5)" />
          <div :style="circleStyle(5)" />
        </div>
      </div>
    </template>

    <!-- pricing -->
    <template v-else-if="props.type === 'pricing'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px', gap: `${props.height * 0.04}px` }">
        <div :style="barStyle(props.width * 0.4, 3, true)" />
        <div :style="barStyle(props.width * 0.3, 6, true)" />
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', padding: '8px 0' }">
          <div v-for="i in 4" :key="i" :style="{ display: 'flex', alignItems: 'center', gap: '4px' }">
            <div :style="circleStyle(5)" />
            <div :style="barStyle(`${50 + ((i * 17) % 35)}%`, 2)" />
          </div>
        </div>
        <div :style="blockStyle(props.width * 0.7, Math.min(32, props.height * 0.1), 6, { background: 'var(--agd-bar)' })" />
      </div>
    </template>

    <!-- testimonial -->
    <template v-else-if="props.type === 'testimonial'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', padding: '10px', gap: '8px' }">
        <span :style="{ fontSize: '18px', lineHeight: 1, color: 'var(--agd-stroke)', fontFamily: 'serif' }">&ldquo;</span>
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }">
          <div :style="barStyle('90%', 2)" />
          <div :style="barStyle('75%', 2)" />
          <div :style="barStyle('60%', 2)" />
        </div>
        <div :style="{ display: 'flex', alignItems: 'center', gap: '6px' }">
          <div :style="circleStyle(20)" />
          <div :style="{ display: 'flex', flexDirection: 'column', gap: '2px' }">
            <div :style="barStyle(60, 3, true)" />
            <div :style="barStyle(40, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- cta -->
    <template v-else-if="props.type === 'cta'">
      <div :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: `${props.height * 0.08}px` }">
        <div :style="barStyle(props.width * 0.5, Math.max(4, props.height * 0.05), true)" />
        <div :style="barStyle(props.width * 0.35)" />
        <div :style="blockStyle(Math.min(140, props.width * 0.25), Math.min(32, props.height * 0.15), 6, { marginTop: `${props.height * 0.04}px`, background: 'var(--agd-bar)' })" />
      </div>
    </template>

    <!-- alert -->
    <template v-else-if="props.type === 'alert'">
      <div :style="{ height: '100%', borderRadius: '6px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: '0 10px', gap: '8px' }">
        <div :style="{ width: '16px', height: '16px', borderRadius: '50%', border: '1.5px solid var(--agd-bar-strong)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }">
          <div :style="{ width: '2px', height: '6px', background: 'var(--agd-bar-strong)', borderRadius: '1px' }" />
        </div>
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }">
          <div :style="barStyle('40%', 3, true)" />
          <div :style="barStyle('70%', 2)" />
        </div>
      </div>
    </template>

    <!-- banner -->
    <template v-else-if="props.type === 'banner'">
      <div :style="{ height: '100%', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '0 12px' }">
        <div :style="barStyle(props.width * 0.4, 3, true)" />
        <div :style="blockStyle(60, Math.min(24, props.height * 0.6), 4)" />
      </div>
    </template>

    <!-- stat -->
    <template v-else-if="props.type === 'stat'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: `${props.height * 0.06}px` }">
        <div :style="barStyle(props.width * 0.5, 2)" />
        <div :style="barStyle(props.width * 0.4, Math.max(8, props.height * 0.18), true)" />
        <div :style="barStyle(props.width * 0.3, 2)" />
      </div>
    </template>

    <!-- stepper -->
    <template v-else-if="props.type === 'stepper'">
      <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '100%', padding: '0 8px' }">
        <div v-for="i in Math.max(3, Math.min(5, Math.floor(props.width / 100)))" :key="i" :style="{ display: 'flex', alignItems: 'center', gap: 0, flex: 1 }">
          <div :style="{ width: `${Math.min(12, props.height * 0.35)}px`, height: `${Math.min(12, props.height * 0.35)}px`, borderRadius: '50%', border: '1.5px solid var(--agd-stroke)', background: i === 1 ? 'var(--agd-bar)' : 'transparent', flexShrink: 0 }" />
          <div v-if="i < Math.max(3, Math.min(5, Math.floor(props.width / 100)))" :style="{ flex: 1, height: '1px', background: 'var(--agd-stroke)', margin: '0 4px' }" />
        </div>
      </div>
    </template>

    <!-- tag -->
    <template v-else-if="props.type === 'tag'">
      <div :style="{ height: '100%', borderRadius: '4px', border: '1px solid var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', padding: '0 6px' }">
        <div :style="barStyle(Math.max(16, props.width * 0.5), 2, true)" />
        <div :style="{ width: '8px', height: '8px', borderRadius: '50%', border: '1px solid var(--agd-stroke)', flexShrink: 0 }" />
      </div>
    </template>

    <!-- rating -->
    <template v-else-if="props.type === 'rating'">
      <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', gap: `${Math.min(props.height * 0.7, props.width / 7.5) * 0.2}px` }">
        <svg v-for="i in 5" :key="i" :width="Math.min(props.height * 0.7, props.width / 7.5)" :height="Math.min(props.height * 0.7, props.width / 7.5)" viewBox="0 0 16 16" fill="none">
          <path d="M8 1.5l2 4 4.5.7-3.25 3.1.75 4.5L8 11.4l-4 2.4.75-4.5L1.5 6.2 6 5.5z" stroke="var(--agd-stroke)" stroke-width="0.8" :fill="i <= 3 ? 'var(--agd-bar)' : 'none'" />
        </svg>
      </div>
    </template>

    <!-- map -->
    <template v-else-if="props.type === 'map'">
      <div :style="{ height: '100%', position: 'relative', borderRadius: '4px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', overflow: 'hidden' }">
        <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none" :style="{ position: 'absolute', inset: 0 }">
          <line :x1="0" :y1="props.height * 0.3" :x2="props.width" :y2="props.height * 0.7" stroke="var(--agd-stroke)" stroke-width="0.5" opacity=".2" />
          <line :x1="0" :y1="props.height * 0.6" :x2="props.width" :y2="props.height * 0.2" stroke="var(--agd-stroke)" stroke-width="0.5" opacity=".15" />
          <line :x1="props.width * 0.4" y1="0" :x2="props.width * 0.6" :y2="props.height" stroke="var(--agd-stroke)" stroke-width="0.5" opacity=".15" />
        </svg>
        <div :style="{ position: 'absolute', left: '50%', top: '40%', transform: 'translate(-50%, -100%)' }">
          <svg width="16" height="22" viewBox="0 0 16 22" fill="none">
            <path d="M8 0C3.6 0 0 3.6 0 8c0 6 8 14 8 14s8-8 8-14c0-4.4-3.6-8-8-8z" fill="var(--agd-bar)" opacity=".4" />
            <circle cx="8" cy="8" r="3" fill="var(--agd-fill)" />
          </svg>
        </div>
      </div>
    </template>

    <!-- timeline -->
    <template v-else-if="props.type === 'timeline'">
      <div :style="{ display: 'flex', height: '100%', padding: '8px 0' }">
        <div :style="{ width: '16px', display: 'flex', flexDirection: 'column', alignItems: 'center' }">
          <div v-for="i in Math.max(3, Math.min(5, Math.floor(props.height / 60)))" :key="i" :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }">
            <div :style="circleStyle(8)" />
            <div v-if="i < Math.max(3, Math.min(5, Math.floor(props.height / 60)))" :style="{ flex: 1, width: '1px', background: 'var(--agd-stroke)' }" />
          </div>
        </div>
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', paddingLeft: '8px' }">
          <div v-for="i in Math.max(3, Math.min(5, Math.floor(props.height / 60)))" :key="i" :style="{ display: 'flex', flexDirection: 'column', gap: '3px' }">
            <div :style="barStyle(`${35 + ((i * 13) % 25)}%`, 3, true)" />
            <div :style="barStyle(`${50 + ((i * 17) % 30)}%`, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- fileUpload -->
    <template v-else-if="props.type === 'fileUpload'">
      <div :style="{ height: '100%', borderRadius: '8px', border: '2px dashed var(--agd-stroke)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: `${props.height * 0.06}px` }">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M12 16V4m0 0l-4 4m4-4l4 4" stroke="var(--agd-stroke)" stroke-width="1.5" />
          <path d="M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2" stroke="var(--agd-stroke)" stroke-width="1.5" />
        </svg>
        <div :style="barStyle(props.width * 0.4, 2)" />
        <div :style="barStyle(props.width * 0.25, 2)" />
      </div>
    </template>

    <!-- codeBlock -->
    <template v-else-if="props.type === 'codeBlock'">
      <div :style="{ height: '100%', borderRadius: '6px', background: 'var(--agd-fill)', border: '1px solid var(--agd-stroke)', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }">
        <div :style="{ display: 'flex', gap: '3px', marginBottom: '4px' }">
          <div :style="circleStyle(6)" />
          <div :style="circleStyle(6)" />
          <div :style="circleStyle(6)" />
        </div>
        <div v-for="i in Math.max(3, Math.min(8, Math.floor(props.height / 20)))" :key="i" :style="{ display: 'flex', gap: '6px', paddingLeft: (i > 1 && i < Math.max(3, Math.min(8, Math.floor(props.height / 20)))) ? '12px' : '0' }">
          <div :style="barStyle(`${25 + ((i * 23) % 50)}%`, 2, i === 1)" />
        </div>
      </div>
    </template>

    <!-- calendar -->
    <template v-else-if="props.type === 'calendar'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px' }">
          <span :style="{ fontSize: '8px', color: 'var(--agd-stroke)' }">‹</span>
          <div :style="barStyle(props.width * 0.3, 3, true)" />
          <span :style="{ fontSize: '8px', color: 'var(--agd-stroke)' }">›</span>
        </div>
        <div :style="{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px', padding: '0 4px', flex: 1 }">
          <div v-for="i in 7" :key="`h${i}`" :style="{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: `${Math.min((props.width - 16) / 7, (props.height - 40) / 6) * 0.6}px` }">
            <div :style="barStyle(Math.min((props.width - 16) / 7, (props.height - 40) / 6) * 0.5, 2)" />
          </div>
          <div v-for="i in 35" :key="i" :style="{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: `${Math.min((props.width - 16) / 7, (props.height - 40) / 6)}px` }">
            <div :style="{ width: `${Math.min((props.width - 16) / 7, (props.height - 40) / 6) * 0.6}px`, height: `${Math.min((props.width - 16) / 7, (props.height - 40) / 6) * 0.6}px`, borderRadius: '50%', background: i === 12 ? 'var(--agd-bar)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
              <div :style="{ width: '2px', height: '2px', borderRadius: '1px', background: 'var(--agd-bar-strong)', opacity: i === 12 ? 1 : 0.3 }" />
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- notification -->
    <template v-else-if="props.type === 'notification'">
      <div :style="{ height: '100%', borderRadius: '8px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: '0 10px', gap: '8px' }">
        <div :style="circleStyle(Math.min(32, props.height * 0.55))" />
        <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }">
          <div :style="barStyle('50%', 3, true)" />
          <div :style="barStyle('75%', 2)" />
        </div>
        <div :style="barStyle(30, 2)" />
      </div>
    </template>

    <!-- productCard -->
    <template v-else-if="props.type === 'productCard'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column' }">
        <div :style="{ height: '50%', background: 'var(--agd-fill)', borderBottom: '1px dashed var(--agd-stroke)' }" />
        <div :style="{ flex: 1, padding: '10px', display: 'flex', flexDirection: 'column', gap: '5px' }">
          <div :style="barStyle('65%', 4, true)" />
          <div :style="barStyle('40%', 3)" />
          <div :style="{ flex: 1 }" />
          <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }">
            <div :style="barStyle('30%', 5, true)" />
            <div :style="blockStyle(Math.min(70, props.width * 0.3), 26, 4, { background: 'var(--agd-bar)' })" />
          </div>
        </div>
      </div>
    </template>

    <!-- profile -->
    <template v-else-if="props.type === 'profile'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: `${props.height * 0.06}px` }">
        <div :style="circleStyle(Math.min(48, props.height * 0.3))" />
        <div :style="barStyle(props.width * 0.45, 4, true)" />
        <div :style="barStyle(props.width * 0.3, 2)" />
        <div :style="{ display: 'flex', gap: `${props.width * 0.08}px`, marginTop: `${props.height * 0.04}px` }">
          <div v-for="i in 3" :key="i" :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }">
            <div :style="barStyle(20, 3, true)" />
            <div :style="barStyle(28, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- drawer -->
    <template v-else-if="props.type === 'drawer'">
      <div :style="{ height: '100%', display: 'flex' }">
        <div :style="{ width: `${props.width - Math.max(props.width * 0.6, 80)}px`, background: 'var(--agd-fill)', opacity: 0.3 }" />
        <div :style="{ flex: 1, borderLeft: '1px solid var(--agd-stroke)', display: 'flex', flexDirection: 'column', padding: `${props.width * 0.04}px` }">
          <div :style="{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: `${props.height * 0.06}px` }">
            <div :style="barStyle(Math.max(props.width * 0.6, 80) * 0.4, 4, true)" />
            <div :style="{ width: '12px', height: '12px', border: '1px solid var(--agd-stroke)', borderRadius: '3px' }" />
          </div>
          <div v-for="i in Math.max(3, Math.floor(props.height / 40))" :key="i" :style="{ padding: '6px 0' }">
            <div :style="barStyle(`${50 + ((i * 17) % 35)}%`, 2, i === 1)" />
          </div>
        </div>
      </div>
    </template>

    <!-- popover -->
    <template v-else-if="props.type === 'popover'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }">
        <div :style="{ flex: 1, width: '100%', borderRadius: '8px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', padding: '10px', display: 'flex', flexDirection: 'column', gap: '5px' }">
          <div :style="barStyle('70%', 3, true)" />
          <div :style="barStyle('90%', 2)" />
          <div :style="barStyle('60%', 2)" />
        </div>
        <div :style="{ width: '10px', height: '10px', background: 'var(--agd-fill)', border: '1px dashed var(--agd-stroke)', borderTop: 'none', borderLeft: 'none', transform: 'rotate(45deg)', marginTop: '-6px' }" />
      </div>
    </template>

    <!-- logo -->
    <template v-else-if="props.type === 'logo'">
      <div :style="{ height: '100%', display: 'flex', alignItems: 'center', gap: `${props.width * 0.08}px` }">
        <div :style="blockStyle(Math.min(props.height * 0.7, props.width * 0.3), Math.min(props.height * 0.7, props.width * 0.3), Math.min(props.height * 0.7, props.width * 0.3) * 0.25)" />
        <div :style="barStyle(props.width * 0.45, Math.max(4, props.height * 0.2), true)" />
      </div>
    </template>

    <!-- faq -->
    <template v-else-if="props.type === 'faq'">
      <div :style="{ display: 'flex', flexDirection: 'column', height: '100%' }">
        <div v-for="i in Math.max(2, Math.min(5, Math.floor(props.height / 56)))" :key="i" :style="{ borderBottom: '1px solid var(--agd-stroke)', padding: '8px 6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: i === 1 ? 2 : 1 }">
          <div :style="{ display: 'flex', alignItems: 'center', gap: '6px' }">
            <span :style="{ fontSize: '9px', fontWeight: 700, color: 'var(--agd-stroke)' }">Q</span>
            <div :style="barStyle(props.width * (0.3 + ((i * 13) % 25) / 100), 3, true)" />
          </div>
          <span :style="{ fontSize: '8px', color: 'var(--agd-stroke)' }">{{ i === 1 ? '▼' : '▶' }}</span>
        </div>
      </div>
    </template>

    <!-- gallery -->
    <template v-else-if="props.type === 'gallery'">
      <div :style="{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(2, Math.min(4, Math.floor(props.width / 120)))}, 1fr)`, gridTemplateRows: `repeat(${Math.max(1, Math.min(3, Math.floor(props.height / 120)))}, 1fr)`, gap: '4px', height: '100%' }">
        <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 120))) * Math.max(1, Math.min(3, Math.floor(props.height / 120)))" :key="i" :style="{ borderRadius: '4px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', position: 'relative', overflow: 'hidden' }">
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
            <line x1="0" y1="0" x2="100" y2="100" stroke="var(--agd-stroke)" stroke-width="0.5" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="var(--agd-stroke)" stroke-width="0.5" />
          </svg>
        </div>
      </div>
    </template>

    <!-- checkbox -->
    <template v-else-if="props.type === 'checkbox'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <rect x="1" :y="(props.height - Math.min(props.width, props.height) + 2) / 2" :width="Math.min(props.width, props.height) - 2" :height="Math.min(props.width, props.height) - 2" :rx="Math.min(props.width, props.height) * 0.15" stroke="var(--agd-stroke)" stroke-width="1.5" />
        <path :d="`M${Math.min(props.width, props.height) * 0.25} ${props.height / 2}l${Math.min(props.width, props.height) * 0.2} ${Math.min(props.width, props.height) * 0.2} ${Math.min(props.width, props.height) * 0.3}-${Math.min(props.width, props.height) * 0.35}`" stroke="var(--agd-bar)" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </template>

    <!-- radio -->
    <template v-else-if="props.type === 'radio'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <circle :cx="props.width / 2" :cy="props.height / 2" :r="Math.min(props.width, props.height) / 2 - 1" stroke="var(--agd-stroke)" stroke-width="1.5" />
        <circle :cx="props.width / 2" :cy="props.height / 2" :r="(Math.min(props.width, props.height) / 2 - 1) * 0.45" fill="var(--agd-bar)" />
      </svg>
    </template>

    <!-- slider -->
    <template v-else-if="props.type === 'slider'">
      <div :style="{ height: '100%', display: 'flex', alignItems: 'center', position: 'relative' }">
        <div :style="{ width: '100%', height: `${Math.max(2, props.height * 0.12)}px`, borderRadius: `${Math.max(2, props.height * 0.12) / 2}px`, background: 'var(--agd-fill)', border: '1px solid var(--agd-stroke)', position: 'relative' }">
          <div :style="{ width: `${props.width * 0.55}px`, height: '100%', borderRadius: `${Math.max(2, props.height * 0.12) / 2}px`, background: 'var(--agd-bar)' }" />
        </div>
        <div :style="{ position: 'absolute', left: `${props.width * 0.55 - Math.min(props.height * 0.35, 10)}px`, width: `${Math.min(props.height * 0.35, 10) * 2}px`, height: `${Math.min(props.height * 0.35, 10) * 2}px`, borderRadius: '50%', border: '1.5px solid var(--agd-stroke)', background: 'var(--agd-fill)' }" />
      </div>
    </template>

    <!-- datePicker -->
    <template v-else-if="props.type === 'datePicker'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', gap: '4px' }">
        <div :style="{ height: `${Math.min(36, props.height * 0.15)}px`, borderRadius: '4px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: '0 8px', justifyContent: 'space-between' }">
          <div :style="barStyle('40%', 2)" />
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <rect x="2" y="3" width="12" height="11" rx="1" stroke="var(--agd-stroke)" stroke-width="1" />
            <line x1="2" y1="6" x2="14" y2="6" stroke="var(--agd-stroke)" stroke-width="0.5" />
          </svg>
        </div>
        <div :style="{ flex: 1, borderRadius: '6px', border: '1px dashed var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', flexDirection: 'column' }">
          <div :style="{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 6px' }">
            <span :style="{ fontSize: '7px', color: 'var(--agd-stroke)' }">‹</span>
            <div :style="barStyle(props.width * 0.25, 2, true)" />
            <span :style="{ fontSize: '7px', color: 'var(--agd-stroke)' }">›</span>
          </div>
          <div :style="{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '1px', padding: '0 4px', flex: 1 }">
            <div v-for="i in 28" :key="i" :style="{ display: 'flex', alignItems: 'center', justifyContent: 'center' }">
              <div :style="{ borderRadius: '50%', background: i === 10 ? 'var(--agd-bar)' : 'transparent' }">
                <div :style="{ width: '1.5px', height: '1.5px', borderRadius: '1px', background: 'var(--agd-bar-strong)', opacity: i === 10 ? 1 : 0.25 }" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- skeleton (component type, not this component) -->
    <template v-else-if="props.type === 'skeleton'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', gap: `${props.height * 0.08}px`, padding: '4px' }">
        <div :style="{ width: '100%', height: `${props.height * 0.2}px`, borderRadius: '4px', background: 'var(--agd-fill)' }" />
        <div :style="{ width: '70%', height: `${Math.max(6, props.height * 0.1)}px`, borderRadius: '3px', background: 'var(--agd-fill)' }" />
        <div :style="{ width: '90%', height: `${Math.max(4, props.height * 0.06)}px`, borderRadius: '3px', background: 'var(--agd-fill)' }" />
        <div :style="{ width: '50%', height: `${Math.max(4, props.height * 0.06)}px`, borderRadius: '3px', background: 'var(--agd-fill)' }" />
      </div>
    </template>

    <!-- chip -->
    <template v-else-if="props.type === 'chip'">
      <div :style="{ height: '100%', display: 'flex', alignItems: 'center', gap: '6px' }">
        <div :style="{ height: '100%', flex: 1, borderRadius: `${props.height / 2}px`, border: '1px solid var(--agd-stroke)', background: 'var(--agd-fill)', display: 'flex', alignItems: 'center', padding: `0 ${props.height * 0.3}px`, gap: '4px' }">
          <div :style="barStyle('60%', 2, true)" />
          <div :style="{ width: `${Math.max(6, props.height * 0.3)}px`, height: `${Math.max(6, props.height * 0.3)}px`, borderRadius: '50%', border: '1px solid var(--agd-stroke)', flexShrink: 0, marginLeft: 'auto' }" />
        </div>
      </div>
    </template>

    <!-- icon -->
    <template v-else-if="props.type === 'icon'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <path :d="`M${props.width / 2} ${(props.height - Math.min(props.width, props.height)) / 2 + Math.min(props.width, props.height) * 0.1}l${Math.min(props.width, props.height) * 0.12} ${Math.min(props.width, props.height) * 0.25} ${Math.min(props.width, props.height) * 0.28} ${Math.min(props.width, props.height) * 0.04}-${Math.min(props.width, props.height) * 0.2} ${Math.min(props.width, props.height) * 0.2} ${Math.min(props.width, props.height) * 0.05} ${Math.min(props.width, props.height) * 0.28}-${Math.min(props.width, props.height) * 0.25}-${Math.min(props.width, props.height) * 0.12}-${Math.min(props.width, props.height) * 0.25} ${Math.min(props.width, props.height) * 0.12} ${Math.min(props.width, props.height) * 0.05}-${Math.min(props.width, props.height) * 0.28}-${Math.min(props.width, props.height) * 0.2}-${Math.min(props.width, props.height) * 0.2} ${Math.min(props.width, props.height) * 0.28}-${Math.min(props.width, props.height) * 0.04}z`" stroke="var(--agd-stroke)" stroke-width="1" fill="var(--agd-fill)" />
      </svg>
    </template>

    <!-- spinner -->
    <template v-else-if="props.type === 'spinner'">
      <svg width="100%" height="100%" :viewBox="`0 0 ${props.width} ${props.height}`" fill="none">
        <circle :cx="props.width / 2" :cy="props.height / 2" :r="Math.min(props.width, props.height) / 2 - 2" stroke="var(--agd-stroke)" stroke-width="1.5" opacity=".2" />
        <path :d="`M${props.width / 2} ${props.height / 2 - (Math.min(props.width, props.height) / 2 - 2)}a${Math.min(props.width, props.height) / 2 - 2} ${Math.min(props.width, props.height) / 2 - 2} 0 0 1 ${Math.min(props.width, props.height) / 2 - 2} ${Math.min(props.width, props.height) / 2 - 2}`" stroke="var(--agd-bar-strong)" stroke-width="1.5" stroke-linecap="round" />
      </svg>
    </template>

    <!-- feature -->
    <template v-else-if="props.type === 'feature'">
      <div :style="{ display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'space-around', padding: '8px' }">
        <div v-for="i in Math.max(1, Math.min(3, Math.floor(props.height / 80)))" :key="i" :style="{ display: 'flex', gap: `${props.width * 0.04}px`, alignItems: 'flex-start' }">
          <div :style="blockStyle(Math.min(36, props.height * 0.25, props.width * 0.12), Math.min(36, props.height * 0.25, props.width * 0.12), Math.min(36, props.height * 0.25, props.width * 0.12) * 0.25)" />
          <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }">
            <div :style="barStyle(`${40 + ((i * 13) % 20)}%`, 3, true)" />
            <div :style="barStyle(`${60 + ((i * 17) % 25)}%`, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- team -->
    <template v-else-if="props.type === 'team'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: `${props.height * 0.06}px`, padding: `${props.height * 0.06}px` }">
        <div :style="barStyle(props.width * 0.3, 4, true)" />
        <div :style="{ display: 'flex', gap: `${props.width * 0.06}px`, justifyContent: 'center', flex: 1, alignItems: 'center' }">
          <div v-for="i in Math.max(2, Math.min(4, Math.floor(props.width / 120)))" :key="i" :style="{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }">
            <div :style="circleStyle(Math.min(36, props.height * 0.25))" />
            <div :style="barStyle(props.width * 0.12, 3, true)" />
            <div :style="barStyle(props.width * 0.08, 2)" />
          </div>
        </div>
      </div>
    </template>

    <!-- login -->
    <template v-else-if="props.type === 'login'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: `${props.width * 0.06}px`, gap: `${props.height * 0.04}px` }">
        <div :style="barStyle(props.width * 0.5, Math.max(5, props.height * 0.04), true)" />
        <div :style="barStyle(props.width * 0.35, 2)" />
        <div :style="{ width: '100%', display: 'flex', flexDirection: 'column', gap: `${props.height * 0.03}px`, marginTop: `${props.height * 0.04}px` }">
          <div v-for="i in Math.max(2, Math.min(3, Math.floor(props.height / 80)))" :key="i" :style="{ display: 'flex', flexDirection: 'column', gap: '3px' }">
            <div :style="barStyle(Math.min(60, props.width * 0.2), 2)" />
            <div :style="blockStyle('100%', Math.min(32, props.height * 0.1), 4)" />
          </div>
        </div>
        <div :style="blockStyle('100%', Math.min(36, props.height * 0.12), 6, { marginTop: `${props.height * 0.03}px`, background: 'var(--agd-bar)' })" />
        <div :style="barStyle(props.width * 0.4, 2)" />
      </div>
    </template>

    <!-- contact -->
    <template v-else-if="props.type === 'contact'">
      <div :style="{ height: '100%', display: 'flex', flexDirection: 'column', padding: `${props.width * 0.04}px`, gap: `${props.height * 0.03}px` }">
        <div :style="barStyle(props.width * 0.4, 4, true)" />
        <div :style="barStyle(props.width * 0.6, 2)" />
        <div :style="{ display: 'flex', gap: '6px', marginTop: `${props.height * 0.03}px` }">
          <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }">
            <div :style="barStyle(50, 2)" />
            <div :style="blockStyle('100%', Math.min(28, props.height * 0.1), 4)" />
          </div>
          <div :style="{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }">
            <div :style="barStyle(40, 2)" />
            <div :style="blockStyle('100%', Math.min(28, props.height * 0.1), 4)" />
          </div>
        </div>
        <div :style="{ display: 'flex', flexDirection: 'column', gap: '3px' }">
          <div :style="barStyle(50, 2)" />
          <div :style="blockStyle('100%', Math.min(28, props.height * 0.1), 4)" />
        </div>
        <div :style="{ display: 'flex', flexDirection: 'column', gap: '3px', flex: 1 }">
          <div :style="barStyle(60, 2)" />
          <div :style="blockStyle('100%', '100%', 4)" />
        </div>
        <div :style="blockStyle(Math.min(120, props.width * 0.3), Math.min(30, props.height * 0.1), 6, { alignSelf: 'flex-end', background: 'var(--agd-bar)' })" />
      </div>
    </template>

    <!-- fallback -->
    <template v-else>
      <div :style="{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }">
        <span :style="{ fontSize: '10px', fontWeight: 600, color: 'var(--agd-text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.5 }">{{ props.type }}</span>
      </div>
    </template>
  </div>
</template>
