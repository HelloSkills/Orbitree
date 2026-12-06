import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { normalizeOrbitSlots, placeInOrbit, orbitAnchors } from '../src/workspace/orbit.ts'

test('orbit has five unique, equally spaced anchors with room for cards', () => {
  assert.equal(orbitAnchors.length, 5)
  const distances = orbitAnchors.slice(1).map((point, index) => Math.hypot(point.x - orbitAnchors[index].x, point.y - orbitAnchors[index].y))
  assert.ok(distances.every(distance => Math.abs(distance - distances[0]) < 0.0001 && distance > 125))
  assert.ok(orbitAnchors.every(point => point.x > 77 && point.x < 263))
})
test('pins use five slots, reject duplicates and swap without losing either item', () => {
  assert.deepEqual(normalizeOrbitSlots(['a', 'a', 3, 'b', null, 'extra']), ['a', null, null, 'b', null])
  let slots = placeInOrbit(normalizeOrbitSlots(null), 'a', 0)
  slots = placeInOrbit(slots, 'b', 1)
  assert.deepEqual(placeInOrbit(slots, 'new', 0), slots, 'a graph drop cannot evict an occupied pin')
  assert.deepEqual(placeInOrbit(slots, 'a', 1), ['b', 'a', null, null, null])
  assert.deepEqual(placeInOrbit(slots, 'a', 4), [null, 'b', null, null, 'a'])
  assert.deepEqual(placeInOrbit(slots, 'a', 5), slots)
})
test('cleanup preserves pinned groups, their children and pinned individual notes', async t => {
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('.ts') && /^\.\/[^.]+$/.test(specifier)) return next(specifier + '.ts', context)
    return next(specifier, context)
  } })
  const { topics, standaloneNotes } = await import('../src/workspace/demo.ts')
  const { useWormhole } = await import('../src/workspace/useWormhole.ts')
  hooks.deregister()
  const previous = [...topics], loose = [...standaloneNotes]
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } })
  t.after(() => {
    topics.splice(0, topics.length, ...previous); standaloneNotes.splice(0, standaloneNotes.length, ...loose)
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage)
    else delete globalThis.localStorage
  })
  topics.splice(0, topics.length,
    { id: 'pinned-group', title: 'Pinned', notes: [{ id: 'child', title: '', text: '' }] },
    { id: 'group-with-pin', title: 'Contains pin', notes: [{ id: 'pinned-child', title: '', text: '' }] },
    { id: 'normal', title: 'Normal', notes: [{ id: 'normal-child', title: '', text: '' }] })
  standaloneNotes.splice(0, standaloneNotes.length, { id: 'pinned-note', title: '', text: '' }, { id: 'normal-note', title: '', text: '' })
  const archive = useWormhole()
  archive.archiveCompleted(new Set(['child', 'pinned-child', 'normal-child', 'pinned-note', 'normal-note']), new Set(['pinned-group', 'child', 'pinned-child', 'pinned-note']))
  assert.deepEqual(archive.archivedTopics.value.map(topic => topic.id), ['normal'])
  assert.deepEqual(archive.archivedStandaloneNotes.value.map(note => note.id), ['normal-note'])
})
