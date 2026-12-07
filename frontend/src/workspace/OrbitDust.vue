<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { orbitPath } from './orbit'

const props = defineProps<{ attraction?: { sourceX: number; sourceY: number; targetX: number; targetY: number; radius: number; color: string } | null }>()
const emit = defineEmits<{ formation: [value: number] }>()
const path = ref<SVGPathElement>()
const particles = ref<Array<{ x: number; y: number; dx: number; dy: number; size: number; delay: number; brightness: number }>>([])
const scatter = ref(0)
const visibility = ref(0)
const phase = ref(0)
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const fieldViewBox = ref(`0 0 ${window.innerWidth} ${window.innerHeight}`)
const fieldRings = ref<string[]>([])
const streamCurves = ref<string[]>([])
const fieldDots = ref<Array<{ x: number; y: number; opacity: number; size: number }>>([])
function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
let frame = 0
let finish: (() => void) | undefined
let attractionFrame = 0

function updateAttraction(now: number) {
  if (!props.attraction || reducedMotion.matches) return
  const { sourceX, sourceY, targetX, targetY, radius } = props.attraction
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  const distance = Math.max(1, Math.hypot(dx, dy))
  const ux = dx / distance; const uy = dy / distance
  const angle = Math.atan2(dy, dx)
  // Draw broad gravitational lensing rings around the dragged planet. Their
  // near side stretches toward the orbit slot while the far side is pinched.
  fieldRings.value = [1.2, 1.68, 2.2].map((scale, ringIndex) => {
    const base = radius * scale
    const points = Array.from({ length: 73 }, (_, i) => {
      const theta = i / 72 * Math.PI * 2
      const facing = Math.max(0, Math.cos(theta - angle))
      const pull = Math.min(base * 1.45, distance * 0.2) * facing ** (ringIndex === 0 ? 2.4 : 1.8)
      const r = base + pull
      const x = sourceX + Math.cos(theta) * r + ux * pull * 0.24
      const y = sourceY + Math.sin(theta) * r + uy * pull * 0.24
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    return `${points.join(' ')} Z`
  })
  const c1x = sourceX + dx * 0.32 - uy * Math.min(100, radius * 1.5)
  const c1y = sourceY + dy * 0.32 + ux * Math.min(100, radius * 1.5)
  const c2x = targetX - dx * 0.24 + uy * Math.min(45, radius * 0.7)
  const c2y = targetY - dy * 0.24 - ux * Math.min(45, radius * 0.7)
  // Several narrow streamlines emerge around the planet, curl, then converge
  // into the lit anchor like matter falling into a black hole.
  const lanes = [-0.82, -0.5, -0.18, 0.18, 0.5, 0.82]
  streamCurves.value = lanes.map(lane => {
    const startAngle = angle + lane * 0.95
    const startRadius = radius * (1.12 + Math.abs(lane) * 0.42)
    const sx = sourceX + Math.cos(startAngle) * startRadius
    const sy = sourceY + Math.sin(startAngle) * startRadius
    const offset = lane * Math.min(radius * 1.6, distance * 0.14)
    return `M${sx.toFixed(1)},${sy.toFixed(1)} C${(c1x - uy * offset).toFixed(1)},${(c1y + ux * offset).toFixed(1)} ${(c2x - uy * offset * 0.32).toFixed(1)},${(c2y + ux * offset * 0.32).toFixed(1)} ${targetX.toFixed(1)},${targetY.toFixed(1)}`
  })
  const pointOnLane = (lane: number, t: number) => {
    const startAngle = angle + lane * 0.95
    const startRadius = radius * (1.12 + Math.abs(lane) * 0.42)
    const p0 = { x: sourceX + Math.cos(startAngle) * startRadius, y: sourceY + Math.sin(startAngle) * startRadius }
    const offset = lane * Math.min(radius * 1.6, distance * 0.14)
    const p1 = { x: c1x - uy * offset, y: c1y + ux * offset }
    const p2 = { x: c2x - uy * offset * 0.32, y: c2y + ux * offset * 0.32 }
    const inv = 1 - t
    return { x: inv ** 3 * p0.x + 3 * inv ** 2 * t * p1.x + 3 * inv * t ** 2 * p2.x + t ** 3 * targetX,
      y: inv ** 3 * p0.y + 3 * inv ** 2 * t * p1.y + 3 * inv * t ** 2 * p2.y + t ** 3 * targetY }
  }
  // Staggered particles orbit the source and stream continuously into the slot.
  fieldDots.value = Array.from({ length: 18 }, (_, i) => {
    const lane = lanes[i % lanes.length]
    const progress = ((now / 1550 + Math.floor(i / lanes.length) / 3) % 1)
    const point = pointOnLane(lane, progress)
    const fade = Math.min(1, progress * 4, (1 - progress) * 4)
    return { x: point.x, y: point.y, opacity: fade * (0.62 + 0.26 * Math.sin(i * 2.1)), size: 1.5 + (i % 3) * 0.55 }
  })
  attractionFrame = requestAnimationFrame(updateAttraction)
}

function syncAttraction() {
  cancelAnimationFrame(attractionFrame)
  fieldDots.value = []
  fieldRings.value = []
  streamCurves.value = []
  if (props.attraction && !reducedMotion.matches) attractionFrame = requestAnimationFrame(updateAttraction)
  else if (props.attraction) {
    fieldDots.value = [{ x: props.attraction.sourceX, y: props.attraction.sourceY, opacity: 0.55, size: 2 }]
  }
}
watch(() => props.attraction, syncAttraction, { deep: true, flush: 'post' })
function resizeField() { fieldViewBox.value = `0 0 ${window.innerWidth} ${window.innerHeight}` }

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
  syncAttraction()
  window.addEventListener('resize', resizeField)
})
onBeforeUnmount(() => { cancelAnimationFrame(frame); cancelAnimationFrame(attractionFrame); window.removeEventListener('resize', resizeField); finish?.(); finish = undefined })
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
  <Teleport to="body">
    <svg v-if="attraction" class="attraction-overlay" :viewBox="fieldViewBox" :style="{ color: attraction.color }" preserveAspectRatio="none" aria-hidden="true">
      <g class="attraction-rings">
        <path v-for="(ring, index) in fieldRings" :key="index" :d="ring" :style="{ '--ring-index': index }" />
      </g>
      <g class="attraction-streams">
        <path v-for="(curve, index) in streamCurves" :key="index" :d="curve" :style="{ '--stream-index': index }" />
      </g>
      <circle v-for="(dot, index) in fieldDots" :key="`p${index}`" :cx="dot.x" :cy="dot.y" :r="dot.size" :opacity="dot.opacity" class="attraction-pebble" />
      <circle :cx="attraction.sourceX" :cy="attraction.sourceY" :r="attraction.radius * 2.2" class="attraction-aura" />
    </svg>
  </Teleport>
</template>

<style scoped>
.orbit-dust { position: absolute; inset: 0; z-index: 0; width: 210px; height: 700px; pointer-events: none; overflow: visible; }
.orbit-dust circle { fill: var(--accent); filter: drop-shadow(0 0 2px var(--accent)); }
.attraction-overlay { position: fixed; inset: 0; z-index: 12; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; }
.attraction-rings path { fill: none; stroke: currentColor; stroke-width: 1; opacity: calc(.10 - var(--ring-index) * .018); stroke-dasharray: 1 7; }
.attraction-streams path { fill: none; stroke: currentColor; stroke-width: 1; stroke-linecap: round; stroke-dasharray: 2 10; opacity: .28; animation: attraction-flow 1.5s linear infinite; animation-delay: calc(var(--stream-index) * -120ms); }
.attraction-pebble { fill: currentColor; filter: drop-shadow(0 0 4px currentColor); }
.attraction-aura { fill: none; stroke: currentColor; stroke-width: 1; opacity: .12; }
@keyframes attraction-flow { to { stroke-dashoffset: -24; } }
@media (prefers-reduced-motion: reduce) { .attraction-streams path { animation: none; } }
</style>
