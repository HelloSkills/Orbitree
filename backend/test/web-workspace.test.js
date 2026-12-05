import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { buildApp } from '../src/app.js'

const prefix = '/api/web-workspace'
const minute = 60_000
const day = 24 * 60 * minute
const initialTime = Date.UTC(2026, 0, 1)
const authCookie = '__Host-orbitree-web'
const board = {
  version: 1, savedAt: initialTime, topics: [{
    id: 'group', title: 'Группа', notes: [{
      id: 'note', title: 'Заметка', text: 'Текст', image: 'data:image/png;base64,AAAA',
    }],
  }],
  standaloneNotes: [], completed: ['note'], positions: { group: { x: 2, y: 3 } },
  treePreferences: { pinned: ['group'], order: { topics: ['group'], 'topic:group': ['note'] } },
  archived: ['group'],
}

function harness(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'orbitree-web-test-'))
  const dbPath = join(dir, 'web-workspaces.sqlite')
  const sent = []
  let time = initialTime
  const apps = []
  const sendCode = options.sendCode ?? (async (message) => { sent.push(message) })

  function app(enabled = true) {
    const app = buildApp({
      logger: false, botToken: 'telegram-token', userDbPath: ':memory:', workspaceDbPath: ':memory:',
      webWorkspaceEnabled: enabled,
      webWorkspace: { dbPath, now: () => time, sendCode, emailKey: 'e'.repeat(32), codeKey: 'c'.repeat(32) },
    })
    apps.push(app)
    return app
  }

  t.after(async () => {
    for (const app of apps) await app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  function inspect(sql, ...params) {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try { return db.prepare(sql).get(...params) } finally { db.close() }
  }

  return { app, sent, dbPath, inspect, advance: (elapsed) => { time += elapsed } }
}

function browser(app, { host = 'orbitree.example', ip = '192.0.2.1', cookies = new Map() } = {}) {
  async function request(method, path, payload, headers = {}) {
    const response = await app.inject({
      method, url: `${prefix}${path}`, payload, remoteAddress: ip,
      headers: {
        host, origin: `https://${host}`,
        cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
        ...headers,
      },
    })
    const set = response.headers['set-cookie']
    for (const cookie of set ? [set].flat() : []) {
      const [pair] = cookie.split(';')
      const [name, value] = pair.split('=')
      if (value) cookies.set(name, value)
      else cookies.delete(name)
    }
    return response
  }
  return {
    request, cookies,
    send: (email, requestId) => request('POST', '/auth/email/request', { email, requestId }),
    verify: (requestId, code) => request('POST', '/auth/email/verify', { requestId, code }),
  }
}

async function login(client, sent, email) {
  const requested = await client.send(email)
  assert.equal(requested.statusCode, 200, requested.body)
  const verified = await client.verify(requested.json().requestId, sent.at(-1).code)
  assert.equal(verified.statusCode, 200, verified.body)
  return verified.json().accountId
}

test('flag controls routes and preserves the separate database across restarts and hosts', async (t) => {
  const { app, dbPath, sent, advance, inspect } = harness(t)
  const disabled = app(false)
  assert.equal((await browser(disabled).request('GET', '/status')).statusCode, 404)
  assert.equal(existsSync(dbPath), false)
  await disabled.close()

  const enabled = app()
  const oldHost = browser(enabled)
  assert.deepEqual((await oldHost.request('GET', '/status')).json(), { enabled: true })
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
  const id = await login(oldHost, sent, 'name@example.com')
  assert.equal((await oldHost.request('PUT', '/board', { data: board, revision: 0 })).statusCode, 200)
  await enabled.close()
  assert.equal((await browser(app(false)).request('GET', '/board')).statusCode, 404)
  assert.equal(existsSync(dbPath), true)

  advance(minute)
  const restarted = app()
  const newHost = browser(restarted, { host: 'new.example' })
  assert.equal((await newHost.request('GET', '/session')).statusCode, 401)
  assert.equal(await login(newHost, sent, 'name@example.com'), id)
  assert.deepEqual((await newHost.request('GET', '/board')).json(), { data: board, revision: 1 })
  assert.equal((await browser(restarted, { cookies: oldHost.cookies }).request('GET', '/session')).statusCode, 200)
})

test('only a bound, valid code creates a unique account and concurrent verification opens independent sessions', async (t) => {
  const { app, sent, advance, inspect } = harness(t)
  const server = app()
  const first = browser(server)
  const second = browser(server)
  const email = 'name+prefix@example.com'
  assert.equal((await first.request('GET', '/board')).statusCode, 401)
  assert.equal((await first.request('POST', '/auth/email/request', { email }, { origin: 'https://other.example' })).statusCode, 403)
  assert.equal(sent.length, 0)
  const started = await first.send('  NAME+prefix@example.com ')
  assert.equal(started.statusCode, 200)
  assert.equal(started.headers['cache-control'], 'no-store')
  assert.equal(sent[0].email, 'NAME+prefix@example.com')
  const firstRequest = started.json().requestId
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
  assert.equal((await second.verify(firstRequest, sent[0].code)).statusCode, 401)
  const wrong = sent[0].code === '111111' ? '222222' : '111111'
  assert.equal((await first.verify(firstRequest, wrong)).statusCode, 401)
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)

  advance(minute)
  const secondRequest = (await second.send(email)).json().requestId
  const results = await Promise.all([first.verify(firstRequest, sent[0].code), second.verify(secondRequest, sent[1].code)])
  for (const response of results) {
    assert.equal(response.statusCode, 200, response.body)
    const cookies = [response.headers['set-cookie']].flat()
    assert.match(cookies[0], /^__Host-orbitree-web=[A-Za-z0-9_-]+; Max-Age=\d+; Path=\/; Secure; HttpOnly; SameSite=Lax$/)
    assert.match(cookies[1], /Max-Age=0/)
  }
  assert.deepEqual(results[0].json(), results[1].json())
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 1)
  assert.equal(inspect('SELECT count(*) AS count FROM boards').count, 1)
  assert.equal(inspect('SELECT count(*) AS count FROM sessions').count, 2)
  assert.match(inspect('SELECT email_key FROM accounts').email_key, /^[a-f0-9]{64}$/)
  assert.match(inspect('SELECT token_hash FROM sessions').token_hash, /^[a-f0-9]{64}$/)
  assert.notEqual(first.cookies.get(authCookie), second.cookies.get(authCookie))
  const initialCookie = started.headers['set-cookie'].split(';')[0].split('=')
  first.cookies.set(...initialCookie)
  assert.equal((await first.verify(firstRequest, sent[0].code)).statusCode, 401)
  assert.equal(inspect('SELECT count(*) AS count FROM sessions').count, 2)
})

