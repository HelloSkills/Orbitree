import { computed, onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import { gsap } from 'gsap'
import type { GraphBox } from './graphCollision'

const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
const absorptionStart = 4
const absorptionDuration = 1.45
const absorptionTime = absorptionStart + absorptionDuration

export function useBlackHole(
  enabled: Readonly<Ref<boolean>>,
  project: (screen: XYPosition) => XYPosition,
  onActivate: () => void,
  onAbsorbed: () => void,
) {
  const center = shallowRef<{ screen: XYPosition; world: XYPosition }>()
  const elapsed = ref(0)
  const visibility = ref(0)
  const pull = computed(() => smooth(elapsed.value / 0.8) * visibility.value)
  const absorption = computed(() => smooth((elapsed.value - absorptionStart) / absorptionDuration) * visibility.value)
  const active = computed(() => center.value !== undefined)
  let holding = false
  let tween: gsap.core.Tween | undefined
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  function release() {
    if (!holding) return
    holding = false
    tween?.kill()
    const fade = { value: visibility.value }
    tween = gsap.to(fade, {
      value: 0, duration: 0.95, ease: 'sine.inOut',
      onUpdate: () => { visibility.value = fade.value },
      onComplete: () => { center.value = undefined },
    })
  }

  function press(event: PointerEvent, surface: HTMLElement) {
    if (!enabled.value || event.pointerType !== 'mouse' || event.button !== 1 || holding) return
    event.preventDefault()
    event.stopPropagation()
    if (active.value) return
    onActivate()
    const bounds = surface.getBoundingClientRect()
    const screen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    center.value = { screen, world: project({ x: event.clientX, y: event.clientY }) }
    holding = true
    elapsed.value = 0
    visibility.value = 1
    const clock = { seconds: 0 }
    tween = gsap.to(clock, {
      seconds: absorptionTime, duration: absorptionTime, ease: 'none',
      onUpdate: () => { elapsed.value = clock.seconds },
      onComplete: () => { if (holding) onAbsorbed() },
    })
  }

  function handleMouseup(event: MouseEvent) {
    if (event.button === 1) release()
  }

  function handleMousemove(event: MouseEvent) {
    if (holding && !(event.buttons & 4)) release()
  }

  function blockAuxClick(event: MouseEvent) {
    if (enabled.value && event.button === 1) event.preventDefault()
  }

  function offset(box: GraphBox, index: number, count: number, zoom: number): XYPosition | undefined {
    const world = center.value?.world
    if (!world || !pull.value) return
    const dx = box.x + box.width / 2 - world.x
    const dy = box.y + box.height / 2 - world.y
    const entry = smooth(elapsed.value / 1.28)
    const sink = smooth((elapsed.value - absorptionStart) / absorptionDuration)
    const startAngle = Math.atan2(dy, dx)
    const orbitAngle = index * 2 * Math.PI / Math.max(1, count) - Math.PI / 2
    const delta = Math.atan2(Math.sin(orbitAngle - startAngle), Math.cos(orbitAngle - startAngle))
    const turn = reducedMotion.matches ? 0 : elapsed.value * 0.86 + sink * 1.7
    const angle = startAngle + (delta + turn) * entry
    const orbitRadius = (112 + (index % 3) * 13) / Math.max(0.02, zoom)
    const radius = (Math.hypot(dx, dy) * (1 - entry) + orbitRadius * entry) * (1 - sink)
    return {
      x: (Math.cos(angle) * radius - dx) * visibility.value,
      y: (Math.sin(angle) * radius - dy) * visibility.value,
    }
  }

  watch(enabled, value => { if (!value) release() })
  onMounted(() => {
    window.addEventListener('mouseup', handleMouseup, true)
    window.addEventListener('mousemove', handleMousemove, true)
    window.addEventListener('blur', release)
    window.addEventListener('pointercancel', release)
  })
  onUnmounted(() => {
    tween?.kill()
    window.removeEventListener('mouseup', handleMouseup, true)
    window.removeEventListener('mousemove', handleMousemove, true)
    window.removeEventListener('blur', release)
    window.removeEventListener('pointercancel', release)
  })

  return { center, pull, absorption, active, press, blockAuxClick, offset }
}
