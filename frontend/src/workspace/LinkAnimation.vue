<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { linkAnimationRate, linkPaintBounds, paintLinkAnimation, type LinkAnimationKind } from './linkAnimation'

const props = withDefaults(defineProps<{
  animation: LinkAnimationKind; speed: number; active?: boolean; miniature?: boolean
  from?: { x: number; y: number }; to?: { x: number; y: number }; targeted?: boolean; colorKey?: string
}>(), { active: true, miniature: false })
const canvas = ref<HTMLCanvasElement>()
let observer: ResizeObserver | undefined
let intersection: IntersectionObserver | undefined
let preference: MediaQueryList | undefined
let frame = 0, previous = 0, time = 0, width = 0, height = 0, density = 1
let motionTime = 0
const motionSeed = Math.random() * Math.PI * 2
let color = '#b8a5fc', visible = true
let dirty: ReturnType<typeof linkPaintBounds> | undefined
let context: CanvasRenderingContext2D | null = null
function paint() {
  const ctx = context
  if (!ctx || !width || !height) return
  ctx.setTransform(density, 0, 0, density, 0, 0)
  if (dirty) ctx.clearRect(dirty.x, dirty.y, dirty.width, dirty.height)
  const from = props.from ?? { x: 5, y: height * .65 }
  const to = props.to ?? { x: width - 5, y: height * .3 }
  const motion = { time: motionTime, seed: motionSeed, strength: props.miniature ? .35 : 1 }
  dirty = linkPaintBounds(from, to, motion)
  paintLinkAnimation(ctx, from, to, props.animation, time, color, props.miniature, motion)
}
function colors() {
  if (!canvas.value) return
  const style = getComputedStyle(canvas.value)
  // Resolve color-mix/light-dark and theme variables through a CSS colour property.
  color = style.color
}
function tick(now: number) {
  frame = 0
  if (!props.active || !visible || document.hidden || preference?.matches) return
  const elapsed = Math.min(.1, (now - previous) / 1000)
  time += elapsed * linkAnimationRate(props.speed)
  motionTime += elapsed
  previous = now; paint()
  frame = requestAnimationFrame(tick)
}
function schedule() {
  cancelAnimationFrame(frame); frame = 0; colors(); paint()
  if (props.active && visible && !document.hidden && !preference?.matches) { previous = performance.now(); frame = requestAnimationFrame(tick) }
}
function resize() {
  if (!canvas.value) return
  const box = canvas.value.getBoundingClientRect()
  width = box.width; height = box.height; density = Math.min(window.devicePixelRatio || 1, 2)
  canvas.value.width = Math.max(1, Math.round(width * density)); canvas.value.height = Math.max(1, Math.round(height * density))
  dirty = undefined
  schedule()
}
function requestPaint() {
  // Pointer events only update coordinates; the existing animation frame paints
  // the latest position once, rather than painting twice per display refresh.
  if (frame) return
  frame = requestAnimationFrame(() => { frame = 0; paint() })
}
watch(() => [props.from?.x, props.from?.y, props.to?.x, props.to?.y], requestPaint, { flush: 'post' })
watch(() => [props.animation, props.active, props.colorKey, props.targeted], schedule, { flush: 'post' })
onMounted(() => {
  context = canvas.value!.getContext('2d')
  preference = matchMedia('(prefers-reduced-motion: reduce)'); preference.addEventListener('change', schedule)
  observer = new ResizeObserver(resize); observer.observe(canvas.value!)
  intersection = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; schedule() }); intersection.observe(canvas.value!)
  document.addEventListener('visibilitychange', schedule); resize()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame); observer?.disconnect(); intersection?.disconnect()
  preference?.removeEventListener('change', schedule); document.removeEventListener('visibilitychange', schedule)
})
</script>

<template><canvas ref="canvas" :style="{ color: targeted ? 'var(--graph-success, var(--success))' : 'var(--graph-accent, var(--accent))' }" class="link-animation-canvas" aria-hidden="true" /></template>

<style scoped>
.link-animation-canvas { display: block; width: 100%; height: 100%; color: var(--accent); pointer-events: none; }
</style>
