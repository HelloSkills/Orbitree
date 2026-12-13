export const orbitCapacity = 5
export const orbitSlotCount = orbitCapacity * 2
export type OrbitSlots = (string | null)[]

export function normalizeOrbitSlots(value: unknown): OrbitSlots {
  const seen = new Set<string>()
  return Array.from({ length: orbitSlotCount }, (_, index) => {
    const id = Array.isArray(value) ? value[index] : null
    if (typeof id !== 'string' || !id || seen.has(id)) return null
    seen.add(id)
    return id
  })
}

/** Occupied slots swap only when the item already belongs to this orbit. */
export function placeInOrbit(slots: OrbitSlots, id: string, index: number): OrbitSlots {
  const next = normalizeOrbitSlots(slots)
  if (!Number.isInteger(index) || index < 0 || index >= orbitSlotCount) return next
  const previous = next.indexOf(id)
  if (next[index] && previous < 0) return next
  if (previous >= 0) next[previous] = next[index]
  next[index] = id
  return next
}

function smoothOrbit(t: number) {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

// All phases share one normalized clock, including the camera and empty groups.
const departure = 0.05
const arrival = 0.41
const revealDuration = 0.26
export const orbitRevealEnd = arrival + revealDuration
const orbitTravelDuration = arrival - departure
export const orbitNotesStart = arrival + 0.07
export function orbitLaunchFrame(progress: number, returning = false) {
  const time = returning ? 1 - progress : progress
  const travel = smoothOrbit((time - departure) / orbitTravelDuration)
  const reveal = smoothOrbit((time - arrival) / revealDuration)
  const opacity = smoothOrbit((time - arrival) / 0.12)
  return {
    travel: returning ? 1 - travel : travel,
    spark: smoothOrbit(time / 0.09) * (1 - opacity),
    trail: 4 * travel * (1 - travel),
    scale: 0.06 + 0.94 * reveal,
    opacity,
    dockOpacity: 1 - 0.84 * smoothOrbit(time / 0.16),
    glow: 4 * reveal * (1 - reveal),
  }
}

// A manual transfer has a full-size card at both ends and no branch tween.
// Reuse the same contraction, flight and reveal as a pinned group.
export const orbitTransferDuration = 2 * revealDuration + orbitTravelDuration
export const orbitTransferSplit = revealDuration / orbitTransferDuration
export function orbitTransferFrame(progress: number) {
  const elapsed = progress * orbitTransferDuration
  const shrinking = progress < orbitTransferSplit
  const time = shrinking ? orbitRevealEnd - elapsed : departure + elapsed - revealDuration
  const frame = orbitLaunchFrame(time)
  const travel = shrinking ? 0 : frame.travel
  return { travel, trail: shrinking ? 0 : frame.trail, scale: frame.scale, opacity: frame.opacity, spark: 1 - frame.opacity }
}

// One shallow, left-shifted circle supplies the visible arc and all five slots.
// The anchors occupy y=90..610; the line extends equally by 60px at either end.
const centerX = 100
const centerY = 350
const halfSpan = 260
const sagitta = 26
const radius = (halfSpan ** 2 + sagitta ** 2) / (2 * sagitta)
function orbitXAt(offsetY: number) {
  return centerX - radius + Math.sqrt(radius ** 2 - offsetY ** 2)
}
export function orbitPointAt(index: number) {
  const offsetY = -halfSpan + index * 2 * halfSpan / (orbitCapacity - 1)
  return { x: orbitXAt(offsetY), y: centerY + offsetY }
}
export const orbitAnchors = Array.from({ length: orbitCapacity }, (_, index) => orbitPointAt(index))
// Keep the line's overhang equal above and below the outermost slots.
export const orbitPath = `M${orbitXAt(-320)} 30 A${radius} ${radius} 0 0 1 ${orbitXAt(320)} 670`

export interface OrbitItem {
  importance?: import('./demo').Importance
  id: string
  title: string
  kind: 'topic' | 'note'
  count?: number
  completed: boolean
  hasImage?: boolean
  subtaskCount?: number
  completedSubtaskCount?: number
}

export type OrbitFootprint = { x: number; y: number; width: number; height: number }

// Circles and pill-shaped notes share the same rounded outline.
export function orbitHitDistance(card: OrbitFootprint, x: number, y: number) {
  const dx = Math.abs(x - card.x)
  const dy = Math.abs(y - card.y)
  const radius = Math.min(card.width, card.height) / 2
  const gap = Math.hypot(Math.max(0, dx - card.width / 2 + radius), Math.max(0, dy - card.height / 2 + radius)) - radius
  return gap <= 48 ? Math.hypot(dx, dy) : Infinity
}
