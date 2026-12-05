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
const telegramUrl = 'https://oauth.telegram.org/auth?state=telegram-challenge'

function browser(t, server, href = 'https://orbitree.example/') {
  const index = new Map()
  const requests = []
  const navigations = []
  const apps = []
  const descriptors = new Map()
  t.after(() => {
    apps.forEach(app => app.unmount())
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  const location = Object.assign(new URL(href), { assign: url => navigations.push(url) })
  const history = {
    state: { existing: true },
    replaceState(state, _title, url) {
      assert.deepEqual(state, history.state)
      location.href = url
    },
  }
  for (const [key, value] of Object.entries({
    window: Object.assign(new EventTarget(), { location, history }),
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

  return { open, requests, navigations }
}

test('requires a guest decision on first visit, remembers acceptance, and skips login when disabled', async t => {
  let enabled = true
  const { open, requests } = browser(t, () => new Response(null, { status: enabled ? 401 : 404 }))
  const first = open()
  await setImmediate()
  assert.equal(first.panel.value, 'login')
  assert.equal(first.board.value, undefined)
  first.show('guest')
  first.signIn()
  assert.equal(first.panel.value, 'login')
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
  assert.deepEqual(requests.map(({ method, path }) => [method, path]), Array.from({ length: 3 }, () => ['GET', '/session']))
})

test('warns about archived guest notes before Telegram login and opens the returned web session', async t => {
  let account
  const { open, requests, navigations } = browser(t, ({ path, method, headers }) => {
    if (path === '/session' && method === 'GET') return account
      ? Response.json({ accountId: account }) : new Response(null, { status: 401 })
    if (path === '/auth/telegram/start' && method === 'POST') return Response.json({ url: telegramUrl })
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
  await profile.begin()
  assert.equal(profile.panel.value, 'guest-notes')
  profile.enterGuest()
  assert.equal(profile.board.value.kind, 'guest')
  assert.equal(requests.filter(({ method }) => method === 'POST').length, 0)

  profile.signIn()
  await profile.begin()
  await profile.continueSignIn()
  assert.deepEqual(navigations, [telegramUrl])
  assert.equal(profile.board.value.kind, 'guest')

  account = 'account'
  const returned = open()
  await setImmediate()
  assert.deepEqual(returned.board.value, { kind: 'account', id: 'account' })
  assert.equal(returned.panel.value, undefined)
  assert.deepEqual(await guest.load(), { ...snapshot, version: 1 })

  await returned.manageSession(false)
  assert.equal(returned.board.value.id, 'account')
  await returned.manageSession(true)
  assert.equal(returned.board.value, undefined)
  assert.equal(returned.panel.value, 'login')
  assert.equal(localStorage.getItem('orbitree:web-guest'), '1')
})

test('skips the warning for the default group and keeps rate limit errors on the login screen', async t => {
  const { open, requests, navigations } = browser(t, ({ path }) => {
    if (path === '/auth/telegram/start') return Response.json({ error: 'rate_limited' }, {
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
  await profile.begin()
  assert.equal(profile.panel.value, 'login')
  assert.deepEqual(requests.at(-1), { path: '/auth/telegram/start', method: 'POST', body: undefined, headers: undefined })
  assert.match(profile.error.value, /попробуйте снова после \d/i)
  assert.equal(profile.board.value, undefined)
  assert.deepEqual(navigations, [])
})

test('rejects authorization redirects to other origins or paths', async t => {
  let url
  const { open, navigations } = browser(t, ({ path }) => path === '/session'
    ? new Response(null, { status: 401 })
    : Response.json({ url }))
  const profile = open()
  await setImmediate()
  for (url of [
    'https://oauth.telegram.org.attacker.invalid/auth',
    'https://oauth.telegram.org/token',
    'https://someone@oauth.telegram.org/auth',
    'http://oauth.telegram.org/auth',
  ]) {
    await profile.begin()
    assert.match(profile.error.value, /Не удалось войти через Telegram/)
  }
  assert.deepEqual(navigations, [])
})

test('shows a callback failure while keeping the guest board and cleaning the URL', async t => {
  const { open, requests } = browser(t, () => new Response(null, { status: 401 }),
    'https://orbitree.example/?keep=yes&telegram_login=error#board')
  localStorage.setItem('orbitree:web-guest', '1')
  const profile = open()
  await setImmediate()
  assert.equal(profile.board.value.kind, 'guest')
  assert.equal(profile.panel.value, 'login')
  assert.match(profile.error.value, /Не удалось войти через Telegram/)
  assert.equal(window.location.href, 'https://orbitree.example/?keep=yes#board')
  assert.deepEqual(requests.map(({ path }) => path), ['/session'])
})

test('recovers cached account state after initial network failure and sees re-enablement on reload', async t => {
  let state = 'offline'
  const { open, requests } = browser(t, ({ path }) => {
    assert.equal(path, '/session')
    if (state === 'offline') throw new TypeError('Network unavailable')
    if (state === 'disabled') return new Response(null, { status: 404 })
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
  assert.equal(profile.board.value.kind, 'guest')
  assert.equal(requests.length, 2)

  const reloaded = open()
  await setImmediate()
  assert.equal(reloaded.board.value.id, 'old-account')
  assert.equal(requests.length, 3)
})

test('leaves idle tabs quiet and does not rediscover a known session when the tab becomes visible or online', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let accountId = 'account'
  const { open, requests } = browser(t, () => Response.json({ accountId }))
  const profile = open()
  await setImmediate()
  assert.deepEqual(requests.map(({ path }) => path), ['/session'])

  t.mock.timers.tick(5 * 60_000)
  await setImmediate()
  assert.equal(requests.length, 1)

  document.visibilityState = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  await setImmediate()
  assert.equal(requests.length, 1)

  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  await setImmediate()
  assert.equal(requests.length, 1)

  window.dispatchEvent(new Event('online'))
  await setImmediate()
  assert.equal(requests.length, 1)

  accountId = 'other-account'
  window.dispatchEvent(Object.assign(new Event('storage'), { key: 'orbitree:web-account' }))
  await setImmediate()
  assert.deepEqual(requests.map(({ path }) => path), ['/session', '/session'])
  assert.equal(profile.board.value.id, 'other-account')
})
