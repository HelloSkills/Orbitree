import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { normalizeOrbitSlots, placeInOrbit, orbitAnchors, orbitLaunchFrame, orbitNotesStart, orbitTransferFrame } from '../src/workspace/orbit.ts'

test('the orbit spark arrives before the group and its notes appear', () => {
  const start = orbitLaunchFrame(0)
  assert.equal(start.dockOpacity, 1)
  assert.equal(start.opacity, 0)
  const flying = orbitLaunchFrame(0.23)
  assert.ok(flying.travel > 0 && flying.travel < 1 && flying.spark > 0 && flying.trail > 0)
  for (let frame = 0; frame <= 100; frame++) {
    const state = orbitLaunchFrame(frame / 100)
    if (state.travel < 1) assert.equal(state.opacity, 0)
    if (state.opacity > 0) assert.equal(state.trail, 0)
  }
  const landing = orbitLaunchFrame(orbitNotesStart)
  assert.equal(landing.travel, 1)
  assert.ok(landing.opacity > 0 && landing.spark > 0)
  const end = orbitLaunchFrame(1)
  assert.equal(end.spark, 0)
  assert.equal(end.opacity, 1)
  assert.equal(end.scale, 1)
})

test('closing reverses the launch and the card is invisible throughout travel', () => {
  for (let frame = 0; frame <= 100; frame++) {
    const time = frame / 100
    const launch = orbitLaunchFrame(1 - time)
    const returning = orbitLaunchFrame(time, true)
    assert.deepEqual(returning, { ...launch, travel: 1 - launch.travel })
    if (returning.travel > 0) assert.equal(returning.opacity, 0)
    if (returning.travel > 0 && returning.travel < 1) assert.ok(returning.spark > 0)
  }
})

test('manual transfers shrink, travel as a spark, then grow at the other end', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10)
  near(orbitTransferFrame(0).scale, 1)
  near(orbitTransferFrame(1).opacity, 1)
  near(orbitTransferFrame(0.5).travel, 0.5)
  for (let frame = 0; frame <= 100; frame++) {
    const time = frame / 100
    const state = orbitTransferFrame(time)
    const opposite = orbitTransferFrame(1 - time)
    near(state.travel, 1 - opposite.travel)
    near(state.opacity, opposite.opacity)
    near(state.scale, opposite.scale)
    if (state.travel > 0 && state.travel < 1) {
      assert.equal(state.opacity, 0)
      assert.equal(state.spark, 1)
    }
  }
})

test('orbit has five vertically spaced anchors with room for cards', () => {
  assert.equal(orbitAnchors.length, 5)
  const distances = orbitAnchors.slice(1).map((point, index) => Math.hypot(point.x - orbitAnchors[index].x, point.y - orbitAnchors[index].y))
  assert.ok(distances.every(distance => distance > 125))
  const steps = orbitAnchors.slice(1).map((point, index) => point.y - orbitAnchors[index].y)
  assert.ok(steps.every(step => step === 130))
  assert.equal(orbitAnchors[0].x, orbitAnchors[4].x)
  assert.equal(orbitAnchors[1].x, orbitAnchors[3].x)
  assert.ok(orbitAnchors.every(point => point.x >= 73 && point.x <= 210 - 73))
})
test('pins use two sets of five slots, migrate old pins and swap without losing either item', () => {
  assert.deepEqual(normalizeOrbitSlots(['a', 'a', 3, 'b', null, 'extra']), ['a', null, null, 'b', null, 'extra', null, null, null, null])
  assert.deepEqual(normalizeOrbitSlots(['old', null, null, null, null]), ['old', null, null, null, null, null, null, null, null, null])
  let slots = placeInOrbit(normalizeOrbitSlots(null), 'a', 0)
  slots = placeInOrbit(slots, 'b', 1)
  assert.deepEqual(placeInOrbit(slots, 'new', 0), slots, 'a graph drop cannot evict an occupied pin')
  assert.deepEqual(placeInOrbit(slots, 'a', 1), ['b', 'a', null, null, null, null, null, null, null, null])
  assert.deepEqual(placeInOrbit(slots, 'a', 4), [null, 'b', null, null, 'a', null, null, null, null, null])
  slots = placeInOrbit(slots, 'right', 9)
  assert.deepEqual(placeInOrbit(slots, 'a', 9), ['right', 'b', null, null, null, null, null, null, null, 'a'])
  assert.deepEqual(placeInOrbit(slots, 'a', 10), slots)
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
