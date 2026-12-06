export const orbitCapacity = 5
export type OrbitSlots = (string | null)[]

export function normalizeOrbitSlots(value: unknown): OrbitSlots {
  const seen = new Set<string>()
  return Array.from({ length: orbitCapacity }, (_, index) => {
    const id = Array.isArray(value) ? value[index] : null
    if (typeof id !== 'string' || !id || seen.has(id)) return null
    seen.add(id)
    return id
  })
}

/** Occupied slots swap only when the item already belongs to this orbit. */
export function placeInOrbit(slots: OrbitSlots, id: string, index: number): OrbitSlots {
  const next = normalizeOrbitSlots(slots)
  if (!Number.isInteger(index) || index < 0 || index >= orbitCapacity) return next
  const previous = next.indexOf(id)
  if (next[index] && previous < 0) return next
  if (previous >= 0) next[previous] = next[index]
  next[index] = id
  return next
}

// One shallow circle supplies both the visible arc and its equally spaced slots.
const radius = (320 ** 2 + 45 ** 2) / (2 * 45)
const halfAngle = Math.asin(260 / radius)
export function orbitPointAt(index: number) {
  const angle = -halfAngle + index * 2 * halfAngle / (orbitCapacity - 1)
  return { x: 125 - radius + radius * Math.cos(angle), y: 350 + radius * Math.sin(angle) }
}
export const orbitAnchors = Array.from({ length: orbitCapacity }, (_, index) => orbitPointAt(index))
// Leave a visible tail beyond the first and last cards.
export const orbitPath = `M80 30 A${radius} ${radius} 0 0 1 80 670`

export interface OrbitItem { id: string; title: string; kind: 'topic' | 'note'; count?: number; completed: boolean }
