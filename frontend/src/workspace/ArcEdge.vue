<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, type EdgeProps, type XYPosition } from '@vue-flow/core'

const props = defineProps<Pick<EdgeProps<{ direction: number }>, 'id' | 'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'data'> & {
  sourceOffset?: XYPosition
  targetOffset?: XYPosition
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
</script>

<template>
  <BaseEdge :id="id" :path="path" />
</template>
