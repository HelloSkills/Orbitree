import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\.?\/[\w/-]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const {
  createWebWorkspaceStorage, hasGuestNotes, parseBoardExport, serializeBoardExport,
} = await import('../src/web-workspace/storage.ts')
hooks.deregister()

const board = (label, savedAt = Date.now()) => ({
  version: 1, savedAt, completed: [], archived: [label],
  topics: [{ id: label, title: label, notes: [{ id: `${label}-note`, title: label, text: label,
    image: 'data:image/png;base64,AA==' }] }],
  standaloneNotes: [], treePreferences: { pinned: [label], order: { roots: [label] } },
})

function fixture(t) {
  const window = new EventTarget()
  const localStorage = new Map()
  const adapters = []
  t.after(() => adapters.forEach(adapter => adapter.stop()))
  const mockGlobal = (key, value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const indexedDB = new IDBFactory()
  const accounts = Object.fromEntries(['alice', 'bob'].map(id => [id, { revision: 0, data: null }]))
  const state = { offline: false, disabled: false, lostAck: false, account: 'alice', oversized: false, writes: 0 }
  mockGlobal('window', window)
  mockGlobal('localStorage', { getItem: key => localStorage.get(key) })
  mockGlobal('indexedDB', indexedDB)
  mockGlobal('fetch', async (url, options) => {
    assert.equal(url, '/api/web-workspace/board')
    if (state.offline) throw new TypeError('offline')
    if (state.disabled) return new Response(null, { status: 404 })
    if (options.headers['x-orbitree-account'] !== state.account) return new Response(null, { status: 401 })
    const current = accounts[state.account]
    if (options.method === 'GET') return Response.json(current)
    const { data, revision } = JSON.parse(options.body)
    if (state.oversized) return new Response(null, { status: 413 })
    if (current.revision !== revision) return new Response(null, { status: 409 })
    current.data = data
    current.revision++
    state.writes++
    if (state.lostAck) {
      state.lostAck = false
      throw new TypeError('response lost after committing')
    }
    return Response.json({ revision: current.revision })
  })
  function storage(options) {
    const adapter = createWebWorkspaceStorage(options)
    adapters.push(adapter)
    return adapter
  }
  async function seedGuest(snapshot) {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('orbitree-workspaces', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('workspaces')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('workspaces', 'readwrite')
        transaction.objectStore('workspaces').put(snapshot, 'user:browser')
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onabort = () => { database.close(); reject(transaction.error) }
      }
    })
  }
  return { accounts, indexedDB, localStorage, seedGuest, state, storage, window }
}

test('legacy guest notes and archive stay separate from an empty account and survive JSON transfer', async t => {
  const { localStorage, seedGuest, storage, state } = fixture(t)
  await seedGuest({ topics: [{ id: 'new-group', title: 'Новая группа', notes: [] }], completed: [], savedAt: 1 })
  assert.equal(await hasGuestNotes(), false)
  const { archived, version, ...legacy } = board('local')
  localStorage.set('orbitree:wormhole:browser', JSON.stringify(archived))
  await seedGuest(legacy)
  assert.equal(await hasGuestNotes(), true)
  const guest = await storage().load()
  assert.deepEqual(guest, { ...legacy, archived, version })
  assert.deepEqual(parseBoardExport(serializeBoardExport(guest)), guest)
  assert.throws(() => parseBoardExport(serializeBoardExport({ ...guest, topics: [...guest.topics, ...guest.topics] })))
  const account = storage({ accountId: 'alice' })
  assert.deepEqual((await account.load()).topics, [])
  assert.equal(state.writes, 0)
  await account.save(board('account'))
  await account.retry()
  assert.deepEqual(await storage().load(), guest)
})

test('unchanged legacy starter notes skip the warning even when archived, and an edited one triggers it', async t => {
  const { seedGuest } = fixture(t)
  const starter = {
    id: 'preview', title: 'Обновить превью виртуальной карты на главном экране',
    text: 'Проверить, читается ли номер карты на фиолетовом фоне, и выровнять подпись под балансом.',
    image: '/demo/card-preview.png',
  }
  const legacy = { ...board('legacy'), topics: [{ id: 'cards', title: 'Редизайн карт', notes: [starter] }], archived: ['cards'] }
  await seedGuest(legacy)
  assert.equal(await hasGuestNotes(), false)
  starter.image = 'data:image/png;base64,AA=='
  await seedGuest(legacy)
  assert.equal(await hasGuestNotes(), true)
})

test('offline drafts stay with their account through logout, other-account login and flag disable', async t => {
  const { accounts, storage, state } = fixture(t)
  const alice = storage({ accountId: 'alice' })
  await alice.load()
  state.offline = true
  const local = board('queued')
  await alice.save(local)
  await alice.retry()
  assert.equal(alice.status.value, 'offline')
  alice.stop()
  state.account = 'bob'
  state.offline = false
  assert.deepEqual((await storage({ accountId: 'bob' }).load()).topics, [])
  assert.equal(accounts.bob.data, null)
  state.account = 'alice'
  state.disabled = true
  let disabled = 0
  const beforeEnable = storage({ accountId: 'alice', onDisabled: () => disabled++ })
  assert.deepEqual(await beforeEnable.load(), local)
  assert.equal(disabled, 1)
  assert.equal(accounts.alice.data, null)
  state.disabled = false
  const resumed = storage({ accountId: 'alice' })
  assert.deepEqual(await resumed.load(), local)
  await resumed.retry()
  assert.deepEqual(accounts.alice.data, local)
  assert.equal(resumed.status.value, 'saved')
})

