import type { XYPosition } from '@vue-flow/core'

export interface GraphBox extends XYPosition {
  id: string
  width: number
  height: number
  group?: string
}

export interface GraphBounds { left: number; top: number; right: number; bottom: number }
export const graphEdgeInset = 50

// Keep the incoming ray whenever the normal range of chain lengths is free.
export function linkedNotePosition(note: GraphBox, root: GraphBox, others: GraphBox[], spacing: number, bounds?: GraphBounds): XYPosition {
  const cx = root.x + (root.width - note.width) / 2
  const cy = root.y + (root.height - note.height) / 2
  const angle = Math.atan2(note.y - cy, note.x - cx)
  const radius = Math.max(spacing, Math.min(spacing * Math.SQRT2, Math.hypot(note.x - cx, note.y - cy)))
  const ideal = { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) }
  const gap = 42
  const free = ({ x, y }: XYPosition) => (!bounds || (x >= bounds.left && y >= bounds.top
    && x + note.width <= bounds.right && y + note.height <= bounds.bottom))
    && !others.some(box => x < box.x + box.width + gap && x + note.width + gap > box.x
      && y < box.y + box.height + gap && y + note.height + gap > box.y)
  if (free(ideal)) return ideal

  // Search around the preferred point, without rearranging existing siblings.
  let best: XYPosition = note
  let score = Infinity
  for (let ring = 0; ring < 16; ring++) {
    const r = spacing + ring * 32
    if (r - radius > score) break
    for (let i = 0; i < 72; i++) {
      const a = angle + i * Math.PI / 36
      const candidate = { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
      const cost = Math.hypot(candidate.x - ideal.x, candidate.y - ideal.y)
      if (cost < score && free(candidate)) {
        score = cost
        best = candidate
      }
    }
  }
  return { x: best.x, y: best.y }
}

export function clampGraphBox(box: GraphBox, bounds: GraphBounds): XYPosition {
  const axis = (value: number, start: number, end: number, size: number) =>
    end - start < size ? (start + end - size) / 2 : Math.max(start, Math.min(end - size, value))
  return { x: axis(box.x, bounds.left, bounds.right, box.width), y: axis(box.y, bounds.top, bounds.bottom, box.height) }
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

const minGridBoxes = 96
const minOccupiedCells = 64

// Index the top-left corner once per box. A possible contact cannot be farther
// than one cell away on either axis, even when the two boxes have different sizes.
export function createBoxGrid(boxes: GraphBox[], gap: number) {
  if (boxes.length < minGridBoxes) return
  let cellWidth = 1
  let cellHeight = 1
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const box of boxes) {
    cellWidth = Math.max(cellWidth, box.width + gap)
    cellHeight = Math.max(cellHeight, box.height + gap)
    minX = Math.min(minX, box.x)
    maxX = Math.max(maxX, box.x)
    minY = Math.min(minY, box.y)
    maxY = Math.max(maxY, box.y)
  }
  const columnsInScene = Math.floor(maxX / cellWidth) - Math.floor(minX / cellWidth) + 1
  const rowsInScene = Math.floor(maxY / cellHeight) - Math.floor(minY / cellHeight) + 1
  if (!(columnsInScene * rowsInScene >= minOccupiedCells)) return
  // Distinct neighbor indices must remain representable at extreme world coordinates.
  if (Math.max(Math.abs(minX), Math.abs(maxX)) / cellWidth >= Number.MAX_SAFE_INTEGER ||
    Math.max(Math.abs(minY), Math.abs(maxY)) / cellHeight >= Number.MAX_SAFE_INTEGER) return
  const rows = new Map<number, Map<number, Set<number>>>()
  const columns: number[] = []
  const rowIds: number[] = []
  let occupiedCells = 0
  function update(i: number) {
    const col = Math.floor(boxes[i].x / cellWidth)
    const row = Math.floor(boxes[i].y / cellHeight)
    if (col === columns[i] && row === rowIds[i]) return false
    rows.get(rowIds[i])?.get(columns[i])?.delete(i)
    let buckets = rows.get(row)
    if (!buckets) {
      buckets = new Map()
      rows.set(row, buckets)
    }
    let bucket = buckets.get(col)
    if (!bucket) {
      bucket = new Set()
      buckets.set(col, bucket)
      occupiedCells++
    }
    bucket.add(i)
    columns[i] = col
    rowIds[i] = row
    return true
  }
  for (let i = 0; i < boxes.length; i++) update(i)
  // Dense piles have most pairs in neighboring cells: an ordered direct scan is faster.
  if (occupiedCells < minOccupiedCells) return
  const candidates: number[] = []
  function neighbors(i: number, after: number) {
    candidates.length = 0
    for (let dy = -1; dy <= 1; dy++) {
      const row = rows.get(rowIds[i] + dy)
      if (!row) continue
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = row.get(columns[i] + dx)
        if (bucket) for (const j of bucket) if (j > after) candidates.push(j)
      }
    }
    return candidates.sort((a, b) => a - b)
  }
  return { update, neighbors }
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
  const grid = createBoxGrid(boxes, gap)
  for (let pass = 0; pass < 7; pass++) {
    let changed = false
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]
      let candidates = grid?.neighbors(i, i)
      let cursor = 0
      for (let j = i + 1; j < boxes.length; j++) {
        if (candidates) {
          if (cursor === candidates.length) break
          j = candidates[cursor++]
        }
        const b = boxes[j]
        const dx = b.x + b.width / 2 - a.x - a.width / 2
        const halfWidth = (a.width + b.width) / 2 + gap
        let overlapX = halfWidth - Math.abs(dx)
        if (overlapX <= 0) continue
        const dy = b.y + b.height / 2 - a.y - a.height / 2
        const halfHeight = (a.height + b.height) / 2 + gap
        let overlapY = halfHeight - Math.abs(dy)
        if (overlapY <= 0) continue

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
        if (grid) {
          grid.update(j)
          // A correction can bring another neighbor into range during this very pass.
          if (grid.update(i)) {
            candidates = grid.neighbors(i, j)
            cursor = 0
          }
        }
      }
    }
    if (!changed) break
  }
}
