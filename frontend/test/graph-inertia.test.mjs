import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'
import { computed, createRenderer, ref } from 'vue'

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\/[^.]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { useWorkspaceGraph } = await import('../src/workspace/useWorkspaceGraph.ts')
const { topics } = await import('../src/workspace/demo.ts')
const { createDragPhysics } = await import('../src/workspace/graphDragPhysics.ts')
hooks.deregister()

test('world-edge field repels stationary cards on all four sides and leaves offscreen interior throws free', async t => {
  const savedWindow = globalThis.window
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  t.after(() => { if (savedWindow === undefined) delete globalThis.window; else globalThis.window = savedWindow })
  const bounds = { left: 0, top: 0, right: 5000, bottom: 5000 }
  for (const [x, y, axis, sign] of [[0, 1000, 'x', 1], [4884, 1000, 'x', -1], [1000, 0, 'y', 1], [1000, 4884, 'y', -1]]) {
    let position = { x, y }
    const physics = createDragPhysics([{ id: 'a', x, y, width: 116, height: 116, group: 'a' }], [], undefined,
      () => false, (_, next) => { position = next }, () => {}, bounds, 50)
    physics.relax()
    await pause(250)
    physics.stop()
    assert.ok((position[axis] - (axis === 'x' ? x : y)) * sign > 10, 'the field must push an idle card away from the world edge')
  }
  let position = { x: 1500, y: 1500 }
  const physics = createDragPhysics([{ id: 'a', ...position, width: 116, height: 116, group: 'a' }], [], 'a',
    () => false, (_, next) => { position = next }, () => {}, bounds, 50)
  for (let i = 1; i <= 5; i++) { await pause(16); physics.drag({ x: 1500 + i * 20, y: 1500 }) }
  physics.release({ x: 1600, y: 1500 })
  await pause(150)
  physics.stop()
  assert.ok(position.x > 1620, 'being outside a typical viewport must not brake a throw inside the canvas')
})

for (const [bounded, pinned] of [[false, false], [true, false], [false, true], [true, true]]) {
  test(`interior drag preserves the original throw without rewriting pointer positions (bounded=${bounded}, pinned=${pinned})`, async t => {
    const savedTopics = [...topics], savedWindow = globalThis.window
    globalThis.window = { matchMedia: () => ({ matches: false }) }
    topics.splice(0, topics.length, { id: 'throw-group', title: 'Throw', notes: [] })
    const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
    let graph
    const app = renderer.createApp({ setup() {
      graph = useWorkspaceGraph(ref(false), computed(() => topics), ref({}), ref(false), ref([]), ref([]),
        () => ({ width: 1280, height: 800 }), ref(new Set(pinned ? ['throw-group'] : [])), ref(bounded))
      return () => null
    } })
    app.mount({})
    t.after(() => {
      app.unmount(); topics.splice(0, topics.length, ...savedTopics)
      if (savedWindow === undefined) delete globalThis.window
      else globalThis.window = savedWindow
    })
    const find = id => graph.nodes.value.find(node => node.id === id)
    graph.flow.findNode = find
    graph.flow.getViewport = () => ({ x: 0, y: 0, zoom: 1 })
    let writes = 0
    graph.flow.updateNode = (id, patch) => { writes++; Object.assign(find(id), patch) }
    const node = find('throw-group')
    node.position = { x: 300, y: 300 }
    graph.startDrag({ node })
    for (let i = 1; i <= 5; i++) {
      await pause(16)
      node.position = { x: 300 + 20 * i, y: 300 }
      graph.dragNode({ node })
    }
    graph.endDrag({ node })
    assert.equal(writes, 0, 'interior pointer positions must not be rewritten by the edge constraint')
    const releasedX = node.position.x
    await pause(150)
    assert.ok(node.position.x > releasedX + 20, 'the group must coast after pointer release')
    graph.stopPhysics()
  })
}
