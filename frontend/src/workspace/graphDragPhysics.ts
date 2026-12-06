import { forceLink, forceSimulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import type { XYPosition } from '@vue-flow/core'
import { separateGraphBoxes, type GraphBounds } from './graphCollision'
import { applyMagneticField, type FieldBox } from './graphMagneticField'

type Orb = FieldBox & SimulationNodeDatum & { coastUntil?: number }
interface Spring extends SimulationLinkDatum<Orb> {
  length: number
}

export function createDragPhysics(
  boxes: FieldBox[],
  links: ReadonlyArray<{ source: string; target: string; data?: Record<string, unknown> }>,
  draggedId: string | undefined,
  magneticField: () => boolean,
  move: (id: string, position: XYPosition) => void,
  settle: () => void,
  bounds?: GraphBounds,
  edgeBand = 50,
) {
  const orbs: Orb[] = boxes.map(box => ({ ...box }))
  // Existing offscreen content stays where it is; collisions cannot push it farther out.
  const limits = new Map(orbs.map(orb => [orb.id, bounds && (orb.id === draggedId ? bounds : {
    left: Math.min(bounds.left, orb.x), top: Math.min(bounds.top, orb.y),
    right: Math.max(bounds.right, orb.x + orb.width), bottom: Math.max(bounds.bottom, orb.y + orb.height),
  })]))
  const positions = new Map(orbs.map(orb => [orb.id, orb]))
  const grabbed = orbs.find(orb => orb.id === draggedId)

  const springs: Spring[] = []
  for (const link of links) {
    const { source, target } = link
    const a = positions.get(source)
    const b = positions.get(target)
    if (a && b) {
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      const length = typeof link.data?.restLength === 'number' ? link.data.restLength : Math.max(68, distance)
      springs.push({ source, target, length })
    }
  }
  if (grabbed) {
    grabbed.fx = grabbed.x
    grabbed.fy = grabbed.y
  }
  let held = Boolean(grabbed)
  let lastSample = performance.now()
  let pointerVelocity = { x: 0, y: 0 }
  const lastImpact = new Map<string, number>()
  const contactAxes = new Map<string, { axis: 'x' | 'y'; at: number }>()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function samplePointer(position: XYPosition, origin: XYPosition, now: number) {
    const dx = position.x - origin.x
    const dy = position.y - origin.y
    if (Math.hypot(dx, dy) < 0.01) return
    const elapsed = Math.max(8, now - lastSample)
    const sample = (delta: number) => Math.max(-42, Math.min(42, delta * 16.67 / elapsed))
    const blend = 1 - Math.exp(-elapsed / 12)
    pointerVelocity = {
      x: pointerVelocity.x + (sample(dx) - pointerVelocity.x) * blend,
      y: pointerVelocity.y + (sample(dy) - pointerVelocity.y) * blend,
    }
    lastSample = now
  }

  function startCoast(orb: Orb, speed: number, now: number) {
    if (reducedMotion || speed < 1.15) return
    orb.coastUntil = Math.max(orb.coastUntil ?? 0, now + Math.min(1460, 800 + speed * 49))
    simulation.alpha(Math.max(simulation.alpha(), 0.38))
  }

  function transferImpact(a: Orb, b: Orb, axis: 'x' | 'y', direction: number, now: number) {
    // Notes within one group already follow each other through springs; an impact here doubles the impulse.
    if (a.group === b.group) return
    const firstHeld = held && a === grabbed
    const secondHeld = held && b === grabbed
    const velocityKey = axis === 'x' ? 'vx' : 'vy'
    const handSpeed = pointerVelocity[axis] * Math.exp(-(now - lastSample) / 42)
    const firstSpeed = firstHeld ? handSpeed : a[velocityKey] ?? 0
    const secondSpeed = secondHeld ? handSpeed : b[velocityKey] ?? 0
    const approach = (firstSpeed - secondSpeed) * direction
    if (approach < 0.55) return

    if (firstHeld || secondHeld) {
      const neighbour = firstHeld ? b : a
      if (now - (lastImpact.get(neighbour.id) ?? -Infinity) < 115) return
      lastImpact.set(neighbour.id, now)
      const limit = reducedMotion ? 5 : 13
      const kick = Math.min(limit, 1.1 + approach * 0.47)
      const sign = firstHeld ? direction : -direction
      neighbour[velocityKey] = sign * Math.min(limit, Math.max(0, (neighbour[velocityKey] ?? 0) * sign) + kick)
      const tangent = axis === 'x' ? 'y' : 'x'
      const tangentVelocity = tangent === 'x' ? 'vx' : 'vy'
      if (!reducedMotion) neighbour[tangentVelocity] = (neighbour[tangentVelocity] ?? 0) * 0.45
        + Math.max(-kick * 0.62, Math.min(kick * 0.62, pointerVelocity[tangent] * 0.25))
      startCoast(neighbour, kick, now)
    } else {
      const kick = Math.min(13, approach * 0.56) * direction
      a[velocityKey] = firstSpeed - kick
      b[velocityKey] = secondSpeed + kick
      if ((a.coastUntil ?? 0) > now && firstSpeed * direction > secondSpeed * -direction) {
        startCoast(b, Math.abs(kick), now)
      } else if ((b.coastUntil ?? 0) > now) {
        startCoast(a, Math.abs(kick), now)
      }
    }
  }

  function resolveCollisions() {
    const now = performance.now()
    separateGraphBoxes(orbs, {
      pinnedId: held ? grabbed?.id : undefined,
      maxShift: 28,
      chooseAxis: (a, b, overlapX, overlapY) => {
        const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`
        const previous = contactAxes.get(key)
        const shortest = overlapX < overlapY ? 'x' : 'y'
        const axis = previous && now - previous.at < 180
          && (previous.axis === 'x' ? overlapX <= overlapY * 1.3 : overlapY <= overlapX * 1.3)
          ? previous.axis : shortest
        contactAxes.set(key, { axis, at: now })
        return axis
      },
      onContact: (a, b, axis, direction) => transferImpact(a, b, axis, direction, now),
    })
    for (const orb of orbs) {
      if (!held || orb !== grabbed) move(orb.id, { x: orb.x, y: orb.y })
    }
  }
  const springForce = forceLink<Orb, Spring>(springs)
    .id(orb => orb.id)
    .distance(link => link.length)
    .strength(0.22)
  function applyMotion(alpha: number) {
    const now = performance.now()
    const drift = orbs.map(orb => ({
      vx: orb.vx ?? 0,
      vy: orb.vy ?? 0,
      weight: Math.max(0, Math.min(1, ((orb.coastUntil ?? 0) - now) / 530)),
    }))
    springForce(alpha)
    orbs.forEach((orb, index) => {
      const { vx, vy, weight } = drift[index]
      // A struck node keeps most of its momentum while the branches catch up.
      const springWeight = 1 - 0.93 * weight
      const retention = reducedMotion ? 0.28 : 0.62 + 0.34 * weight
      orb.vx = (vx + ((orb.vx ?? 0) - vx) * springWeight) * retention
      orb.vy = (vy + ((orb.vy ?? 0) - vy) * springWeight) * retention
    })
    if (magneticField()) applyMagneticField(orbs, held ? grabbed?.id : undefined)
    // Resist outward motion progressively, while collisions remain free to separate cards.
    for (const orb of orbs) {
      if (held && orb === grabbed) continue
      const limit = limits.get(orb.id)
      if (!limit) continue
      for (const [axis, speed, low, high, size] of [
        ['x', 'vx', limit.left, limit.right, orb.width],
        ['y', 'vy', limit.top, limit.bottom, orb.height],
      ] as const) {
        for (const [gap, direction] of [[orb[axis] - low, 1], [high - orb[axis] - size, -1]]) {
          if (gap >= edgeBand) continue
          const pressure = Math.max(0, 1 - gap / edgeBand)
          let velocity = orb[speed] ?? 0
          if (velocity * direction < 0) velocity *= 1 - .55 * Math.min(1, pressure)
          orb[speed] = velocity + direction * edgeBand * .045 * pressure * pressure
        }
      }
    }
  }

  const simulation = forceSimulation(orbs)
    .stop()
    .force('motion', Object.assign(applyMotion, { initialize: springForce.initialize?.bind(springForce) }))
    .velocityDecay(0)
    .alpha(0.56)
    .alphaTarget(held ? 0.46 : 0)
    .alphaDecay(reducedMotion ? 0.22 : 0.028)
    .alphaMin(0.018)
    .on('tick', resolveCollisions)
    .on('end', settle)

  return {
    relax() {
      simulation.restart()
    },
    drag(position: XYPosition) {
      if (!grabbed) return
      // Vue Flow owns the pointer-held node. D3 transmits its movement to its neighbours.
      samplePointer(position, grabbed, performance.now())
      grabbed.fx = position.x
      grabbed.fy = position.y
      grabbed.x = position.x
      grabbed.y = position.y
      resolveCollisions()
      simulation.restart()
    },
    release(position: XYPosition) {
      if (!grabbed) return
      const now = performance.now()
      samplePointer(position, grabbed, now)
      const idleTime = now - lastSample
      const freshness = idleTime < 140 ? Math.exp(-Math.max(0, idleTime - 18) / 48) : 0
      const measuredSpeed = Math.hypot(pointerVelocity.x, pointerVelocity.y)
      const throwSpeed = reducedMotion ? 0 : Math.min(24, measuredSpeed * freshness * 0.83)
      held = false
      grabbed.x = position.x
      grabbed.y = position.y
      grabbed.fx = null
      grabbed.fy = null
      if (throwSpeed >= 1.55) {
        grabbed.vx = pointerVelocity.x / measuredSpeed * throwSpeed
        grabbed.vy = pointerVelocity.y / measuredSpeed * throwSpeed
        startCoast(grabbed, throwSpeed, now)
      }
      simulation.alphaTarget(0).restart()
    },
    stop() {
      simulation.stop()
    },
  }
}
