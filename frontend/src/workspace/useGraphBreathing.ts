import { onMounted, onUnmounted, shallowRef, watch, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import type { GraphBox } from './graphCollision'

const baseAmplitude = 1.7
const breathingClearance = 1
type BreathingBox = GraphBox & { breathing?: boolean }

function overlaps(a: GraphBox, b: GraphBox, gap: number) {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x
    && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y
}

function isParentChild(a: GraphBox, b: GraphBox) {
  return a.group && a.group === b.group && (a.id === a.group || b.id === b.group)
}

function breathingScale(moving: BreathingBox[], fixed: BreathingBox[], deltas: XYPosition[]) {
  const gap = breathingClearance
  const collidesAt = (scale: number) => {
    for (let i = 0; i < moving.length; i++) {
      const a = moving[i]
      const movedA = { ...a, x: a.x + deltas[i].x * scale, y: a.y + deltas[i].y * scale }
      for (let j = i + 1; j < moving.length; j++) {
        const b = moving[j]
        if (isParentChild(a, b) || overlaps(a, b, gap)) continue
        if (overlaps(movedA, { ...b, x: b.x + deltas[j].x * scale, y: b.y + deltas[j].y * scale }, gap)) return true
      }
      for (const obstacle of fixed) {
        if (isParentChild(a, obstacle) || overlaps(a, obstacle, gap)) continue
        if (overlaps(movedA, obstacle, gap)) return true
      }
    }
    return false
  }

  let safe = 0
  for (let step = 1; step <= 12; step++) {
    const candidate = step / 12
    if (collidesAt(candidate)) break
    safe = candidate
  }
  if (safe === 1) return 1
  let low = safe
  let high = Math.min(1, safe + 1 / 12)
  for (let pass = 0; pass < 10; pass++) {
    const middle = (low + high) / 2
    if (collidesAt(middle)) high = middle
    else low = middle
  }
  return low
}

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
    const deltas = rest.map(box => driftOffset(box.id, current))
    const fixed = allBoxes.filter(box => box.breathing === false).map(box => {
      const offset = offsets.value.get(box.id)
      return offset ? { ...box, x: box.x + offset.x, y: box.y + offset.y } : box
    })
    const scale = breathingScale(rest, fixed, deltas)
    const follow = 1 - Math.exp(-elapsed / 220)
    rest.forEach((box, index) => {
      const prior = offsets.value.get(box.id) ?? { x: 0, y: 0 }
      const target = { x: deltas[index].x * scale, y: deltas[index].y * scale }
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
