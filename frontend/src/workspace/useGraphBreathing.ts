import { onMounted, onUnmounted, shallowRef, watch, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import { separateGraphBoxes, type GraphBox } from './graphCollision'

const baseAmplitude = 1.7
const breathingClearance = 18
type BreathingBox = GraphBox & { breathing?: boolean }

export function useGraphBreathing(
  enabled: Readonly<Ref<boolean>>,
  strength: Readonly<Ref<number>>,
  paused: Readonly<Ref<boolean>>,
  getBoxes: () => BreathingBox[],
) {
  const motion = shallowRef({ time: 0, amplitude: 0, variation: 0 })
  const offsets = shallowRef(new Map<string, XYPosition>())
  let request = 0
  let previous = 0
  let preference: MediaQueryList | undefined

  function target() {
    return enabled.value && !paused.value && !preference?.matches ? 1 : 0
  }

  function schedule() {
    if (preference && !request && (target() || motion.value.amplitude)) {
      previous = performance.now()
      request = requestAnimationFrame(tick)
    }
  }

  function tick(now: number) {
    request = 0
    const elapsed = Math.min(Math.max(now - previous, 0), 45)
    previous = now
    const current = motion.value
    const fraction = strength.value / 100
    const goal = target() * (baseAmplitude + 27 * fraction ** 1.45)
    const blend = 1 - Math.exp(-elapsed / 155)
    const next = current.amplitude + (goal - current.amplitude) * blend
    const amplitude = !goal && next < 0.035 ? 0 : next
    motion.value = {
      time: current.time + elapsed / 1000,
      amplitude,
      variation: current.variation + (fraction - current.variation) * blend,
    }
    updateOffsets(elapsed)
    if (goal || amplitude) request = requestAnimationFrame(tick)
  }

  function preferenceChanged() {
    if (preference?.matches) {
      cancelAnimationFrame(request)
      request = 0
      motion.value = { ...motion.value, amplitude: 0 }
      offsets.value = new Map()
    } else schedule()
  }

  function driftOffset(id: string, { time, amplitude, variation }: typeof motion.value): XYPosition {
    let hash = 2166136261
    for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
    const phase = (hash >>> 0) / 4294967296 * Math.PI * 2
    const drift = time * 0.69
    const irregularity = variation * 0.37
    return {
      x: amplitude * (Math.sin(drift + phase) * (1 - irregularity) + Math.sin(time * 1.13 - phase) * irregularity),
      y: amplitude * (Math.cos(time * 0.58 - phase * 1.4) * (1 - irregularity) + Math.sin(time * 0.93 + phase * 2) * irregularity),
    }
  }

  function updateOffsets(elapsed: number) {
    const current = motion.value
    const result = new Map<string, XYPosition>()
    if (!current.amplitude) {
      offsets.value = result
      return
    }
    const allBoxes = getBoxes()
    const rest = allBoxes.filter(box => box.breathing !== false)
    const animated = rest.map(box => {
      const delta = driftOffset(box.id, current)
      return { ...box, x: box.x + delta.x, y: box.y + delta.y }
    })
    const gap = breathingClearance * Math.min(1, current.amplitude / baseAmplitude)
    separateGraphBoxes(animated, { rest, gap })
    const follow = 1 - Math.exp(-elapsed / 75)
    animated.forEach((box, index) => {
      const prior = offsets.value.get(box.id) ?? { x: 0, y: 0 }
      const target = { x: box.x - rest[index].x, y: box.y - rest[index].y }
      result.set(box.id, {
        x: prior.x + (target.x - prior.x) * follow,
        y: prior.y + (target.y - prior.y) * follow,
      })
    })
    allBoxes.filter(box => box.breathing === false).forEach(box => {
      const frozen = offsets.value.get(box.id)
      if (frozen) result.set(box.id, frozen)
    })
    offsets.value = result
  }

  const offset = (id: string) => offsets.value.get(id)

  watch([enabled, strength, paused], schedule)
  onMounted(() => {
    preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    preference.addEventListener('change', preferenceChanged)
    preferenceChanged()
  })
  onUnmounted(() => {
    cancelAnimationFrame(request)
    preference?.removeEventListener('change', preferenceChanged)
  })

  return { offset }
}
