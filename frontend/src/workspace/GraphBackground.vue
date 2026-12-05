<script setup lang="ts">
import { computed } from 'vue'
import { useVueFlow, type ViewportTransform } from '@vue-flow/core'
import type { AppearanceBackground } from './useAppearance'

const props = defineProps<{ background: AppearanceBackground; gridColor: string }>()
const { id, viewport, dimensions } = useVueFlow('orbitree-workspace')
const patternId = `pattern-${id}`
const gap = computed(() => 24 * viewport.value.zoom)
const margin = computed(() => props.background === 'plain' ? Math.ceil(gap.value) :
  Math.min(96, Math.ceil(Math.min(dimensions.value.width, dimensions.value.height) / 8)))

// Keep a small border painted so ordinary camera movement only translates the layer.
const origin = computed<ViewportTransform>(previous => {
  const { x, y, zoom } = viewport.value
  if (previous && zoom === previous.zoom && (props.background === 'plain' ||
    (Math.abs(x - previous.x) <= margin.value && Math.abs(y - previous.y) <= margin.value))) return previous
  return { x, y, zoom }
})
const translation = computed(() => {
  const dx = viewport.value.x - origin.value.x
  const dy = viewport.value.y - origin.value.y
  // The dot grid can wrap by whole tiles indefinitely, including when moving left or up.
  return props.background === 'plain' ? `translate3d(${dx % gap.value}px, ${dy % gap.value}px, 0)` :
    `translate3d(${dx}px, ${dy}px, 0)`
})
const spaceStyle = computed(() => {
  const { x, y, zoom } = origin.value
  // Below the former camera minimum, shrinking the repeating raster makes
  // subpixel stars alias into a regular pattern. Keep its density bounded.
  const starZoom = Math.max(0.45, zoom)
  // Fixed world dimensions: camera zoom scales the entire glow consistently.
  // Viewport-dependent caps would change its shape and shift its bright center.
  const nebulaWidth = 8000 * zoom
  const nebulaHeight = 5750 * zoom
  return {
    backgroundPosition: `${margin.value + x}px ${margin.value + y}px, ${margin.value + x - nebulaWidth / 2}px ${margin.value + y - nebulaHeight / 2}px`,
    backgroundSize: `${1600 * starZoom}px ${960 * starZoom}px, ${nebulaWidth}px ${nebulaHeight}px`,
  }
})
</script>

<template>
  <div class="graph-background" aria-hidden="true" :style="{ inset: `-${margin}px`, transform: translation }">
    <div v-if="background === 'space'" class="graph-starfield" :style="spaceStyle" />
    <svg v-else width="100%" height="100%">
      <pattern :id="patternId" patternUnits="userSpaceOnUse" :width="gap" :height="gap"
        :x="(margin + origin.x) % gap" :y="(margin + origin.y) % gap"
        :patternTransform="`translate(-${1 + gap / 2},-${1 + gap / 2})`">
        <circle :cx="origin.zoom / 2" :cy="origin.zoom / 2" :r="origin.zoom / 2" :fill="gridColor" />
      </pattern>
      <rect width="100%" height="100%" :fill="`url(#${patternId})`" />
    </svg>
  </div>
</template>
