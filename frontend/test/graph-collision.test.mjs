import assert from 'node:assert/strict'
import test from 'node:test'
import { separateGraphBoxes } from '../src/workspace/graphCollision.ts'

test('a contact can move a box into another cell and cause a second contact in the same pass', () => {
  const box = (id, x) => ({ id, x, y: 0, width: 166, height: 200 })
  const near = [box('moving', 166.25), box('pinned', 200), box('left', -0.3)]
  const distant = Array.from({ length: 128 }, (_, i) => box('distant-' + i, 2000 + i * 500))

  function resolve(boxes) {
    const contacts = []
    separateGraphBoxes(boxes, {
      pinnedId: 'pinned',
      maxShift: 28,
      onContact: (a, b) => contacts.push([a.id, b.id]),
    })
    return { contacts, near: boxes.slice(0, near.length) }
  }

  const smallBoard = resolve(structuredClone(near))
  const largeBoard = resolve([...structuredClone(near), ...distant])
  assert.deepEqual(smallBoard.contacts, [['moving', 'pinned'], ['moving', 'left']])
  assert.deepEqual(largeBoard, smallBoard)
  assert.deepEqual(largeBoard.near[1], near[1])
})
