import { createHash, createHmac } from 'node:crypto'
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose'

const issuer = 'https://oauth.telegram.org'
const callbackPath = '/api/web-workspace/auth/telegram/callback'

export function createTelegramLogin({ clientId, clientSecret, redirectUri, subjectKey, fetch: fetchTelegram = fetch }) {
  if (typeof clientId !== 'string' || !/^\d+$/.test(clientId) || !clientSecret || !subjectKey || Buffer.byteLength(subjectKey) < 32) {
    throw new Error('Configure WEB_WORKSPACE_TELEGRAM_CLIENT_ID, WEB_WORKSPACE_TELEGRAM_CLIENT_SECRET and WEB_WORKSPACE_TELEGRAM_SUBJECT_KEY (at least 32 bytes)')
  }
  let redirect
  try { redirect = new URL(redirectUri) } catch { /* Report the configuration error without exposing the value. */ }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(redirect?.hostname)
  if (!redirect || (redirect.protocol !== 'https:' && !(loopback && redirect.protocol === 'http:'))
    || redirect.href !== redirect.origin + callbackPath) {
    throw new Error('Configure WEB_WORKSPACE_TELEGRAM_REDIRECT_URI with the Telegram callback URL')
  }

  const jwks = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer), {
    [customFetch]: fetchTelegram,
    timeoutDuration: 4000,
  })

  function verifier(state, binding) {
    return createHmac('sha256', subjectKey).update(`telegram-pkce:${state}:${binding}`).digest('base64url')
  }

  function authorize(state, binding) {
    const challenge = createHash('sha256').update(verifier(state, binding)).digest('base64url')
    const url = new URL('/auth', issuer)
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect.href,
      response_type: 'code',
      scope: 'openid',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
    return url.href
  }

  async function loginKey(code, state, binding, now) {
    const response = await fetchTelegram(new URL('/token', issuer).href, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirect.href,
        client_id: clientId,
        code_verifier: verifier(state, binding),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('Telegram rejected the token exchange')
    }

    const { id_token: token } = await response.json()
    if (typeof token !== 'string' || token.length > 16_384) throw new Error('Invalid Telegram ID token')
    const { payload } = await jwtVerify(token, jwks, {
      algorithms: ['RS256'],
      issuer,
      audience: clientId,
      requiredClaims: ['sub', 'iat', 'exp'],
      maxTokenAge: '10 minutes',
      currentDate: new Date(now()),
    })
    if (typeof payload.sub !== 'string' || !/^[\x20-\x7e]{1,255}$/.test(payload.sub)
      || (Array.isArray(payload.aud) && payload.aud.length !== 1)
      || (payload.azp !== undefined && payload.azp !== clientId)) {
      throw new Error('Invalid Telegram ID token claims')
    }
    return `telegram:${createHmac('sha256', subjectKey).update(JSON.stringify([issuer, clientId, payload.sub])).digest('hex')}`
  }

  return { redirect, authorize, loginKey, subjectKey }
}
