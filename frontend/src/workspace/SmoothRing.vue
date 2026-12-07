<script setup lang="ts">
import { computed } from 'vue'
const props = withDefaults(defineProps<{ diameter?: number; thickness?: number }>(), { diameter: 28, thickness: 1 })
const stroke = computed(() => props.thickness * 100 / props.diameter)
</script>

<template>
  <svg class="smooth-ring" viewBox="0 0 100 100" aria-hidden="true" style="left: 0; top: 0; width: 100%; height: 100%">
    <circle cx="50" cy="50" :r="50 - stroke / 2" :stroke-width="stroke" />
  </svg>
</template>

<style scoped>
.smooth-ring { position: absolute; display: block; pointer-events: none; overflow: visible; }
.smooth-ring circle { fill: none; stroke: var(--ring-color, var(--success)); shape-rendering: geometricPrecision; transition: stroke 200ms ease; }
</style>