test('an expired or superseded code cannot start a session, and a resend retains the failure count', async (t) => {
  const { app, sent, advance, inspect } = harness(t)
  const server = app()
  const client = browser(server)
  const email = 'name@example.com'
  const { requestId } = (await client.send(email)).json()
  const wrong = sent[0].code === '111111' ? '222222' : '111111'
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await client.verify(requestId, wrong)).statusCode, 401)
  }
  const cooldown = await client.send(email, requestId)
  assert.equal(cooldown.statusCode, 429)
  assert.equal(cooldown.headers['retry-after'], '60')
  advance(minute)
  assert.deepEqual((await client.send(email, requestId)).json(), { requestId })
  assert.notEqual(sent[0].code, sent[1].code)
  assert.equal((await client.verify(requestId, sent[0].code)).statusCode, 401)
  const blocked = await client.verify(requestId, sent[0].code)
  assert.equal(blocked.statusCode, 429)
  assert.equal(blocked.headers['retry-after'], '3600')
  assert.equal((await client.verify(requestId, sent[1].code)).statusCode, 429)
  advance(minute)
  assert.equal((await client.send(email)).headers['retry-after'], '3540')
  assert.equal(sent.length, 2)
  const otherSource = browser(server, { ip: '192.0.2.2' })
  assert.equal((await otherSource.send(email)).statusCode, 200)
  advance(59 * minute)
  const fresh = await client.send(email)
  assert.equal(fresh.statusCode, 200)
  advance(10 * minute)
  assert.equal((await client.verify(fresh.json().requestId, sent.at(-1).code)).statusCode, 401)
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
})

