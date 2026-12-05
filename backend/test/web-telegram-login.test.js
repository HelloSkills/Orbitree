import assert from 'node:assert/strict'
import { createHash, createHmac, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { buildApp } from '../src/app.js'

const issuer = 'https://oauth.telegram.org'
const origin = 'https://orbitree.example'
const prefix = '/api/web-workspace'
const startPath = prefix + '/auth/telegram/start'
const callbackPath = prefix + '/auth/telegram/callback'
const invalidLogin = '/?telegram_login=error'
const clientId = '12345'
const clientSecret = 'test-client-secret'
const sessionCookie = '__Host-orbitree-web'
const miniAppToken = 'test-mini-app-token'
const keyId = 'telegram-test-key'
const signing = generateKeyPairSync('rsa', { modulusLength: 2048 })
const wrongSigning = generateKeyPairSync('rsa', { modulusLength: 2048 })
const sampleBoard = {
  version: 1, savedAt: 123, completed: [], archived: [],
  topics: [{ id: 'group', title: 'Веб-доска', notes: [] }],
}

function idToken(claims, privateKey) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const input = `${encode({ alg: 'RS256', kid: keyId })}.${encode(claims)}`
  return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`
}

function harness(t, { logRequests = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'orbitree-web-telegram-test-'))
  const dbPath = join(dir, 'web-workspaces.sqlite')
  const apps = []
  const exchanged = []
  const codes = new Map()
  const log = []
  let time = Date.UTC(2026, 0, 1)

  async function fakeFetch(input, init) {
    const request = new Request(input, init)
    if (request.url === issuer + '/.well-known/jwks.json') {
      const key = { ...signing.publicKey.export({ format: 'jwk' }), kid: keyId, alg: 'RS256' }
      return Response.json({ keys: [key] })
    }
    assert.equal(request.url, issuer + '/token', 'OIDC exchanges only with the configured provider')
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.get('authorization'), 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'))
    const form = new URLSearchParams(await request.text())
    const code = form.get('code')
    const authorization = codes.get(code)
    exchanged.push(code)
    if (!authorization) return Response.json({ error: 'invalid_grant' }, { status: 400 })
    codes.delete(code)
    assert.equal(form.get('grant_type'), 'authorization_code')
    assert.equal(form.get('redirect_uri'), origin + callbackPath)
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), authorization.challenge)
    const seconds = Math.floor(time / 1000)
    const claims = {
      iss: issuer, aud: clientId, sub: authorization.subject, iat: seconds, exp: seconds + 300,
      ...authorization.claims,
    }
    return Response.json({
      token_type: 'Bearer', access_token: 'test-access-token',
      id_token: idToken(claims, (authorization.badSignature ? wrongSigning : signing).privateKey),
    })
  }

  function app(enabled = true) {
    const logger = logRequests ? { stream: new Writable({
      write(chunk, _, done) { log.push(String(chunk)); done() },
    }) } : false
    const server = buildApp({
      logger, botToken: miniAppToken, userDbPath: join(dir, 'mini-users.sqlite'),
      workspaceDbPath: join(dir, 'mini-workspaces.sqlite'), webWorkspaceEnabled: enabled,
      webWorkspace: { dbPath, now: () => time, telegram: {
        clientId, clientSecret, redirectUri: origin + callbackPath, subjectKey: 's'.repeat(32), fetch: fakeFetch,
      } },
    })
    apps.push(server)
    return server
  }

  function approve(url, { subject = '7', claims, badSignature = false } = {}) {
    const code = `test-authorization-code-${url.searchParams.get('state')}`
    codes.set(code, { subject, claims, badSignature, challenge: url.searchParams.get('code_challenge') })
    return code
  }

  function inspect(sql) {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try { return db.prepare(sql).get() } finally { db.close() }
  }

  t.after(async () => {
    for (const server of apps) await server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  return { app, approve, dbPath, exchanged, inspect, log, advance: (elapsed) => { time += elapsed } }
}

function browser(app, initialCookies = new Map(), ip = '192.0.2.1') {
  const cookies = new Map(initialCookies)
  async function request(method, url, payload, headers = {}) {
    const response = await app.inject({
      method, url, payload, remoteAddress: ip,
      headers: {
        host: new URL(origin).host, origin,
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        ...headers,
      },
    })
    for (const cookie of [response.headers['set-cookie'] ?? []].flat()) {
      const [pair] = cookie.split(';')
      const [name, value] = pair.split('=')
      if (value) cookies.set(name, value)
      else cookies.delete(name)
    }
    return response
  }

  async function start() {
    const response = await request('POST', startPath)
    assert.equal(response.statusCode, 200, response.body)
    const url = new URL(response.json().url)
    const query = url.searchParams
    assert.equal(url.origin + url.pathname, issuer + '/auth')
    assert.equal(query.get('client_id'), clientId)
    assert.equal(query.get('redirect_uri'), origin + callbackPath)
    assert.equal(query.get('response_type'), 'code')
    assert.equal(query.get('scope'), 'openid')
    assert.equal(query.get('code_challenge_method'), 'S256')
    assert.match(query.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/)
    assert.ok(query.get('state'))
    assert.equal(query.has('client_secret'), false)
    assert.equal(response.headers['cache-control'], 'no-store')
    assert.match([response.headers['set-cookie']].flat().join('; '), /Path=\/; Secure; HttpOnly; SameSite=Lax/)
    return url
  }

  function callback(url, code, params = {}) {
    const query = new URLSearchParams({ state: url.searchParams.get('state'), code, ...params })
    return request('GET', `${callbackPath}?${query}`)
  }

  async function session() {
    const response = await request('GET', prefix + '/session')
    assert.equal(response.statusCode, 200, response.body)
    return response.json().accountId
  }
  return { request, start, callback, cookies, session }
}

function signedMiniAppData() {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 7, first_name: 'Тест' }),
  })
  const check = [...fields.keys()].sort().map(key => `${key}=${fields.get(key)}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(miniAppToken).digest()
  fields.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
  return fields.toString()
}

