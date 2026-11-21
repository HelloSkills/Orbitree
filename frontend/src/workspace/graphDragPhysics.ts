import { forceCollide, forceLink, forceSimulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import type { XYPosition } from '@vue-flow/core'

interface Orb extends SimulationNodeDatum {
  id: string
  x: number
  y: number
}
interface Spring extends SimulationLinkDatum<Orb> {
  length: number
}

export function createDragPhysics(
  positions: ReadonlyMap<string, XYPosition>,
  links: ReadonlyArray<{ source: string; target: string }>,
  draggedId: string,
  move: (id: string, position: XYPosition) => void,
  settle: () => void,
) {
  const orbs = [...positions].map(([id, position]): Orb => ({ id, ...position }))
  const grabbed = orbs.find(orb => orb.id === draggedId)
  if (!grabbed) return

  const springs: Spring[] = []
  for (const { source, target } of links) {
    const a = positions.get(source)
    const b = positions.get(target)
    if (a && b) springs.push({ source, target, length: Math.max(68, Math.hypot(a.x - b.x, a.y - b.y)) })
  }
  grabbed.fx = grabbed.x
  grabbed.fy = grabbed.y
  let held = true
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const simulation = forceSimulation(orbs)
    .stop()
    .force('links', forceLink<Orb, Spring>(springs).id(orb => orb.id).distance(link => link.length).strength(0.42))
    .force('collision', forceCollide<Orb>(orb => orb.id === draggedId ? 42 : 32).strength(0.85))
    .velocityDecay(reducedMotion ? 0.72 : 0.48)
    .alpha(0.56)
    .alphaTarget(0.46)
    .alphaDecay(reducedMotion ? 0.22 : 0.05)
    .alphaMin(0.018)
    .on('tick', () => {
      for (const orb of orbs) {
        if (!held || orb !== grabbed) move(orb.id, { x: orb.x, y: orb.y })
      }
    })
    .on('end', settle)

  return {
    drag(position: XYPosition) {
      // Vue Flow owns the pointer-held node. D3 transmits its movement to its neighbours.
      grabbed.fx = position.x
      grabbed.fy = position.y
      simulation.restart()
    },
    release(position: XYPosition) {
      held = false
      grabbed.x = position.x
      grabbed.y = position.y
      grabbed.fx = null
      grabbed.fy = null
      simulation.alphaTarget(0).restart()
    },
    stop() {
      simulation.stop()
    },
  }
}
