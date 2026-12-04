import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { createRenderer } from 'vue'

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\.?\/[\w/-]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { createBoardState } = await import('../src/workspace/demo.ts')
const { useWorkspaceData } = await import('../src/workspace/useWorkspaceData.ts')
const { useWormhole } = await import('../src/workspace/useWormhole.ts')
hooks.deregister()

const renderer = createRenderer({
  createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
})

function mountBoard(snapshot, saved) {
  const board = createBoardState()
  let state
  let archive
  const app = renderer.createApp({ setup() {
    state = useWorkspaceData(board, undefined, undefined, {
      async load() { return snapshot },
      async save(data) { saved.push(data) },
    })
    archive = useWormhole(board, undefined, state.archived)
    return () => null
  } })
  app.mount({})
  return { board, state, archive, unmount: () => app.unmount() }
}

test('board mounts isolate notes and archive, and a deletion omits stale references from storage', async t => {
  const saved = []
  const note = { id: 'alice-note', title: 'Image', text: '', image: 'data:image/png;base64,AA==' }
  const alice = mountBoard({
    topics: [{ id: 'alice-group', title: 'Group', notes: [note] }],
    completed: [note.id], archived: ['alice-group'], savedAt: 1,
    positions: { [note.id]: { x: 1, y: 2 } }, treePreferences: { pinned: [note.id], order: { 'topic:alice-group': [note.id] } },
  }, saved)
  const bob = mountBoard({ topics: [], completed: [], archived: [], savedAt: 1 }, [])
  t.after(() => { alice.unmount(); bob.unmount() })

  assert.equal(alice.state.getSnapshot(), null)
  await setImmediate()
  assert.equal(alice.archive.archivedTopics.value[0].notes[0].image, note.image)
  assert.deepEqual(bob.board.topics, [])
  assert.deepEqual(bob.archive.archivedTopics.value, [])
  assert.deepEqual(saved, [], 'loading a snapshot does not queue an upload')

  alice.board.topics.splice(0, 1)
  await setImmediate()
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].archived, [])
  assert.deepEqual(saved[0].completed, [])
  assert.deepEqual(saved[0].positions, {})
  assert.deepEqual(saved[0].treePreferences, { pinned: [], order: {} })
  assert.deepEqual(saved[0].topics, [])
})

test('archive changes and edits made immediately before unmount are persisted together', async () => {
  const saved = []
  const mounted = mountBoard(null, saved)
  await setImmediate()
  mounted.board.standaloneNotes.push({ id: 'note', title: 'Archived note', text: 'My note' })
  mounted.state.completed.add('note')
  mounted.archive.archiveCompleted(mounted.state.completed)
  mounted.unmount()

  assert.equal(saved.length, 1)
  assert.equal(saved[0].version, 1)
  assert.deepEqual(saved[0].archived, ['note'])
  assert.equal(saved[0].standaloneNotes[0].text, 'My note')
})
