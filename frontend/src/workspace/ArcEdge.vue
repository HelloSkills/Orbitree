<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, type EdgeProps, type XYPosition } from '@vue-flow/core'
import type { ChainAnimation } from './useAppearance'

const props = defineProps<Pick<EdgeProps<{ direction: number }>, 'id' | 'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'data'> & {
  sourceOffset?: XYPosition
  targetOffset?: XYPosition
  animation: ChainAnimation
  duration: number
  unlinking?: boolean
}>()
const path = computed(() => {
  const sourceX = props.sourceX + (props.sourceOffset?.x ?? 0)
  const sourceY = props.sourceY + (props.sourceOffset?.y ?? 0)
  const targetX = props.targetX + (props.targetOffset?.x ?? 0)
  const targetY = props.targetY + (props.targetOffset?.y ?? 0)
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  const distance = Math.hypot(dx, dy)
  const bend = (props.data?.direction ?? 1) * 0.23 / (1 + distance / 370)
  const controlX = sourceX + dx * 0.52 - dy * bend
  const controlY = sourceY + dy * 0.52 + dx * bend
  return `M ${sourceX} ${sourceY} Q ${controlX} ${controlY} ${targetX} ${targetY}`
})
const energyGradient = computed(() => {
  const dx = props.targetX + (props.targetOffset?.x ?? 0) - props.sourceX - (props.sourceOffset?.x ?? 0)
  const dy = props.targetY + (props.targetOffset?.y ?? 0) - props.sourceY - (props.sourceOffset?.y ?? 0)
  const sourceX = props.sourceX + (props.sourceOffset?.x ?? 0)
  const sourceY = props.sourceY + (props.sourceOffset?.y ?? 0)
  return { x1: sourceX - dx, y1: sourceY - dy, x2: sourceX + 2 * dx, y2: sourceY + 2 * dy, dx, dy }
})
const gradientId = computed(() => `chain-energy-${props.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`)
</script>

<template>
  <g class="chain-edge-content">
  <defs v-if="animation === 'pulse'">
    <linearGradient :id="gradientId" gradientUnits="userSpaceOnUse"
      :x1="energyGradient.x1" :y1="energyGradient.y1" :x2="energyGradient.x2" :y2="energyGradient.y2">
      <stop offset="0%" stop-color="var(--edge)" stop-opacity=".42" />
      <stop offset="24%" stop-color="var(--edge)" stop-opacity=".48" />
      <stop offset="30%" stop-color="var(--secondary)" stop-opacity=".66" />
      <stop offset="33.33%" stop-color="white" stop-opacity=".95" />
      <stop offset="37%" stop-color="var(--accent)" stop-opacity=".72" />
      <stop offset="43%" stop-color="var(--edge)" stop-opacity=".46" />
      <stop offset="100%" stop-color="var(--edge)" stop-opacity=".42" />
      <animateTransform attributeName="gradientTransform" type="translate" from="0 0"
        :to="`${energyGradient.dx} ${energyGradient.dy}`" :dur="`${duration}s`" repeatCount="indefinite" />
    </linearGradient>
  </defs>
  <BaseEdge :id="id" :path="path" :interaction-width="20" :class="['chain-edge-base', { 'chain-edge-unlinking': unlinking }]" />
  <BaseEdge v-if="animation === 'pulse'" :id="`${id}-energy`" :path="path" :interaction-width="0"
    :style="{ stroke: `url(#${gradientId})` }" :class="['chain-edge-energy', { 'chain-edge-unlinking': unlinking }]" />
  </g>
</template>