test('same-address races and mail concurrency are rejected before invoking transport, including after failure', { timeout: 5000 }, async (t) => {
  const hold = Promise.withResolvers()
  const started = Promise.withResolvers()
  const delivery = []
  const { app, inspect } = harness(t, {
    async sendCode(mail) {
      delivery.push(mail)
      if (delivery.length === 3) started.resolve()
      await hold.promise
      throw new Error('test mail transport failure')
    },
  })
  const server = app()
  await server.ready()
  const first = browser(server)
  const second = browser(server)
  const third = browser(server)
  const pending = [first.send('one@example.com'), second.send('two@example.com'), third.send('three@example.com')]
  await started.promise
  try {
    const overload = await first.send('four@example.com')
    assert.equal(overload.statusCode, 429)
    assert.equal(overload.headers['retry-after'], '5')
    assert.equal(delivery.length, 3)
  } finally {
    hold.resolve()
  }
  for (const response of await Promise.all(pending)) {
    assert.equal(response.statusCode, 503)
    assert.equal(response.json().error, 'mail_unavailable')
    assert.equal(response.headers['set-cookie'], undefined)
  }
  const retry = await Promise.all(Array.from({ length: 5 }, () => second.send('one@example.com')))
  assert.ok(retry.every((response) => response.statusCode === 429))
  assert.equal(delivery.length, 3)
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
})

test('parallel sends respect the address quota, source admission and global mail budget', async (t) => {
  const { app, sent, advance } = harness(t)
  const server = app()
  await server.ready()
  const one = browser(server)
  const another = browser(server, { ip: '192.0.2.2' })
  const sameEmail = 'same@example.com'
  const parallel = await Promise.all([one.send(sameEmail), another.send(sameEmail)])
  assert.deepEqual(parallel.map(result => result.statusCode).sort(), [200, 429])
  assert.equal(sent.length, 1)

  for (let attempt = 0; attempt < 4; attempt += 1) {
    advance(minute)
    assert.equal((await another.send(sameEmail)).statusCode, 200)
  }
  advance(minute)
  assert.equal((await another.send(sameEmail)).headers['retry-after'], '3300')
  assert.equal(sent.length, 5)

  for (let index = 0; index < 11; index += 1) {
    const sent = await one.request('POST', '/auth/email/request', { email: `source-${index}@example.com` }, {
      'x-forwarded-for': `203.0.113.${index + 1}`,
    })
    assert.equal(sent.statusCode, index < 10 ? 200 : 429)
  }
  for (let index = 15; index < 200; index += 1) {
    const source = browser(server, { ip: `198.51.100.${index}` })
    assert.equal((await source.send(`budget-${index}@example.com`)).statusCode, 200)
  }
  const excess = await another.send('budget-excess@example.com')
  assert.equal(excess.statusCode, 429)
  assert.equal(excess.headers['retry-after'], '3300')
  assert.equal(sent.length, 200)
})