test('a guest can still open an in-memory board when the browser blocks IndexedDB', async t => {
  const { indexedDB, storage } = fixture(t)
  t.mock.method(indexedDB, 'open', () => { throw new Error('blocked') })
  const guest = storage()
  assert.equal(await guest.load(), null)
  assert.equal(guest.status.value, 'local-error')
  await assert.rejects(guest.save(board('guest')), /blocked/)
})

test('a late tab cannot resurrect deleted content and can recover its own snapshot after accepting the server board', async t => {
  const { accounts, storage } = fixture(t)
  accounts.alice = { revision: 1, data: board('old') }
  const current = storage({ accountId: 'alice' })
  const stale = storage({ accountId: 'alice' })
  await Promise.all([current.load(), stale.load()])
  const deleted = { ...board('deleted'), topics: [], archived: [], treePreferences: { pinned: [], order: {} } }
  await current.save(deleted)
  await current.retry()
  const edited = board('stale-view')
  await stale.save(edited)
  await stale.retry()
  assert.equal(stale.status.value, 'conflict')
  assert.deepEqual(stale.recovery.value, edited)
  assert.deepEqual(accounts.alice.data, deleted)
  await stale.acceptServerBoard()
  const reloaded = storage({ accountId: 'alice' })
  assert.deepEqual(await reloaded.load(), deleted)
  assert.deepEqual(reloaded.recovery.value, edited)
})

test('a dropped acknowledgement is reconciled even when there are newer local edits', async t => {
  const { accounts, storage, state } = fixture(t)
  const account = storage({ accountId: 'alice' })
  await account.load()
  const first = board('step-one', 1)
  await account.save(first)
  state.lostAck = true
  await account.retry()
  assert.equal(account.status.value, 'offline')
  const last = board('step-two', 2)
  await account.save(last)
  account.stop()
  const reloaded = storage({ accountId: 'alice' })
  assert.deepEqual(await reloaded.load(), last)
  await reloaded.retry()
  await reloaded.retry()
  assert.equal(reloaded.status.value, 'saved')
  assert.deepEqual(accounts.alice.data, last)
  assert.equal(state.writes, 2)
})

test('simultaneous offline drafts in two tabs do not replace each other', async t => {
  const { accounts, storage, state } = fixture(t)
  const first = storage({ accountId: 'alice' })
  const second = storage({ accountId: 'alice' })
  await Promise.all([first.load(), second.load()])
  state.offline = true
  await first.save(board('first-tab', 10))
  const other = board('second-tab', 5)
  await second.save(other)
  state.offline = false
  await first.retry()
  await second.retry()
  assert.equal(accounts.alice.data.topics[0].id, 'first-tab')
  assert.equal(second.status.value, 'conflict')
  const reloaded = storage({ accountId: 'alice' })
  assert.deepEqual(await reloaded.load(), accounts.alice.data)
  assert.deepEqual(reloaded.recovery.value, other)
})

test('oversize drafts remain recoverable and a corrected draft can be sent', async t => {
  const { accounts, storage, state } = fixture(t)
  const account = storage({ accountId: 'alice' })
  await account.load()
  const large = board('large')
  await account.save(large)
  state.oversized = true
  await account.retry()
  assert.equal(account.status.value, 'too-large')
  assert.deepEqual(account.recovery.value, large)
  const small = board('small')
  await account.save(small)
  state.oversized = false
  await account.retry()
  assert.deepEqual(accounts.alice.data, small)
})

test('an offline clean board loads the latest server copy when the browser reconnects', async t => {
  const { accounts, state, storage, window } = fixture(t)
  state.offline = true
  let update
  const adapter = storage({ accountId: 'alice', onRemoteBoard: snapshot => { update = snapshot } })
  assert.deepEqual((await adapter.load()).topics, [])
  assert.equal(adapter.status.value, 'offline')
  accounts.alice = { revision: 3, data: board('restored') }
  state.offline = false
  window.dispatchEvent(new Event('online'))
  await adapter.retry()
  assert.equal(adapter.status.value, 'saved')
  assert.deepEqual(update, accounts.alice.data)
})

test('a browser with a switched cookie never uploads any old account snapshot to the new account', async t => {
  const { accounts, storage, state } = fixture(t)
  let expired = 0
  const old = storage({ accountId: 'alice', onUnauthorized: () => expired++ })
  await old.load()
  const draft = board('private')
  await old.save(draft)
  state.account = 'bob'
  await old.retry()
  assert.equal(expired, 1)
  assert.equal(accounts.bob.data, null)
  state.account = 'alice'
  const resumed = storage({ accountId: 'alice' })
  assert.deepEqual(await resumed.load(), draft)
})
