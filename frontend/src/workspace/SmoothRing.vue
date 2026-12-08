<script setup lang="ts">
const props = withDefaults(defineProps<{ diameter?: number; thickness?: number }>(), { diameter: 28, thickness: 1 })
</script>

<template>
  <svg class="smooth-ring" :viewBox="`-2 -2 ${diameter + 4} ${diameter + 4}`" aria-hidden="true" :style="{ left: '-2px', top: '-2px', width: 'calc(100% + 4px)', height: 'calc(100% + 4px)' }">
    <circle :cx="diameter / 2" :cy="diameter / 2" :r="(diameter - thickness) / 2" :stroke-width="props.thickness" vector-effect="non-scaling-stroke" />
  </svg>
</template>

<style scoped>
.smooth-ring { position: absolute; display: block; pointer-events: none; overflow: visible; }
.smooth-ring circle { fill: none; stroke: var(--ring-color, var(--success)); shape-rendering: geometricPrecision; transition: stroke 200ms ease; }
</style>
