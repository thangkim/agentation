<script setup lang="ts">
/**
 * Markers layer — renders normal-flow and fixed annotation markers in two
 * stacked layers. Extracted from Agentation.vue for separation of concerns;
 * behavior and DOM structure are unchanged.
 */
import type { CSSProperties } from 'vue'
import type { Annotation } from '../../types'
import AnnotationMarker from '../AnnotationMarker.vue'

type MarkerClickBehavior = 'edit' | 'delete'

interface Props {
  markersVisible: boolean
  visibleAnnotations: Annotation[]
  exitingAnnotations: Annotation[]
  markersExiting: boolean
  isClearing: boolean
  animatedMarkers: Set<string>
  hoveredMarkerId: string | null
  deletingMarkerId: string | null
  isEditingAny: boolean
  renumberFrom: number | null
  markerClickBehavior: MarkerClickBehavior
  markerTooltipStyle: (annotation: Annotation) => CSSProperties
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'hover-enter': [annotation: Annotation | null]
  'hover-leave': []
  'marker-click': [annotation: Annotation]
}>()

function visibleIndex(id: string) {
  return props.visibleAnnotations.findIndex(a => a.id === id)
}
</script>

<template>
  <!-- Normal-flow markers -->
  <div class="markers-layer" data-feedback-toolbar>
    <template v-if="markersVisible">
      <AnnotationMarker
        v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => !a.isFixed)"
        :key="annotation.id"
        variant="marker"
        :annotation="annotation"
        :global-index="visibleIndex(annotation.id)"
        :layer-index="layerIdx"
        :layer-size="visibleAnnotations.filter(a => !a.isFixed).length"
        :is-exiting="markersExiting"
        :is-clearing="isClearing"
        :is-animated="animatedMarkers.has(annotation.id)"
        :is-hovered="!markersExiting && hoveredMarkerId === annotation.id"
        :is-deleting="deletingMarkerId === annotation.id"
        :is-editing-any="isEditingAny"
        :renumber-from="renumberFrom"
        :marker-click-behavior="markerClickBehavior"
        :tooltip-style="markerTooltipStyle(annotation)"
        @hover-enter="(a: Annotation | null) => emit('hover-enter', a)"
        @hover-leave="emit('hover-leave')"
        @marker-click="(a: Annotation) => emit('marker-click', a)"
      />
      <AnnotationMarker
        v-for="annotation in exitingAnnotations.filter(a => !a.isFixed)"
        :key="`exit-${annotation.id}`"
        variant="exiting"
        :annotation="annotation"
        :is-multi="annotation.isMultiSelect"
      />
    </template>
  </div>

  <!-- Fixed markers -->
  <div class="fixed-markers-layer" data-feedback-toolbar>
    <template v-if="markersVisible">
      <AnnotationMarker
        v-for="(annotation, layerIdx) in visibleAnnotations.filter(a => a.isFixed)"
        :key="annotation.id"
        variant="marker"
        :annotation="annotation"
        :global-index="visibleIndex(annotation.id)"
        :layer-index="layerIdx"
        :layer-size="visibleAnnotations.filter(a => a.isFixed).length"
        :is-exiting="markersExiting"
        :is-clearing="isClearing"
        :is-animated="animatedMarkers.has(annotation.id)"
        :is-hovered="!markersExiting && hoveredMarkerId === annotation.id"
        :is-deleting="deletingMarkerId === annotation.id"
        :is-editing-any="isEditingAny"
        :renumber-from="renumberFrom"
        :marker-click-behavior="markerClickBehavior"
        :tooltip-style="markerTooltipStyle(annotation)"
        @hover-enter="(a: Annotation | null) => emit('hover-enter', a)"
        @hover-leave="emit('hover-leave')"
        @marker-click="(a: Annotation) => emit('marker-click', a)"
      />
      <AnnotationMarker
        v-for="annotation in exitingAnnotations.filter(a => a.isFixed)"
        :key="`exit-fixed-${annotation.id}`"
        variant="exiting"
        :annotation="annotation"
        :fixed="true"
        :is-multi="annotation.isMultiSelect"
      />
    </template>
  </div>
</template>

<style scoped>
/* Protect stroke-based icons from host page svg { fill: currentColor } rules */
.markers-layer svg[fill="none"],
.fixed-markers-layer svg[fill="none"] {
  fill: none !important;
}

.markers-layer svg[fill="none"] :not([fill]),
.fixed-markers-layer svg[fill="none"] :not([fill]) {
  fill: none !important;
}

.markers-layer {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 0;
  z-index: 99998;
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}

.fixed-markers-layer {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 99998;
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}
</style>
