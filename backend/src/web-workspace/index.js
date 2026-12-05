import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { createWebWorkspaceRepository } from './repository.js'
import { hasUniqueBoardIds, requestEmailBody, saveBoardBody, verifyEmailBody } from './schemas.js'
import { createTelegramLogin } from './telegram-login.js'

const minute = 60_000
const hour = 60 * minute
const sessionLifetime = 7 * 24 * hour
const sessionCookieRetention = 400 * 24 * hour
const codeLifetime = 10 * minute
const challengeLifetime = 30 * minute
const telegramLoginLifetime = 5 * minute
const emailRouteOptions = { bodyLimit: 1024, handlerTimeout: 12_000 }
const mailConcurrency = 3
const sessionCookie = '__Host-orbitree-web'
const challengeCookie = (id) => `__Host-orbitree-code-${id}`
const telegramCookie = (state) => `__Host-orbitree-telegram-${state}`
const tokenFormat = /^[A-Za-z0-9_-]{43}$/

function randomToken() {
  return randomBytes(32).toString('base64url')
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex')
}

function hmac(key, value) {
  return createHmac('sha256', key).update(value).digest('hex')
}

function cookieToken(request, name) {
  const cookie = (request.headers.cookie ?? '').split(';').map(value => value.trim())
    .find(value => value.startsWith(`${name}=`))
  const token = cookie?.slice(name.length + 1)
  return token && tokenFormat.test(token) ? token : undefined
}

function setCookie(reply, name, token, lifetime) {
  reply.header('Set-Cookie', `${name}=${token}; Max-Age=${lifetime / 1000}; Path=/; Secure; HttpOnly; SameSite=Lax`)
}

function normalizeEmail(raw) {
  const email = raw.trim().toLowerCase()
  const [local, domain, extra] = email.split('@')
  if (email.length > 254 || !domain || extra !== undefined || local.length > 64
    || !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) || local.startsWith('.') || local.endsWith('.')
    || local.includes('..') || !domain.includes('.') || !domain.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null
  return email
}

function publicHost(host, protocol) {
  if (!host || /[^\w.:[\]-]/.test(host)) return
  try { return new URL(`${protocol}//${host}`).host } catch { /* Invalid Host header. */ }
}

function sameOrigin(request) {
  try {
    const origin = new URL(request.headers.origin)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    return origin.origin === request.headers.origin
      && origin.host === publicHost(request.headers.host, origin.protocol)
      && (origin.protocol === 'https:' || (local && origin.protocol === 'http:'))
  } catch {
    return false
  }
}

function reject(reply, status, error) {
  return reply.code(status).send({ error })
}

function rateLimited(reply, retryAt, now) {
  reply.header('Retry-After', String(Math.max(1, Math.ceil((retryAt - now) / 1000))))
  return reject(reply, 429, 'rate_limited')
}

