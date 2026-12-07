<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { orbitPath } from './orbit'

const emit = defineEmits<{ formation: [value: number] }>()
const path = ref<SVGPathElement>()
const particles = ref<Array<{ x: number; y: number; dx: number; dy: number; size: number; delay: number; brightness: number }>>([])
const scatter = ref(0)
const visibility = ref(0)
const phase = ref(0)
function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
let frame = 0
let finish: (() => void) | undefined

function play(direction: 'assemble' | 'disperse', duration: number) {
  cancelAnimationFrame(frame)
  finish?.()
  const start = scatter.value
  const end = direction === 'assemble' ? 0 : 1
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const began = performance.now()
  return new Promise<void>(resolve => {
    finish = resolve
    const tick = (now: number) => {
      const t = reduced ? 1 : Math.min(1, (now - began) / duration)
      phase.value = t
      // Match the gentle acceleration and deceleration of the planet transfer.
      const eased = t * t * t * (t * (t * 6 - 15) + 10)
      scatter.value = start + (end - start) * eased
      const tail = Math.max(0, Math.min(1, (t - 0.65) / 0.35))
      const fade = 1 - tail * tail * (3 - 2 * tail)
      visibility.value = reduced ? 0 : direction === 'disperse' ? 0.5 * smooth(scatter.value / 0.45) * fade : Math.sin(Math.PI * scatter.value) * 0.475
      emit('formation', 1 - scatter.value)
      if (t < 1) frame = requestAnimationFrame(tick)
      else { visibility.value = 0; finish = undefined; resolve() }
    }
    tick(began)
  })
}
function releaseFrame(progress: number, time: number) {
  cancelAnimationFrame(frame)
  finish?.()
  finish = undefined
  // The planet transfer owns the clock and easing; dust cannot run ahead of it.
  scatter.value = progress
  phase.value = time
  const tail = Math.max(0, Math.min(1, (time - 0.65) / 0.35))
  // Reveal the dust as it moves away from the arc, rather than lighting the whole arc at once.
  visibility.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.5 * smooth(progress / 0.45) * (1 - tail * tail * (3 - 2 * tail))
  emit('formation', 1 - progress)
}
function assemble() {
  scatter.value = 1
  emit('formation', 0)
  return play('assemble', 1500)
}
defineExpose({ releaseFrame, assemble })

onMounted(() => {
  const sampler = path.value!
  const length = sampler.getTotalLength()
  particles.value = Array.from({ length: 64 }, (_, index) => {
    const point = sampler.getPointAtLength(length * (index + 0.5 + 0.35 * Math.sin(index * 2.39)) / 64)
    return { x: point.x, y: point.y, dx: 16 + index * 19 % 62, dy: Math.sin(index * 2.7) * 28,
      size: 0.8 + index % 3 * 0.5, delay: (index * 17 % 11) / 140, brightness: 0.55 + (index * 13 % 9) / 20 }
  })
})
onBeforeUnmount(() => { cancelAnimationFrame(frame); finish?.(); finish = undefined })
</script>

<template>
  <svg class="orbit-dust" viewBox="0 0 210 700" aria-hidden="true">
    <path ref="path" :d="orbitPath" fill="none" visibility="hidden" />
    <g :opacity="visibility">
      <circle v-for="(particle, index) in particles" :key="index"
        :cx="particle.x + particle.dx * scatter" :cy="particle.y + particle.dy * scatter"
        :r="particle.size * (1 - scatter * 0.4)"
        :opacity="particle.brightness * smooth((phase - particle.delay) / 0.16)" />
    </g>
  </svg>
</template>

<style scoped>
.orbit-dust { position: absolute; inset: 0; z-index: 0; width: 210px; height: 700px; pointer-events: none; overflow: visible; }
.orbit-dust circle { fill: var(--accent); filter: drop-shadow(0 0 2px var(--accent)); }
</style>