test('Telegram web login is browser-bound and consumes its state before exchanging the code', async t => {
  const { app, approve, exchanged, inspect, log } = harness(t, { logRequests: true })
  const server = app()
  const client = browser(server)
  const forbidden = await client.request('POST', startPath, undefined, { origin: 'https://other.example' })
  assert.equal(forbidden.statusCode, 403)
  const authorization = await client.start()
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
  const code = approve(authorization)
  const noCookie = await browser(server).callback(authorization, code)
  assert.equal(noCookie.statusCode, 303)
  assert.equal(noCookie.headers.location, invalidLogin)
  assert.deepEqual(exchanged, [])

  const sameCookies = new Map(client.cookies)
  const parallel = await Promise.all([
    client.callback(authorization, code),
    browser(server, sameCookies).callback(authorization, code),
  ])
  assert.ok(parallel.every(response => response.statusCode === 303))
  assert.deepEqual(parallel.map(response => response.headers.location).sort(), ['/', invalidLogin])
  const success = parallel.find(response => response.headers.location === '/')
  assert.ok([success.headers['set-cookie']].flat().some(cookie =>
    /^__Host-orbitree-web=[A-Za-z0-9_-]+; Max-Age=\d+; Path=\/; Secure; HttpOnly; SameSite=Lax$/.test(cookie)))
  assert.equal(success.headers['cache-control'], 'no-store')
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 1)
  assert.equal(inspect('SELECT count(*) AS count FROM sessions').count, 1)
  assert.deepEqual(exchanged, [code])
  assert.equal((await browser(server, sameCookies).callback(authorization, code)).headers.location, invalidLogin)
  assert.deepEqual(exchanged, [code])
  assert.ok(log.length > 0, 'request logging was enabled for this check')
  const logged = log.join('')
  assert.doesNotMatch(logged, /test-authorization-code-|test-client-secret|test-access-token/)
  assert.ok(!logged.includes(authorization.searchParams.get('state')))
})

test('wrong provider claims, bad signatures, denial and expired login attempts cannot create web sessions', async t => {
  const { app, approve, advance, exchanged, inspect } = harness(t)
  const client = browser(app())
  for (const invalid of [
    { claims: { iss: 'https://other.example' } },
    { claims: { aud: 'other-client' } },
    { claims: { exp: 1 } },
    { claims: { sub: '' } },
    { badSignature: true },
  ]) {
    const authorization = await client.start()
    const response = await client.callback(authorization, approve(authorization, invalid))
    assert.equal(response.statusCode, 303)
    assert.equal(response.headers.location, invalidLogin)
    assert.equal(client.cookies.has(sessionCookie), false)
  }

  const denied = await client.start()
  const deniedResult = await client.callback(denied, '', {
    error: 'access_denied', redirect_uri: 'https://evil.example/',
  })
  assert.equal(deniedResult.statusCode, 303)
  assert.equal(deniedResult.headers.location, invalidLogin)

  const expired = await client.start()
  const expiredCode = approve(expired)
  advance(6 * 60_000)
  const expiredResult = await client.callback(expired, expiredCode)
  assert.equal(expiredResult.statusCode, 303)
  assert.equal(expiredResult.headers.location, invalidLogin)
  assert.equal(exchanged.length, 5)
  assert.equal(inspect('SELECT count(*) AS count FROM accounts').count, 0)
  assert.equal((await client.request('GET', prefix + '/session')).statusCode, 401)
})

