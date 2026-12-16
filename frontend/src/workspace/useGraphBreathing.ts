import { computed, onMounted, onUnmounted, shallowRef, watch, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import type { GraphBox } from './graphCollision'

const baseAmplitude = 1.7
const breathingClearance = 1
type BreathingBox = GraphBox & { breathing?: boolean }

function overlaps(a: GraphBox, b: GraphBox, ax = a.x, ay = a.y, bx = b.x, by = b.y) {
  return ax < bx + b.width + breathingClearance && ax + a.width + breathingClearance > bx
    && ay < by + b.height + breathingClearance && ay + a.height + breathingClearance > by
}

function isParentChild(a: GraphBox, b: GraphBox) {
  return a.group && a.group === b.group && (a.id === a.group || b.id === b.group)
}

function sweptBounds(box: BreathingBox, delta?: XYPosition) {
  const dx = delta?.x ?? 0
  const dy = delta?.y ?? 0
  return {
    box, dx, dy,
    left: Math.min(box.x, box.x + dx),
    right: Math.max(box.x, box.x + dx) + box.width + breathingClearance,
    top: Math.min(box.y, box.y + dy),
    bottom: Math.max(box.y, box.y + dy) + box.height + breathingClearance,
  }
}

function breathingScales(moving: BreathingBox[], fixed: BreathingBox[], deltas: XYPosition[]) {
  const scales = moving.map(() => 1)
  if (!moving.length || moving.length + fixed.length < 2) return scales
  const bounds = moving.map((box, index) => sweptBounds(box, deltas[index]))
  for (const box of fixed) bounds.push(sweptBounds(box))
  bounds.sort((a, b) => a.left - b.left)

  // Over the entire scale interval [0, 1], each box stays inside its swept bounds.
  type SweptBox = ReturnType<typeof sweptBounds>
  const candidates: Array<[SweptBox, SweptBox]> = []
  for (let i = 0; i < bounds.length; i++) {
    const a = bounds[i]
    for (let j = i + 1; j < bounds.length; j++) {
      const b = bounds[j]
      if (b.left >= a.right) break
      if (a.top >= b.bottom || b.top >= a.bottom) continue
      if (!a.dx && !a.dy && !b.dx && !b.dy) continue
      if (isParentChild(a.box, b.box) || overlaps(a.box, b.box)) continue
      candidates.push([a, b])
    }
  }
  if (!candidates.length) return scales

  const movingIndices = new Map(moving.map((box, index) => [box.id, index]))
  const parents = moving.map((_, index) => index)
  const find = (index: number): number => {
    if (parents[index] !== index) parents[index] = find(parents[index])
    return parents[index]
  }
  const join = (a: number, b: number) => { parents[find(a)] = find(b) }
  for (const [a, b] of candidates) {
    const aIndex = movingIndices.get(a.box.id)
    const bIndex = movingIndices.get(b.box.id)
    if (aIndex !== undefined && bIndex !== undefined) join(aIndex, bIndex)
  }

  const components = new Map<number, Array<[SweptBox, SweptBox]>>()
  for (const pair of candidates) {
    const index = movingIndices.get(pair[0].box.id) ?? movingIndices.get(pair[1].box.id)
    if (index === undefined) continue
    const root = find(index)
    const pairs = components.get(root) ?? []
    pairs.push(pair)
    components.set(root, pairs)
  }

  // Limit breathing only within each connected set of potential collisions.
  // A local layout change must not alter motion elsewhere on the canvas.
  for (const [root, pairs] of components) {
    const collidesAt = (scale: number) => pairs.some(([a, b]) => overlaps(
      a.box, b.box,
      a.box.x + a.dx * scale, a.box.y + a.dy * scale,
      b.box.x + b.dx * scale, b.box.y + b.dy * scale,
    ))
    let safe = 0
    for (let step = 1; step <= 12; step++) {
      const candidate = step / 12
      if (collidesAt(candidate)) break
      safe = candidate
    }
    if (safe < 1) {
      let low = safe
      let high = Math.min(1, safe + 1 / 12)
      for (let pass = 0; pass < 10; pass++) {
        const middle = (low + high) / 2
        if (collidesAt(middle)) high = middle
        else low = middle
      }
      safe = low
    }
    for (let index = 0; index < moving.length; index++) {
      if (find(index) === root) scales[index] = safe
    }
  }
  return scales
}

export function useGraphBreathing(
  enabled: Readonly<Ref<boolean>>,
  strength: Readonly<Ref<number>>,
  paused: Readonly<Ref<boolean>>,
  getBoxes: () => BreathingBox[],
  cameraMoving: Readonly<Ref<boolean>>,
) {
  const boxes = computed(getBoxes)
  const movingBoxes = computed(() => boxes.value.filter(box => box.breathing !== false))
  const frozenBoxes = computed(() => boxes.value.filter(box => box.breathing === false))
  const motion = shallowRef({ time: 0, amplitude: 0, variation: 0 })
  const offsets = shallowRef(new Map<string, XYPosition>())
  const phaseIds = new Map<string, string>()
  let request = 0
  let previous = 0
  let preference: MediaQueryList | undefined

  function target() {
    return enabled.value && !paused.value && !preference?.matches ? 1 : 0
  }

  function schedule() {
    // Keep the node positions and edge endpoints on their last shared animation frame during a pan.
    if (cameraMoving.value) {
      cancelAnimationFrame(request)
      request = 0
      return
    }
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
    const activeIds = new Set(boxes.value.map(box => box.id))
    for (const id of phaseIds.keys()) if (!activeIds.has(id)) phaseIds.delete(id)
    if (!current.amplitude) {
      offsets.value = result
      return
    }
    const rest = movingBoxes.value
    const deltas = rest.map(box => driftOffset(phaseIds.get(box.id) ?? box.id, current))
    const fixed = frozenBoxes.value.map(box => {
      const offset = offsets.value.get(box.id)
      return offset ? { ...box, x: box.x + offset.x, y: box.y + offset.y } : box
    })
    const scales = breathingScales(rest, fixed, deltas)
    const follow = 1 - Math.exp(-elapsed / 220)
    rest.forEach((box, index) => {
      const prior = offsets.value.get(box.id) ?? { x: 0, y: 0 }
      const target = { x: deltas[index].x * scales[index], y: deltas[index].y * scales[index] }
      result.set(box.id, {
        x: prior.x + (target.x - prior.x) * follow,
        y: prior.y + (target.y - prior.y) * follow,
      })
    })
    frozenBoxes.value.forEach(box => {
      const frozen = offsets.value.get(box.id)
      if (frozen) result.set(box.id, frozen)
    })
    offsets.value = result
  }

  const offset = (id: string) => offsets.value.get(id)
  function resetOffset(id: string) {
    const next = new Map(offsets.value)
    next.delete(id)
    offsets.value = next
    phaseIds.delete(id)
  }

  function inheritPhase(id: string, sourceId: string) {
    phaseIds.set(id, phaseIds.get(sourceId) ?? sourceId)
  }

  function seedOffset(id: string, value: XYPosition) {
    if (!target()) return
    const next = new Map(offsets.value)
    next.set(id, { ...value })
    offsets.value = next
  }

  watch([enabled, strength, paused, cameraMoving], schedule, { flush: 'sync' })
  onMounted(() => {
    preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    preference.addEventListener('change', preferenceChanged)
    preferenceChanged()
  })
  onUnmounted(() => {
    cancelAnimationFrame(request)
    preference?.removeEventListener('change', preferenceChanged)
  })

  // Archived nodes leave the graph immediately. Keep their phase for the dust
  // without retaining their collision boxes or changing the remaining nodes.
  function captureDrift(id: string) {
    if (!offset(id) || !target()) return
    const phaseId = phaseIds.get(id) ?? id
    const origin = driftOffset(phaseId, motion.value)
    return () => {
      const current = driftOffset(phaseId, motion.value)
      return { x: current.x - origin.x, y: current.y - origin.y }
    }
  }

  return { offset, resetOffset, seedOffset, inheritPhase, captureDrift }
}
