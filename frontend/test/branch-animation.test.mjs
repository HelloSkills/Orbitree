import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { computed, createRenderer, createSSRApp, nextTick, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { gsap } from 'gsap'

// Match Vite's extensionless relative TypeScript imports when running under Node 24.
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\/[^.]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { useWorkspaceGraph } = await import('../src/workspace/useWorkspaceGraph.ts')
const { topics } = await import('../src/workspace/demo.ts')
hooks.deregister()

test('linking into an arranged open group enters the root before emerging without moving siblings', async t => {
  const previous = [...topics]
  const previousWindow = globalThis.window
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  const loose = ref([{ id: 'incoming', title: 'Incoming', text: '' }])
  topics.splice(0, topics.length, { id: 'arranged', title: 'Group', notes: [
    { id: 'a', title: 'A', text: '' }, { id: 'b', title: 'B', text: '' },
  ] })
  const tweens = []
  t.mock.method(gsap, 'to', (clock, options) => {
    tweens.push({ clock, options })
    return { kill() { options.onInterrupt?.() } }
  })
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  })
  let graph
  const app = renderer.createApp({ setup() {
    graph = useWorkspaceGraph(ref(false), computed(() => topics), ref({}), ref(false), loose)
    return () => null
  } })
  app.mount({})
  const find = id => graph.nodes.value.find(node => node.id === id)
  graph.flow.findNode = find
  graph.flow.updateNode = (id, patch) => { if (find(id)) Object.assign(find(id), patch) }
  t.after(() => {
    app.unmount()
    topics.splice(0, topics.length, ...previous)
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  graph.toggleTopic('arranged')
  await setImmediate()
  tweens[0].options.onComplete()
  await setImmediate()
  const root = { ...find('arranged').position }
  graph.setNewNotePosition('a', { x: root.x + 230, y: root.y + 230 })
  graph.setNewNotePosition('b', { x: root.x - 410, y: root.y + 90 })
  const before = ['arranged', 'a', 'b'].map(id => ({ ...find(id).position }))
  graph.animateNoteLink('incoming', 'arranged', () => {
    const note = loose.value.pop()
    topics[0].notes.push(note)
    graph.animateNewNote('arranged', note.id)
  })
  tweens[1].clock.value = 1
  tweens[1].options.onUpdate()
  assert.deepEqual(find('incoming').position, { x: root.x - 25, y: root.y + 28 })
  assert.equal(find('incoming').style.opacity, 0)
  tweens[1].options.onComplete()
  await setImmediate()
  assert.equal(tweens.length, 3)
  for (const progress of [.2, .6, 1]) {
    tweens[2].clock.value = progress
    tweens[2].options.onUpdate()
    assert.deepEqual(['arranged', 'a', 'b'].map(id => ({ ...find(id).position })), before)
  }
  tweens[2].options.onComplete()
  await setImmediate()
  assert.equal(find('incoming').style.opacity, 1)
  assert.notDeepEqual(find('incoming').position, before[1], 'occupied slot is skipped')

  // Vue Flow keeps a live store separate from the v-model snapshot. The
  // snapshot may still contain the first child's hidden starting position.
  const firstPosition = { ...find('incoming').position }
  const live = new Map(graph.nodes.value.map(node => [node.id, { ...node, position: { ...node.position } }]))
  graph.flow.findNode = id => live.get(id)
  graph.flow.updateNode = (id, patch) => { if (live.has(id)) Object.assign(live.get(id), patch) }
  graph.nodes.value = graph.nodes.value.map(node => node.id === 'incoming'
    ? { ...node, position: { x: root.x - 25, y: root.y + 28 }, style: { opacity: 0 } } : node)
  const stop = watch(graph.nodes, snapshot => {
    live.clear()
    snapshot.forEach(node => live.set(node.id, { ...node, position: { ...node.position } }))
  }, { flush: 'sync' })
  t.after(stop)
  loose.value.push({ id: 'incoming-2', title: 'Second', text: '' })
  await nextTick()
  assert.deepEqual(live.get('incoming').position, firstPosition, 'refresh keeps the first arrival at its settled position')
  assert.equal(live.get('incoming').style.opacity, 1)
  graph.animateNoteLink('incoming-2', 'arranged', () => {
    const note = loose.value.pop()
    topics[0].notes.push(note)
    graph.animateNewNote('arranged', note.id)
  })
  tweens[3].clock.value = 1
  tweens[3].options.onUpdate()
  tweens[3].options.onComplete()
  await setImmediate()
  for (const progress of [.2, .6, 1]) {
    tweens[4].clock.value = progress
    tweens[4].options.onUpdate()
    assert.deepEqual(live.get('incoming').position, firstPosition)
  }
  tweens[4].options.onComplete()
  await setImmediate()
  const secondPosition = live.get('incoming-2').position
  assert.deepEqual(find('incoming-2').position, secondPosition, 'v-model snapshot commits the settled position, not the hidden root position')
  assert.equal(find('incoming-2').style.opacity, 1, 'settled snapshot is visible on the next model refresh')
  graph.nodes.value = graph.nodes.value.map(node => ({ ...node }))
  assert.deepEqual(live.get('incoming-2').position, secondPosition, 'a later model echo cannot return the note to the root')
  assert.deepEqual(live.get('incoming').position, firstPosition)
  assert.ok(Math.abs(secondPosition.x - firstPosition.x) >= 208
    || Math.abs(secondPosition.y - firstPosition.y) >= 102, 'successive arrivals have distinct non-overlapping slots')
  assert.equal(topics[0].notes.length, 4, 'both arrivals remain in the group')
})

test('merging notes flies into the target and commits once after the morph, including reduced motion', async t => {
  const previousWindow = globalThis.window
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  for (const reduced of [false, true]) {
    globalThis.window = { matchMedia: () => ({ matches: reduced }) }
    let tween
    t.mock.method(gsap, 'to', (clock, options) => {
      tween = { clock, options }
      return { kill() {} }
    })
    let graph
    await renderToString(createSSRApp({ setup() {
      graph = useWorkspaceGraph(ref(false), computed(() => []), ref({}), ref(false), computed(() => []))
      return () => null
    } }))
    graph.nodes.value = [
      { id: 'source', type: 'note', position: { x: 10, y: 20 }, data: {} },
      { id: 'target', type: 'note', position: { x: 400, y: 300 }, data: {} },
    ]
    graph.flow.findNode = id => graph.nodes.value.find(node => node.id === id)
    graph.flow.updateNode = (id, patch) => Object.assign(graph.flow.findNode(id), patch)
    const expandedBefore = [...graph.expanded]
    const commits = []
    graph.animateNoteMerge('source', 'source', position => commits.push(position))
    assert.equal(commits.length, 0, 'self linking does nothing')
    let finishMorph
    const morphFinished = new Promise(resolve => { finishMorph = resolve })
    graph.animateNoteMerge('source', 'target', async position => {
      await morphFinished
      commits.push(position)
    })
    if (!reduced) {
      assert.equal(graph.branchAnimating.value, true)
      tween.clock.value = .5
      tween.options.onUpdate()
      assert.deepEqual(graph.flow.findNode('source').position, { x: 400, y: 300 })
      assert.equal(graph.flow.findNode('source').style.opacity, 0)
      assert.deepEqual(graph.flow.findNode('target').position, { x: 400, y: 300 })
      assert.equal(commits.length, 0, 'data stays intact until the morph finishes')
      tween.options.onComplete()
    }
    assert.equal(commits.length, 0, 'GSAP completion must wait for the real CSS morph')
    assert.equal(graph.branchAnimating.value, true, 'dragging stays locked throughout the hand-off')
    if (!reduced) assert.equal(graph.flow.findNode('source').style.opacity, 0, 'the source must not flash back while CSS finishes')
    finishMorph()
    await setImmediate()
    assert.deepEqual(commits, [{ x: 425, y: 272 }], 'group keeps the target card centre')
    assert.equal(graph.branchAnimating.value, false)
    assert.deepEqual([...graph.expanded], expandedBefore, 'merge does not expand any new group')
    t.mock.restoreAll()
  }
})

test('adding to a collapsed group never shows its children before the queued animation', async t => {
  const previous = [...topics]
  const previousWindow = globalThis.window
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  topics.splice(0, topics.length,
    { id: 'busy', title: 'Busy', notes: [{ id: 'busy-note', title: '', text: '' }] },
    { id: 'new-group', title: 'New', notes: [] },
  )
  const tweens = []
  t.mock.method(gsap, 'to', (clock, options) => {
    tweens.push({ clock, options })
    return { kill() { options.onInterrupt() } }
  })
  // Mount the composable so its data watcher runs (SSR disables that watcher).
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null,
    nextSibling: () => null,
  })
  let graph
  const app = renderer.createApp({ setup() {
    graph = useWorkspaceGraph(ref(false), computed(() => topics), ref({}), ref(false))
    return () => null
  } })
  app.mount({})
  const findNode = id => graph.nodes.value.find(node => node.id === id)
  graph.flow.findNode = findNode
  graph.flow.updateNode = (id, patch) => { const node = findNode(id); if (node) Object.assign(node, patch) }
  t.after(() => {
    app.unmount()
    topics.splice(0, topics.length, ...previous)
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  const visibleFrames = []
  const stop = watch(graph.nodes, nodes => {
    const note = nodes.find(node => node.id === 'new-note')
    if (note) visibleFrames.push(note.style?.opacity ?? 1)
  }, { flush: 'sync' })
  t.after(stop)

  graph.toggleTopic('busy')
  await setImmediate()
  topics[1].notes.push({ id: 'new-note', title: 'New note', text: '' })
  graph.toggleTopic('new-group')
  await nextTick()
  assert.equal(findNode('new-note'), undefined, 'queued children must not be rendered at their final positions')
  assert.deepEqual(visibleFrames, [])

  tweens[0].options.onComplete()
  await setImmediate()
  assert.equal(tweens.length, 2)
  assert.equal(findNode('new-note').style.opacity, 0)
  assert.deepEqual(visibleFrames, [0], 'the first rendered frame must be hidden')
  tweens[1].clock.value = .6
  tweens[1].options.onUpdate()
  assert.ok(findNode('new-note').style.opacity > 0 && findNode('new-note').style.opacity < 1)
  tweens[1].options.onComplete()
  await setImmediate()
  assert.equal(findNode('new-note').style.opacity, 1)
  assert.equal(findNode('new-note').draggable, true)

  // Further additions animate independently, including additions made mid-flight.
  const firstPosition = { ...findNode('new-note').position }
  topics[1].notes.push({ id: 'second-note', title: 'Second', text: '' })
  graph.animateNewNote('new-group', 'second-note')
  await setImmediate()
  assert.equal(tweens.length, 3)
  assert.equal(findNode('second-note').style.opacity, 0)
  assert.equal(findNode('new-note').style.opacity, 1)
  assert.deepEqual(findNode('new-note').position, firstPosition)
  topics[1].notes.push({ id: 'third-note', title: 'Third', text: '' })
  graph.animateNewNote('new-group', 'third-note')
  await nextTick()
  assert.equal(findNode('third-note'), undefined, 'rapid additions also wait hidden for their animation')
  tweens[2].clock.value = .6
  tweens[2].options.onUpdate()
  assert.ok(findNode('second-note').style.opacity > 0 && findNode('second-note').style.opacity < 1)
  assert.deepEqual(findNode('new-note').position, firstPosition)
  tweens[2].options.onComplete()
  await setImmediate()
  const secondPosition = { ...findNode('second-note').position }
  assert.equal(tweens.length, 4)
  assert.equal(findNode('third-note').style.opacity, 0)
  assert.equal(findNode('second-note').style.opacity, 1)
  assert.equal(graph.branchAnimating.value, true)
  tweens[3].options.onComplete()
  await setImmediate()
  assert.equal(graph.branchAnimating.value, false)
  assert.deepEqual(findNode('new-note').position, firstPosition)
  assert.deepEqual(findNode('second-note').position, secondPosition)
  for (const id of ['new-note', 'second-note', 'third-note']) {
    assert.equal(findNode(id).style.opacity, 1)
    assert.equal(findNode(id).draggable, true)
  }
})

test('branch motion stays between its endpoints and skips stationary nodes', async t => {
  const previous = [...topics]
  const previousWindow = globalThis.window
  t.after(() => {
    topics.splice(0, topics.length, ...previous)
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  globalThis.window = { matchMedia: () => ({ matches: false }) }
  let tween
  t.mock.method(gsap, 'to', (clock, options) => {
    tween = { clock, options }
    return { kill() { options.onInterrupt() } }
  })

  for (const size of [1, 8, 19, 20, 26, 27, 40]) {
    const notes = Array.from({ length: size }, (_, i) => ({ id: 'n' + i, title: '', text: '' }))
    topics.splice(0, topics.length, { id: 'group', title: 'Group', notes })
    let graph
    await renderToString(createSSRApp({ setup() {
      graph = useWorkspaceGraph(ref(false), computed(() => topics), ref({}), ref(false))
      return () => null
    } }))
    const { flow } = graph
    const findNode = id => graph.nodes.value.find(node => node.id === id)
    flow.findNode = findNode
    let writes = new Map()
    const styled = new Set()
    flow.updateNode = (id, patch) => {
      const node = findNode(id)
      if (node) {
        Object.assign(node, patch)
        writes.set(id, { position: { ...node.position }, opacity: node.style?.opacity })
        if (patch.style) styled.add(id)
      }
    }

    async function toggle() {
      tween = undefined
      graph.toggleTopic('group')
      await setImmediate()
      assert.ok(tween, 'the branch created a tween for ' + size + ' notes')
    }
    function sample(progress) {
      writes = new Map()
      tween.clock.value = progress
      tween.options.onUpdate()
      return notes.map(({ id }) => {
        const node = findNode(id)
        return { position: { ...node.position }, opacity: node.style.opacity }
      })
    }

    await toggle()
    const opening = [0, .1, .3, .6, .9, 1].map(p => {
      const frame = sample(p)
      if (p === .1) assert.equal(writes.size, 0, 'all opening notes are still waiting')
      sample(p)
      assert.equal(writes.size, 0, 'replaying a frame should not update nodes')
      return frame
    })
    const root = findNode('group').position
    const home = { x: root.x - 25, y: root.y + 28 }
    for (const [i, note] of notes.entries()) {
      const final = opening.at(-1)[i]
      assert.deepEqual(opening[0][i], { position: home, opacity: 0 })
      assert.notDeepEqual(final.position, home)
      assert.equal(final.opacity, 1)
      assert.equal(findNode(note.id).draggable, true)
      for (let k = 1; k < opening.length; k++) {
        const { position, opacity } = opening[k][i]
        assert.ok(opacity >= opening[k - 1][i].opacity && opacity <= 1)
        for (const axis of ['x', 'y']) {
          assert.ok(Math.abs(position[axis] - (home[axis] + (final.position[axis] - home[axis]) * opacity)) < 1e-8)
        }
      }
    }
    assert.deepEqual(opening.at(-1)[0].position, { x: root.x - 230, y: root.y - 230 })
    tween.options.onComplete()
    assert.equal(writes.size, 0, 'onComplete should not repaint the final frame')
    await setImmediate()
    assert.equal(graph.edges.value.length, size)

    if (size === 40) {
      // Initial nodes may inherit both their opacity and drag flag from Vue Flow.
      findNode('n1').style = undefined
      findNode('n1').draggable = undefined
      Object.assign(findNode('n39'), { style: { opacity: .4, pointerEvents: 'none' }, draggable: false })
      styled.clear()
      graph.startDrag({ node: findNode('n0') })
      graph.stopPhysics()
      assert.deepEqual([...styled], ['n39'])
      assert.equal(findNode('n39').draggable, true)
      assert.equal(findNode('n39').style.opacity, 1)
      styled.clear()
      graph.startDrag({ node: findNode('n0') })
      graph.stopPhysics()
      assert.equal(styled.size, 0)
    }

    await toggle()
    const closing = [0, .2, .5, .8, 1].map(p => sample(p))
    for (const [i] of notes.entries()) {
      assert.deepEqual(closing[0][i], opening.at(-1)[i])
      assert.deepEqual(closing.at(-1)[i], { position: home, opacity: 0 })
      for (let k = 1; k < closing.length; k++) {
        const { position, opacity } = closing[k][i]
        assert.ok(opacity >= 0 && opacity <= closing[k - 1][i].opacity)
        for (const axis of ['x', 'y']) {
          assert.ok(Math.abs(position[axis] - (home[axis] + (closing[0][i].position[axis] - home[axis]) * opacity)) < 1e-8)
        }
      }
    }
    tween.options.onComplete()
    await setImmediate()
    assert.equal(graph.nodes.value.length, 1)
    assert.equal(graph.edges.value.length, 0)
  }
})
