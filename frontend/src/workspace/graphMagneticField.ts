import { createBoxGrid, type GraphBox } from './graphCollision'

export interface FieldBox extends GraphBox {
  group: string
}

const fieldRange = 76

function contact(a: FieldBox, b: FieldBox) {
  const dx = b.x + b.width / 2 - a.x - a.width / 2
  const gapX = Math.abs(dx) - (a.width + b.width) / 2
  if (gapX >= fieldRange) return
  const dy = b.y + b.height / 2 - a.y - a.height / 2
  const gapY = Math.abs(dy) - (a.height + b.height) / 2
  if (gapY >= fieldRange) return
  if (gapX <= 0 && gapY <= 0) {
    return gapX >= gapY ? { x: Math.sign(dx) || 1, y: 0, distance: 0 } : { x: 0, y: Math.sign(dy) || 1, distance: 0 }
  }
  const x = Math.max(gapX, 0) * Math.sign(dx)
  const y = Math.max(gapY, 0) * Math.sign(dy)
  const distance = Math.hypot(x, y)
  if (distance >= fieldRange) return
  return { x: x / distance, y: y / distance, distance }
}

function visitMagneticContacts<T extends FieldBox>(
  boxes: T[],
  visit: (a: T, b: T, field: NonNullable<ReturnType<typeof contact>>) => boolean | void,
) {
  const grid = createBoxGrid(boxes, fieldRange)
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i]
    const candidates = grid?.neighbors(i, i)
    const count = candidates?.length ?? boxes.length
    for (let k = candidates ? 0 : i + 1; k < count; k++) {
      const b = boxes[candidates ? candidates[k] : k]
      const field = contact(a, b)
      if (field && visit(a, b, field)) return true
    }
  }
  return false
}

export function hasMagneticContact(boxes: FieldBox[]) {
  return visitMagneticContacts(boxes, (_a, _b, field) => field.distance < fieldRange - 10)
}

export function applyMagneticField<T extends FieldBox & { vx?: number; vy?: number }>(boxes: T[], pinnedId?: string) {
  visitMagneticContacts(boxes, (a, b, field) => {
    const pressure = 1 - field.distance / fieldRange
    const push = 1.05 * pressure * (0.68 + 0.32 * pressure)
    if (a.id !== pinnedId) {
      a.vx = (a.vx ?? 0) - field.x * push
      a.vy = (a.vy ?? 0) - field.y * push
    }
    if (b.id !== pinnedId) {
      b.vx = (b.vx ?? 0) + field.x * push
      b.vy = (b.vy ?? 0) + field.y * push
    }
  })
}
