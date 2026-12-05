import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { createRenderer } from 'vue'

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\.?\/[\w/-]+$/.test(specifier)) return next(specifier + '.ts', context)
  return next(specifier, context)
} })
const { useWebProfile } = await import('../src/web-workspace/useWebProfile.ts')
const { createWebWorkspaceStorage } = await import('../src/web-workspace/storage.ts')
hooks.deregister()

const renderer = createRenderer({
  createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
})

function browser(t, server) {
  const index = new Map()
  const requests = []
  const apps = []
  const descriptors = new Map()
  t.after(() => {
    apps.forEach(app => app.unmount())
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  for (const [key, value] of Object.entries({
    window: new EventTarget(),
    document: new EventTarget(),
    indexedDB: new IDBFactory(),
    localStorage: {
      getItem: key => index.get(key) ?? null,
      setItem: (key, value) => index.set(key, value),
      removeItem: key => index.delete(key),
    },
    fetch: async (url, options) => {
      const path = url.replace('/api/web-workspace', '')
      const method = options.method ?? 'GET'
      const body = options.body && JSON.parse(options.body)
      const entry = { path, method, body, headers: options.headers }
      requests.push(entry)
      return server(entry)
    },
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }

  function open() {
    let profile
    const app = renderer.createApp({ setup() {
      profile = useWebProfile()
      return () => null
    } })
    app.mount({})
    apps.push(app)
    return profile
  }

  return { open, requests }
}

test('requires a guest decision on first visit, remembers acceptance, and skips login when disabled', async t => {
  let enabled = true
  const { open, requests } = browser(t, ({ path }) => path === '/status'
    ? enabled ? Response.json({ enabled }) : new Response(null, { status: 404 })
    : new Response(null, { status: 401 }))
  const first = open()
  await setImmediate()
  assert.equal(first.panel.value, 'email')
  assert.equal(first.board.value, undefined)
  first.show('guest')
  first.signIn()
  assert.equal(first.panel.value, 'email')
  first.show('guest')
  first.enterGuest()
  assert.equal(first.board.value.kind, 'guest')
  assert.equal(first.panel.value, undefined)

  const reload = open()
  await setImmediate()
  assert.equal(reload.board.value.kind, 'guest')
  assert.equal(reload.panel.value, undefined)
  enabled = false
  const disabled = open()
  await setImmediate()
  assert.equal(disabled.enabled.value, false)
  assert.equal(disabled.board.value.kind, 'guest')
  assert.equal(disabled.panel.value, undefined)
  assert.ok(requests.every(({ method }) => method === 'GET'))
})

test('warns about archived guest notes before sending a code and keeps account actions separate', async t => {
  let account
  const { open, requests } = browser(t, ({ path, method, headers }) => {
    if (path === '/status') return Response.json({ enabled: true })
    if (path === '/session' && method === 'GET') return account
      ? Response.json({ accountId: account }) : new Response(null, { status: 401 })
    if (path === '/auth/email/request') return Response.json({ requestId: 'challenge' })
    if (path === '/auth/email/verify') return Response.json({ accountId: account = 'account' })
    if (path === '/session/revoke-others') {
      assert.equal(headers['x-orbitree-account'], account)
      return Response.json({ ok: true })
    }
    if (path === '/session' && method === 'DELETE') {
      account = undefined
      return Response.json({ ok: true })
    }
    throw new Error('Unexpected request')
  })

  const guest = createWebWorkspaceStorage()
  const snapshot = {
    savedAt: 1, topics: [], completed: ['note'], archived: ['note'],
    standaloneNotes: [{ id: 'note', title: 'Archived note', text: '' }],
  }
  await guest.save(snapshot)
  const profile = open()
  await setImmediate()
  profile.email.value = 'first@example.com'
  await profile.begin()
  assert.equal(profile.panel.value, 'guest-notes')
  profile.enterGuest()
  assert.equal(profile.board.value.kind, 'guest')
  assert.equal(requests.filter(({ method }) => method === 'POST').length, 0)

  profile.signIn()
  await profile.begin()
  await profile.continueSignIn()
  assert.equal(profile.panel.value, 'code')
  assert.equal(profile.resendSeconds.value, 60)
  profile.code.value = '123456'
  await profile.verify()
  assert.deepEqual(profile.board.value, { kind: 'account', id: 'account' })
  assert.equal(profile.panel.value, undefined)
  assert.deepEqual(await guest.load(), { ...snapshot, version: 1 })

  await profile.manageSession(false)
  assert.equal(profile.board.value.id, 'account')
  await profile.manageSession(true)
  assert.equal(profile.board.value, undefined)
  assert.equal(profile.panel.value, 'email')
  assert.equal(localStorage.getItem('orbitree:web-guest'), '1')
})

test('skips the warning for the default group and keeps rate limit errors on the code step', async t => {
  const { open, requests } = browser(t, ({ path }) => {
    if (path === '/status') return Response.json({ enabled: true })
    if (path === '/auth/email/request') return Response.json({ requestId: 'challenge' })
    if (path === '/auth/email/verify') return Response.json({ error: 'rate_limited' }, {
      status: 429, headers: { 'Retry-After': '3600' },
    })
    return new Response(null, { status: 401 })
  })
  await createWebWorkspaceStorage().save({
    version: 1, savedAt: 2, topics: [{ id: 'new-group', title: 'Новая группа', notes: [] }],
    completed: [], archived: [],
  })
  const profile = open()
  await setImmediate()
  profile.email.value = 'guest@example.com'
  await profile.begin()
  assert.equal(profile.panel.value, 'code')
  assert.equal(requests.at(-1).body.email, 'guest@example.com')
  profile.code.value = '123456'
  await profile.verify()
  assert.equal(profile.panel.value, 'code')
  assert.match(profile.error.value, /попробуйте снова после \d/i)
  assert.equal(profile.board.value, undefined)
})

test('uses the cached account offline and restores it when the module is re-enabled', async t => {
  let state = 'offline'
  const { open } = browser(t, ({ path }) => {
    if (state === 'offline') throw new TypeError('Network unavailable')
    if (path === '/status') return state === 'disabled'
      ? new Response(null, { status: 404 }) : Response.json({ enabled: true })
    return Response.json({ accountId: 'old-account' })
  })
  localStorage.setItem('orbitree:web-account', 'old-account')
  const profile = open()
  await setImmediate()
  assert.equal(profile.board.value.id, 'old-account')
  state = 'disabled'
  window.dispatchEvent(new Event('online'))
  await setImmediate()
  assert.equal(profile.board.value.kind, 'guest')
  assert.equal(localStorage.getItem('orbitree:web-account'), 'old-account')
  state = 'enabled'
  window.dispatchEvent(new Event('online'))
  await setImmediate()
  assert.equal(profile.board.value.id, 'old-account')
})