export async function registerWebWorkspace(app, {
  dbPath = process.env.WEB_WORKSPACE_DB_PATH || 'web-data/web-workspaces.sqlite',
  emailKey = process.env.WEB_WORKSPACE_EMAIL_KEY,
  codeKey = process.env.WEB_WORKSPACE_CODE_KEY,
  now = Date.now,
  sendCode,
  telegram,
} = {}) {
  if (sendCode && (!emailKey || !codeKey || Buffer.byteLength(emailKey) < 32 || Buffer.byteLength(codeKey) < 32 || emailKey === codeKey)) {
    throw new Error('Configure independent WEB_WORKSPACE_EMAIL_KEY and WEB_WORKSPACE_CODE_KEY (at least 32 bytes each)')
  }
  const telegramOptions = telegram ?? (!sendCode && {
    clientId: process.env.WEB_WORKSPACE_TELEGRAM_CLIENT_ID,
    clientSecret: process.env.WEB_WORKSPACE_TELEGRAM_CLIENT_SECRET,
    redirectUri: process.env.WEB_WORKSPACE_TELEGRAM_REDIRECT_URI,
    subjectKey: process.env.WEB_WORKSPACE_TELEGRAM_SUBJECT_KEY,
  })
  const telegramLogin = telegramOptions ? createTelegramLogin(telegramOptions) : undefined
  const repository = createWebWorkspaceRepository(dbPath)
  let sending = 0
  function sweep() {
    try {
      repository.cleanup(now(), hour)
    } catch {
      app.log.warn('Web workspace cleanup failed')
    }
  }
  sweep()
  const cleanup = setInterval(sweep, minute)
  cleanup.unref()
  app.addHook('onClose', async () => {
    clearInterval(cleanup)
    repository.close()
  })

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (['POST', 'PUT', 'DELETE'].includes(request.method) && !sameOrigin(request)) {
      return reject(reply, 403, 'invalid_origin')
    }
  })
  app.setErrorHandler((error, _request, reply) => {
    if (error.statusCode === 413) return reject(reply, 413, 'request_too_large')
    if (error.statusCode >= 400 && error.statusCode < 500) return reject(reply, error.statusCode, 'invalid_request')
    app.log.error('Web workspace request failed')
    return reject(reply, 503, 'workspace_unavailable')
  })

  function loginAdmission(kind, perSource, total, key = codeKey) {
    return async (request, reply) => {
      const time = now()
      const source = hmac(key, `source:${request.ip}`)
      const retryAt = repository.transaction(() => repository.chargeLimits([
        { scope: `${kind}-global-short`, key: '', window: minute, max: total },
        { scope: `${kind}-source`, key: source, window: minute, max: perSource },
      ], time))
      if (retryAt) return rateLimited(reply, retryAt, time)
    }
  }

  function sessionToken(request) {
    const token = cookieToken(request, sessionCookie)
    return token && hash(token)
  }

  function getSession(request, tokenHash, time) {
    const session = repository.getSession(tokenHash, time)
    const expected = request.headers['x-orbitree-account']
    if (session && (expected === undefined || expected === session.account_id)) return session
  }

  function openSession(loginKey, previousToken, time) {
    const token = randomToken()
    const accountId = repository.openSession(loginKey, randomUUID(), hash(token), time + sessionLifetime, previousToken)
    return { accountId, token }
  }

  function boardOperation(request, reply, perform) {
    const time = now()
    const tokenHash = sessionToken(request)
    const outcome = repository.transaction(() => {
      const session = getSession(request, tokenHash, time)
      if (!session) return { error: 'session_required', status: 401 }
      const result = perform(session.account_id, time)
      if ('error' in result) return result
      repository.extendSession(tokenHash, time + sessionLifetime)
      return result
    })
    if ('error' in outcome) return reject(reply, outcome.status, outcome.error)
    return outcome
  }

  app.get('/status', async () => ({ enabled: true }))

  if (telegramLogin) {
    app.post('/auth/telegram/start', {
      bodyLimit: 1024,
      onRequest: [
        async (request, reply) => {
          if (request.headers.origin !== telegramLogin.redirect.origin) return reject(reply, 403, 'invalid_origin')
        },
        loginAdmission('telegram-start', 15, 300, telegramLogin.subjectKey),
      ],
    }, async (request, reply) => {
      const state = randomToken()
      const binding = randomToken()
      repository.prepareTelegramLogin(hash(state), hash(binding), now() + telegramLoginLifetime)
      setCookie(reply, telegramCookie(state), binding, telegramLoginLifetime)
      return { url: telegramLogin.authorize(state, binding) }
    })

    app.get('/auth/telegram/callback', { logLevel: 'silent', exposeHeadRoute: false, handlerTimeout: 12_000 }, async (request, reply) => {
      reply.header('Referrer-Policy', 'no-referrer')
      const fail = () => reply.redirect('/?telegram_login=error', 303)
      if (publicHost(request.headers.host, telegramLogin.redirect.protocol) !== telegramLogin.redirect.host) return fail()
      const { state, code, error } = request.query
      if (typeof state !== 'string' || !tokenFormat.test(state)) return fail()
      const cookie = telegramCookie(state)
      const binding = cookieToken(request, cookie)
      if (!binding || !repository.consumeTelegramLogin(hash(state), hash(binding), now())) return fail()

      setCookie(reply, cookie, '', 0)
      if (error !== undefined || typeof code !== 'string' || !code || code.length > 2048) return fail()
      let loginKey
      try {
        loginKey = await telegramLogin.loginKey(code, state, binding, now)
      } catch {
        return fail()
      }

      const time = now()
      const previousToken = sessionToken(request)
      const result = repository.transaction(() => {
        const session = repository.getSession(previousToken, time)
        if (session && session.login_key !== loginKey) return null
        return openSession(loginKey, previousToken, time)
      })
      if (!result) return fail()
      setCookie(reply, sessionCookie, result.token, sessionCookieRetention)
      return reply.redirect('/', 303)
    })
  }

  if (sendCode) app.post('/auth/email/request', {
    ...emailRouteOptions, onRequest: loginAdmission('send', 10, 300), schema: { body: requestEmailBody },
  }, async (request, reply) => {
    const email = normalizeEmail(request.body.email)
    if (!email) return reject(reply, 400, 'invalid_email')
    const time = now()
    const emailHash = hmac(emailKey, email)
    const source = hmac(codeKey, `source:${request.ip}`)
    const previousId = request.body.requestId
    const requestId = previousId ?? randomUUID()
    const browserToken = previousId ? cookieToken(request, challengeCookie(requestId)) : randomToken()
    if (!browserToken) return reject(reply, 400, 'invalid_request')
    const browserHash = hash(browserToken)
    const tokenHash = sessionToken(request)

    const reservation = repository.transaction(() => {
      const session = repository.getSession(tokenHash, time)
      if (session && session.login_key !== emailHash) return { error: 'session_active', status: 409 }
      const blocked = repository.blockedUntil(emailHash, source, time)
      if (blocked) return { retryAt: blocked }
      if (sending >= mailConcurrency) return { retryAt: time + 5000 }
      const prior = previousId && repository.getChallenge(previousId, browserHash, time)
      if (previousId && (!prior || prior.email_key !== emailHash || prior.status === 'consumed')) {
        return { error: 'invalid_request', status: 400 }
      }
      const retryAt = repository.chargeLimits([
        { scope: 'send-global', key: '', window: hour, max: 200 },
        { scope: 'send-address-hour', key: emailHash, window: hour, max: 5 },
        { scope: 'send-address-minute', key: emailHash, window: minute, max: 1 },
      ], time)
      if (retryAt) return { retryAt }
      let code
      let codeHash
      do {
        code = String(randomInt(1_000_000)).padStart(6, '0')
        codeHash = hmac(codeKey, `code:${requestId}:${code}`)
      } while (codeHash === prior?.code_hash)
      repository.reserveChallenge(requestId, emailHash, browserHash, codeHash, time + codeLifetime, time + challengeLifetime)
      return { code, codeHash }
    })
    if ('retryAt' in reservation) return rateLimited(reply, reservation.retryAt, time)
    if ('error' in reservation) return reject(reply, reservation.status, reservation.error)

    sending += 1
    try {
      await sendCode({ email: request.body.email.trim(), code: reservation.code })
    } catch {
      repository.setChallengeStatus(requestId, reservation.codeHash, 'invalid')
      return reject(reply, 503, 'mail_unavailable')
    } finally {
      sending -= 1
    }
    repository.setChallengeStatus(requestId, reservation.codeHash, 'active')
    setCookie(reply, challengeCookie(requestId), browserToken, challengeLifetime)
    return { requestId }
  })

  if (sendCode) app.post('/auth/email/verify', {
    ...emailRouteOptions, onRequest: loginAdmission('verify', 30, 1200), schema: { body: verifyEmailBody },
  }, async (request, reply) => {
    const { requestId, code } = request.body
    const browserToken = cookieToken(request, challengeCookie(requestId))
    if (!browserToken) return reject(reply, 401, 'invalid_code')
    const time = now()
    const source = hmac(codeKey, `source:${request.ip}`)
    const browserHash = hash(browserToken)
    const codeHash = hmac(codeKey, `code:${requestId}:${code}`)
    const previousToken = sessionToken(request)
    const result = repository.transaction(() => {
      const challenge = repository.getChallenge(requestId, browserHash, time)
      if (!challenge) return { error: 'invalid_code', status: 401 }
      const blocked = repository.blockedUntil(challenge.email_key, source, time)
      if (blocked) return { retryAt: blocked }
      if (challenge.status !== 'active' || challenge.expires_at <= time) return { error: 'invalid_code', status: 401 }
      const session = repository.getSession(previousToken, time)
      if (session && session.login_key !== challenge.email_key) return { error: 'session_active', status: 409 }
      if (!timingSafeEqual(Buffer.from(codeHash, 'hex'), Buffer.from(challenge.code_hash, 'hex'))) {
        const retryAt = repository.failCode(challenge.email_key, source, time, hour)
        if (!retryAt) return { error: 'invalid_code', status: 401 }
        repository.setChallengeStatus(requestId, challenge.code_hash, 'invalid')
        return { retryAt }
      }
      repository.consumeChallenge(requestId)
      return openSession(challenge.email_key, previousToken, time)
    })
    if ('retryAt' in result) return rateLimited(reply, result.retryAt, time)
    if ('error' in result) return reject(reply, result.status, result.error)
    // Board requests extend the database deadline without letting late responses reset another tab's cookie.
    setCookie(reply, sessionCookie, result.token, sessionCookieRetention)
    setCookie(reply, challengeCookie(requestId), '', 0)
    return { accountId: result.accountId }
  })

  app.get('/session', async (request, reply) => {
    const session = getSession(request, sessionToken(request), now())
    if (!session) return reject(reply, 401, 'session_required')
    return { accountId: session.account_id }
  })

  app.delete('/session', async (request, reply) => {
    const tokenHash = sessionToken(request)
    const revoked = repository.transaction(() => {
      if (!getSession(request, tokenHash, now())) return false
      repository.revoke(tokenHash)
      return true
    })
    if (!revoked) return reject(reply, 401, 'session_required')
    setCookie(reply, sessionCookie, '', 0)
    return { ok: true }
  })

  app.post('/session/revoke-others', async (request, reply) => {
    const tokenHash = sessionToken(request)
    const revoked = repository.transaction(() => {
      const session = getSession(request, tokenHash, now())
      if (!session) return false
      repository.revokeOthers(session.account_id, tokenHash)
      return true
    })
    if (!revoked) return reject(reply, 401, 'session_required')
    return { ok: true }
  })

  app.get('/board', async (request, reply) =>
    boardOperation(request, reply, accountId => repository.getBoard(accountId)))

  app.put('/board', { schema: { body: saveBoardBody } }, async (request, reply) =>
    boardOperation(request, reply, (accountId, time) => {
      const { revision, data } = request.body
      if (!hasUniqueBoardIds(data)) return { error: 'invalid_snapshot', status: 400 }
      if (!repository.saveBoard(accountId, revision, data, time)) return { error: 'revision_conflict', status: 409 }
      return { revision: revision + 1 }
    }))
}
