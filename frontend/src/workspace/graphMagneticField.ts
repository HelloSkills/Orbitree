import type { GraphBox } from './graphCollision'

export interface FieldBox extends GraphBox {
  group: string
}

const fieldRange = 76

function contact(a: FieldBox, b: FieldBox) {
  if (a.group === b.group) return
  const dx = b.x + b.width / 2 - a.x - a.width / 2
  const dy = b.y + b.height / 2 - a.y - a.height / 2
  const gapX = Math.abs(dx) - (a.width + b.width) / 2
  const gapY = Math.abs(dy) - (a.height + b.height) / 2
  const x = Math.max(gapX, 0) * Math.sign(dx)
  const y = Math.max(gapY, 0) * Math.sign(dy)
  const distance = Math.hypot(x, y)
  if (distance >= fieldRange) return
  if (distance > 0) return { x: x / distance, y: y / distance, distance }
  return gapX >= gapY ? { x: Math.sign(dx) || 1, y: 0, distance: 0 } : { x: 0, y: Math.sign(dy) || 1, distance: 0 }
}

export function hasMagneticContact(boxes: FieldBox[]) {
  return boxes.some((box, index) => boxes.slice(index + 1).some(other => {
    const field = contact(box, other)
    return field && field.distance < fieldRange - 10
  }))
}

export function applyMagneticField<T extends FieldBox & { vx?: number; vy?: number }>(boxes: T[], pinnedId?: string) {
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i]
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j]
      const field = contact(a, b)
      if (!field) continue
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
    }
  }
}
