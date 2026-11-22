import type { XYPosition } from '@vue-flow/core'

export interface GraphBox extends XYPosition {
  id: string
  width: number
  height: number
  group?: string
}

export function nodeBox(node: {
  id: string; position: XYPosition; type?: string; dimensions?: { width: number; height: number }
}): GraphBox {
  return {
    id: node.id,
    ...node.position,
    width: node.dimensions?.width || (node.type === 'topic' ? 116 : 166),
    height: node.dimensions?.height || (node.type === 'topic' ? 116 : 60),
  }
}

export function separateGraphBoxes<T extends GraphBox>(
  boxes: T[],
  {
    pinnedId, rest, gap = 0, maxShift, chooseAxis, onContact,
  }: {
    pinnedId?: string
    rest?: GraphBox[]
    gap?: number
    maxShift?: number
    chooseAxis?: (a: T, b: T, overlapX: number, overlapY: number) => 'x' | 'y'
    onContact?: (a: T, b: T, axis: 'x' | 'y', direction: number) => void
  } = {},
) {
  for (let pass = 0; pass < 7; pass++) {
    let changed = false
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j]
        const sameGroup = a.group && a.group === b.group
        const groupChildPair = sameGroup && (a.id === a.group || b.id === b.group)
        if (groupChildPair) continue
        const dx = b.x + b.width / 2 - a.x - a.width / 2
        const dy = b.y + b.height / 2 - a.y - a.height / 2
        const halfWidth = (a.width + b.width) / 2 + gap
        const halfHeight = (a.height + b.height) / 2 + gap
        let overlapX = halfWidth - Math.abs(dx)
        let overlapY = halfHeight - Math.abs(dy)
        if (overlapX <= 0 || overlapY <= 0) continue

        let axis: 'x' | 'y' = chooseAxis?.(a, b, overlapX, overlapY) ?? (overlapX < overlapY ? 'x' : 'y')
        let direction = Math.sign(axis === 'x' ? dx : dy) || 1
        if (rest) {
          const restX = rest[j].x - rest[i].x + (b.width - a.width) / 2
          const restY = rest[j].y - rest[i].y + (b.height - a.height) / 2
          const gapX = Math.abs(restX) - halfWidth
          const gapY = Math.abs(restY) - halfHeight
          axis = gapX >= gapY ? 'x' : 'y'
          direction = Math.sign(axis === 'x' ? restX : restY) || 1
          overlapX = halfWidth - direction * dx
          overlapY = halfHeight - direction * dy
        }

        const correction = (axis === 'x' ? overlapX : overlapY) + 0.08
        const shift = Math.min(correction, maxShift === undefined ? correction : maxShift / 7) * direction
        if (pass === 0) onContact?.(a, b, axis, direction)
        const aShare = a.id === pinnedId ? 0 : b.id === pinnedId ? 1 : 0.5
        a[axis] -= shift * aShare
        b[axis] += shift * (1 - aShare)
        changed = true
      }
    }
    if (!changed) break
  }
}