test('Telegram identities reopen their web boards after restart and do not reach Mini App storage', async t => {
  const { app, approve, dbPath, inspect } = harness(t)
  const disabled = app(false)
  assert.equal((await browser(disabled).request('POST', startPath)).statusCode, 404)
  assert.equal(existsSync(dbPath), false)
  await disabled.close()

  const enabled = app()
  const first = browser(enabled)

  async function login(client, subject) {
    const authorization = await client.start()
    const result = await client.callback(authorization, approve(authorization, { subject }))
    assert.equal(result.statusCode, 303)
    assert.equal(result.headers.location, '/')
    return client.session()
  }

  assert.equal((await first.request('POST', prefix + '/auth/email/request', { email: 'test@example.com' })).statusCode, 404)
  const miniHeader = { 'x-telegram-init-data': signedMiniAppData() }
  const miniBoard = { savedAt: 456, topics: [], completed: [] }
  assert.equal((await first.request('PUT', '/api/workspace/', miniBoard, miniHeader)).statusCode, 200)
  assert.equal((await first.request('GET', prefix + '/board', undefined, miniHeader)).statusCode, 401)

  const firstId = await login(first, '7')
  assert.deepEqual((await first.request('GET', prefix + '/board')).json(), { data: null, revision: 0 })
  assert.equal((await first.request('PUT', prefix + '/board', { data: sampleBoard, revision: 0 })).statusCode, 200)
  assert.equal((await first.request('GET', '/api/workspace/')).statusCode, 401)
  assert.deepEqual((await first.request('GET', '/api/workspace/', undefined, miniHeader)).json(), { data: miniBoard })
  const loginKey = inspect('SELECT login_key FROM accounts').login_key
  assert.match(loginKey, /^telegram:[0-9a-f]{64}$/)
  await enabled.close()

  const restarted = app()
  const second = browser(restarted)
  const other = browser(restarted)
  assert.equal(await login(second, '7'), firstId)
  assert.deepEqual((await second.request('GET', prefix + '/board')).json(), { data: sampleBoard, revision: 1 })
  assert.equal(await browser(restarted, first.cookies).session(), firstId)
  assert.notEqual(await login(other, '8'), firstId)
  assert.deepEqual((await other.request('GET', prefix + '/board')).json(), { data: null, revision: 0 })
  assert.equal((await other.request('GET', prefix + '/board', undefined, { 'x-orbitree-account': firstId })).statusCode, 401)
  assert.deepEqual((await second.request('GET', '/api/workspace/', undefined, miniHeader)).json(), { data: miniBoard })
})

test('upgrading a v1 web database preserves the old board and keeps its email identity separate', async t => {
  const { app, approve, dbPath } = harness(t)
  const original = app()
  await original.ready()
  await original.close()

  const legacySessionToken = 'a'.repeat(43)
  const previous = new DatabaseSync(dbPath)
  try {
    // Reconstruct the v1 layout and seed the rows an email login left before this migration.
    previous.exec(`
      DROP TABLE telegram_login_attempts;
      ALTER TABLE accounts RENAME COLUMN login_key TO email_key;
      PRAGMA user_version = 1;
    `)
    previous.prepare('INSERT INTO accounts (id, email_key) VALUES (?, ?)').run('legacy', 'e'.repeat(64))
    previous.prepare('INSERT INTO boards (account_id, revision, snapshot) VALUES (?, ?, ?)')
      .run('legacy', 3, JSON.stringify(sampleBoard))
    previous.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
      .run(createHash('sha256').update(legacySessionToken).digest('hex'), 'legacy', Date.UTC(2026, 0, 2))
  } finally {
    previous.close()
  }

  const migrated = app()
  const legacy = browser(migrated, new Map([[sessionCookie, legacySessionToken]]))
  const telegram = browser(migrated)
  assert.equal(await legacy.session(), 'legacy')
  assert.deepEqual((await legacy.request('GET', prefix + '/board')).json(), { data: sampleBoard, revision: 3 })

  const bound = await legacy.start()
  assert.equal((await legacy.callback(bound, approve(bound))).headers.location, invalidLogin)
  assert.equal(await legacy.session(), 'legacy')
  const standalone = await telegram.start()
  assert.equal((await telegram.callback(standalone, approve(standalone))).headers.location, '/')
  assert.notEqual(await telegram.session(), 'legacy')
  assert.deepEqual((await telegram.request('GET', prefix + '/board')).json(), { data: null, revision: 0 })
})