test('board saves, archives, deletions and revision conflicts are isolated per account', async (t) => {
  const { app, sent, advance } = harness(t)
  const server = app()
  const first = browser(server)
  const second = browser(server)
  const other = browser(server)
  const id = await login(first, sent, 'name@example.com')
  assert.deepEqual((await first.request('GET', '/board')).json(), { data: null, revision: 0 })
  advance(minute)
  assert.equal(await login(second, sent, 'name@example.com'), id)
  const otherId = await login(other, sent, 'other@example.com')
  assert.notEqual(id, otherId)
  assert.equal((await other.request('PUT', '/board', { data: board, revision: 0 }, { 'x-orbitree-account': id })).statusCode, 401)
  assert.equal((await other.request('GET', '/board', undefined, { 'x-orbitree-account': id })).statusCode, 401)
  assert.equal((await first.request('PUT', '/board', { data: board, revision: 0 }, { origin: 'https://evil.example' })).statusCode, 403)
  assert.equal((await first.request('PUT', '/board', { data: { ...board, topics: [{}] }, revision: 0 })).statusCode, 400)
  assert.equal((await first.request('PUT', '/board', { data: { ...board, version: 2 }, revision: 0 })).statusCode, 400)
  const duplicates = { ...board, standaloneNotes: [...board.topics[0].notes] }
  assert.equal((await first.request('PUT', '/board', { data: duplicates, revision: 0 })).statusCode, 400)
  const large = { ...board, standaloneNotes: [{ id: 'large', title: '', text: 'x'.repeat(12_000_000) }] }
  assert.equal((await first.request('PUT', '/board', { data: large, revision: 0 })).statusCode, 413)
  const writes = await Promise.all([
    first.request('PUT', '/board', { data: board, revision: 0, accountId: otherId }),
    second.request('PUT', '/board', { data: board, revision: 0 }),
  ])
  assert.deepEqual(writes.map(r => r.statusCode).sort(), [200, 409])
  assert.deepEqual((await second.request('GET', '/board')).json(), { data: board, revision: 1 })
  assert.deepEqual((await other.request('GET', '/board')).json(), { data: null, revision: 0 })
  const deleted = { ...board, topics: [], completed: [], positions: {}, treePreferences: { pinned: [], order: {} }, archived: [] }
  assert.deepEqual((await first.request('PUT', '/board', { data: deleted, revision: 1 })).json(), { revision: 2 })
  assert.equal((await second.request('PUT', '/board', { data: board, revision: 1 })).statusCode, 409)
  assert.deepEqual((await second.request('GET', '/board')).json(), { data: deleted, revision: 2 })
})

test('seven-day sliding expiry only follows successful board activity and revocations are scoped', async (t) => {
  const { app, sent, advance } = harness(t)
  const server = app()
  const first = browser(server)
  const second = browser(server)
  const other = browser(server)
  const id = await login(first, sent, 'name@example.com')
  advance(minute)
  await login(second, sent, 'name@example.com')
  const otherId = await login(other, sent, 'other@example.com')
  assert.equal((await first.send('other@example.com')).statusCode, 409)
  advance(6 * day)
  assert.equal((await first.request('GET', '/status')).statusCode, 200)
  assert.equal((await first.request('GET', '/session')).statusCode, 200)
  assert.equal((await first.request('PUT', '/board', { data: board, revision: 2 })).statusCode, 409)
  const read = await second.request('GET', '/board')
  assert.equal(read.statusCode, 200)
  assert.equal(read.headers['set-cookie'], undefined)
  const written = await other.request('PUT', '/board', { data: board, revision: 0 })
  assert.equal(written.statusCode, 200)
  assert.equal(written.headers['set-cookie'], undefined)
  advance(day + minute)
  assert.equal((await first.request('GET', '/board')).statusCode, 401)
  assert.equal((await second.request('GET', '/session')).statusCode, 200)
  assert.equal(await login(first, sent, 'name@example.com'), id)
  assert.equal((await first.request('POST', '/session/revoke-others')).statusCode, 200)
  assert.equal((await second.request('GET', '/session')).statusCode, 401)
  assert.equal((await other.request('GET', '/session')).statusCode, 200)
  advance(minute)
  assert.equal(await login(second, sent, 'name@example.com'), id)
  assert.equal((await first.request('DELETE', '/session', undefined, { 'x-orbitree-account': otherId })).statusCode, 401)
  assert.equal((await first.request('DELETE', '/session')).statusCode, 200)
  assert.equal(first.cookies.has(authCookie), false)
  assert.equal((await first.request('GET', '/session')).statusCode, 401)
  assert.equal((await second.request('GET', '/session')).statusCode, 200)
  assert.equal((await other.request('GET', '/session')).statusCode, 200)
  assert.notEqual(await login(first, sent, 'other@example.net'), otherId)
})
