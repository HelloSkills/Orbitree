<script setup lang="ts">
import { nextTick, ref } from 'vue'
import OrbitDock from './OrbitDock.vue'
import { orbitCapacity, type OrbitItem } from './orbit'

const props = defineProps<{ left: boolean; right: boolean; items: (OrbitItem | null)[]; graphDragging: boolean; graphDragId?: string; breathing: boolean; focusedTopicId?: string | null; returningTopicId?: string | null; flightVisuals?: Record<string, { dockOpacity: number }>; transferIds?: string[]; transferBusy?: boolean; swapIds?: string[]; addPulse?: { id: string; key: number } | null }>()
const emit = defineEmits<{
  select: [id: string]; drop: [id: string, slot: number | null, point: { x: number; y: number }]
  addNote: [id: string, event: MouseEvent]; remove: [id: string]
  formation: [side: 'left' | 'right', progress: number]
}>()
const leftDock = ref<InstanceType<typeof OrbitDock>>()
const rightDock = ref<InstanceType<typeof OrbitDock>>()
const orbitDrag = ref<{ id: string; side: 'left' | 'right' }>()
function moveOrbitDrag(id: string, point: { x: number; y: number }, side: 'left' | 'right') {
  orbitDrag.value = { id, side }
  // Measure the rendered ghost at its new pointer position, not the pin left
  // behind in its original slot.
  void nextTick(() => { if (orbitDrag.value?.id === id) hitTest(point.x, point.y) })
}
function endOrbitDrag() { orbitDrag.value = undefined; clearHover() }
function hitTest(x: number, y: number, id?: string) {
  const left = leftDock.value?.hitTest(x, y, id)
  const right = rightDock.value?.hitTest(x, y, id)
  return left != null ? left : right != null ? right + orbitCapacity : null
}
function clearHover() { leftDock.value?.clearHover(); rightDock.value?.clearHover() }
function dock(slot: number) { return slot < orbitCapacity ? leftDock.value : rightDock.value }
function getAnchorCenter(slot: number) { return dock(slot)?.getAnchorCenter(slot % orbitCapacity) }
function getAnchorSize(slot: number) { return dock(slot)?.getAnchorSize(slot % orbitCapacity) }
function getOrbitPoint(slot: number) { return dock(slot)?.getOrbitPoint(slot % orbitCapacity) }
function releaseFrame(progress: number, time: number, side?: 'left' | 'right') {
  if (side !== 'right') leftDock.value?.releaseFrame(progress, time)
  if (side !== 'left') rightDock.value?.releaseFrame(progress, time)
}
async function assemble(side?: 'left' | 'right') {
  await Promise.all([side !== 'right' ? leftDock.value?.assemble() : undefined, side !== 'left' ? rightDock.value?.assemble() : undefined])
}
function drop(id: string, slot: number | null, point: { x: number; y: number }, offset: number) {
  if (slot != null && (slot < 0 || slot >= orbitCapacity)) return
  const target = slot == null ? hitTest(point.x, point.y) : slot + offset
  emit('drop', id, target, point)
}
defineExpose({ hitTest, clearHover, getAnchorCenter, getAnchorSize, getOrbitPoint, releaseFrame, assemble })
</script>

<template>
  <OrbitDock v-if="left" ref="leftDock" v-bind="props" :items="items.slice(0, orbitCapacity)" side="left"
    :incoming-drag-id="orbitDrag?.side === 'right' ? orbitDrag.id : undefined"
    @drag-move="(id, point) => moveOrbitDrag(id, point, 'left')" @drag-end="endOrbitDrag"
    @formation="(side, progress) => emit('formation', side, progress)"
    @select="emit('select', $event)" @remove="emit('remove', $event)" @add-note="(id, event) => emit('addNote', id, event)"
    @drop="(id, slot, point) => drop(id, slot, point, 0)" />
  <OrbitDock v-if="right" ref="rightDock" v-bind="props" :items="items.slice(orbitCapacity)" side="right" :slot-offset="orbitCapacity"
    :incoming-drag-id="orbitDrag?.side === 'left' ? orbitDrag.id : undefined"
    @drag-move="(id, point) => moveOrbitDrag(id, point, 'right')" @drag-end="endOrbitDrag"
    @formation="(side, progress) => emit('formation', side, progress)"
    @select="emit('select', $event)" @remove="emit('remove', $event)" @add-note="(id, event) => emit('addNote', id, event)"
    @drop="(id, slot, point) => drop(id, slot, point, orbitCapacity)" />
</template>
