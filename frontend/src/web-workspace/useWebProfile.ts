import { onBeforeUnmount, onMounted, ref } from 'vue'
import { hasGuestNotes } from './storage'

const api = '/api/web-workspace'
const accountKey = 'orbitree:web-account'
const guestKey = 'orbitree:web-guest'
const enabledKey = 'orbitree:web-enabled'

function readLocal(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { /* The current tab can still use the server session. */ }
}

function request(path: string, options?: RequestInit) {
  return fetch(api + path, { cache: 'no-store', signal: AbortSignal.timeout(8000), ...options })
}

function post(path: string, body: object) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(14_000),
  })
}

async function failure(response: Response, fallback: string) {
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'))
    if (seconds > 0) {
      const time = new Intl.DateTimeFormat('ru', { timeStyle: 'medium' }).format(Date.now() + seconds * 1000)
      return `Слишком много попыток. Попробуйте снова после ${time}.`
    }
    return 'Слишком много попыток. Попробуйте позже.'
  }
  const body = await response.json().catch(() => null) as { error?: string } | null
  if (body?.error === 'invalid_email') return 'Проверьте адрес почты.'
  if (body?.error === 'invalid_code') return 'Код неверный, просрочен или уже использован.'
  if (body?.error === 'invalid_request') return 'Запрос устарел. Укажите почту заново и запросите код.'
  if (body?.error === 'session_active') return 'В этом браузере уже открыт аккаунт.'
  return fallback
}

export type ProfilePanel = 'email' | 'guest' | 'guest-notes' | 'code' | 'profile' | 'import'
type Board = { kind: 'guest' } | { kind: 'account'; id: string }

export function useWebProfile() {
  const enabled = ref<boolean>()
  const board = ref<Board>()
  const panel = ref<ProfilePanel>()
  const email = ref('')
  const accountEmail = ref('')
  const code = ref('')
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const guestNotesUnknown = ref(false)
  const resendSeconds = ref(0)
  let guestAccepted = readLocal(guestKey) === '1'
  let signInRequired = false
  let requestId: string | undefined
  let resendAt = 0
  let generation = 0
  let checking = false
  let refreshQueued = false
  let active = true
  let refreshTimer: ReturnType<typeof setInterval>
  let clockTimer: ReturnType<typeof setInterval>

  function show(next?: ProfilePanel) {
    panel.value = next
    error.value = ''
    notice.value = ''
  }

  function signIn() {
    requestId = undefined
    code.value = ''
    show('email')
  }

  function setAccount(id: string) {
    signInRequired = false
    if (board.value?.kind !== 'account' || board.value.id !== id) {
      board.value = { kind: 'account', id }
      show()
    }
    writeLocal(accountKey, id)
  }

  function unavailable() {
    if (enabled.value !== undefined) return
    const id = readLocal(accountKey)
    const lastEnabled = readLocal(enabledKey)
    enabled.value = lastEnabled !== '0' && (Boolean(id) || lastEnabled === '1')
    if (enabled.value && id) setAccount(id)
    else if (!enabled.value || guestAccepted) board.value = { kind: 'guest' }
    else signIn()
  }

  function disable() {
    generation++
    enabled.value = false
    writeLocal(enabledKey, '0')
    if (board.value?.kind !== 'guest') {
      board.value = { kind: 'guest' }
      show()
    }
    accountEmail.value = ''
    if (panel.value !== 'profile' && panel.value !== 'import') show()
  }

  async function refresh() {
    if (!active) return
    if (checking || busy.value) {
      refreshQueued = true
      return
    }
    refreshQueued = false
    checking = true
    const attempt = generation
    const current = () => active && generation === attempt
    try {
      const status = await request('/status')
      if (!current()) return
      if (status.status === 404) {
        disable()
        return
      }
      if (!status.ok || !(await status.json() as { enabled?: boolean }).enabled) {
        unavailable()
        return
      }
      if (!current()) return
      const session = await request('/session')
      if (!current()) return
      if (session.status === 401) {
        const wasAccount = board.value?.kind === 'account' || Boolean(readLocal(accountKey))
        enabled.value = true
        writeLocal(enabledKey, '1')
        writeLocal(accountKey, null)
        if (wasAccount) signInRequired = true
        if (signInRequired || !guestAccepted) {
          board.value = undefined
          accountEmail.value = ''
          if (wasAccount || !panel.value || panel.value === 'profile' || panel.value === 'import') {
            signIn()
            if (wasAccount) notice.value = 'Войдите снова, чтобы открыть доску аккаунта.'
          }
        } else if (board.value?.kind !== 'guest') {
          board.value = { kind: 'guest' }
          show()
        }
      } else if (session.ok) {
        const profile = await session.json() as { accountId?: string }
        if (!current()) return
        if (!profile.accountId) throw new Error('Invalid profile')
        if (board.value?.kind !== 'account' || board.value.id !== profile.accountId) accountEmail.value = ''
        enabled.value = true
        writeLocal(enabledKey, '1')
        setAccount(profile.accountId)
      } else {
        if (enabled.value === undefined) writeLocal(enabledKey, '1')
        unavailable()
      }
    } catch {
      if (current()) unavailable()
    } finally {
      checking = false
      if (refreshQueued && !busy.value) void refresh()
    }
  }

  function connectionEvent() { void refresh() }
  function storageEvent(event: StorageEvent) {
    if (event.key === accountKey) void refresh()
    if (event.key === guestKey) guestAccepted = event.newValue === '1'
  }
  function visibilityEvent() {
    if (document.visibilityState === 'visible') void refresh()
  }

  onMounted(() => {
    void refresh()
    refreshTimer = setInterval(connectionEvent, 30_000)
    clockTimer = setInterval(() => {
      resendSeconds.value = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
    }, 1000)
    window.addEventListener('online', connectionEvent)
    window.addEventListener('storage', storageEvent)
    document.addEventListener('visibilitychange', visibilityEvent)
  })
  onBeforeUnmount(() => {
    active = false
    generation++
    clearInterval(refreshTimer)
    clearInterval(clockTimer)
    window.removeEventListener('online', connectionEvent)
    window.removeEventListener('storage', storageEvent)
    document.removeEventListener('visibilitychange', visibilityEvent)
  })

  async function run(action: (current: () => boolean) => Promise<void>, fallback: string) {
    if (busy.value) return
    const attempt = ++generation
    const current = () => active && generation === attempt
    busy.value = true
    error.value = ''
    notice.value = ''
    try { await action(current) } catch {
      if (current()) error.value = fallback
    } finally {
      busy.value = false
      if (refreshQueued && !checking) void refresh()
    }
  }

  function enterGuest() {
    signInRequired = false
    guestAccepted = true
    writeLocal(guestKey, '1')
    if (board.value?.kind !== 'guest') board.value = { kind: 'guest' }
    show()
  }

  async function sendCode(current: () => boolean, resend = false) {
    const response = await post('/auth/email/request', {
      email: email.value.trim(),
      ...(resend ? { requestId } : {}),
    })
    if (!current()) return
    if (response.status === 404) return disable()
    if (!response.ok) {
      const message = await failure(response, 'Не удалось отправить код. Попробуйте ещё раз.')
      if (current()) error.value = message
      if (current() && response.status === 409) void refresh()
      return
    }
    const result = await response.json() as { requestId?: string }
    if (!current()) return
    if (!result.requestId) throw new Error('Invalid request ID')
    requestId = result.requestId
    resendAt = Date.now() + 60_000
    resendSeconds.value = 60
    code.value = ''
    show('code')
    if (resend) notice.value = 'Новый код отправлен.'
  }

  function begin() {
    return run(async current => {
      guestNotesUnknown.value = false
      const needsWarning = await hasGuestNotes().catch(() => {
        if (current()) guestNotesUnknown.value = true
        return true
      })
      if (needsWarning) {
        if (current()) show('guest-notes')
        return
      }
      if (current()) await sendCode(current)
    }, 'Не удалось отправить код. Попробуйте ещё раз.')
  }

  function continueSignIn() {
    return run(current => sendCode(current), 'Не удалось отправить код. Попробуйте ещё раз.')
  }

  function resend() {
    if (resendSeconds.value || !requestId) return
    return run(current => sendCode(current, true), 'Не удалось отправить код. Попробуйте ещё раз.')
  }

  function verify() {
    return run(async current => {
      const response = await post('/auth/email/verify', { requestId, code: code.value.trim() })
      if (!current()) return
      if (response.status === 404) return disable()
      if (!response.ok) {
        const message = await failure(response, 'Не удалось проверить код. Попробуйте ещё раз.')
        if (current()) error.value = message
        if (current() && response.status === 409) void refresh()
        return
      }
      const result = await response.json() as {accountId?: string}
      if (!current()) return
      if (!result.accountId) throw new Error('Invalid profile')
      accountEmail.value = email.value.trim()
      email.value = ''
      code.value = ''
      requestId = undefined
      setAccount(result.accountId)
    }, 'Не удалось связаться с сервером. Попробуйте ещё раз.')
  }

  function requireSignIn() {
    generation++
    signInRequired = true
    board.value = undefined
    accountEmail.value = ''
    signIn()
    notice.value = 'Войдите снова, чтобы открыть доску аккаунта.'
    void refresh()
  }

  function manageSession(logout: boolean) {
    const fallback = logout ? 'Не удалось выйти из аккаунта.' : 'Не удалось завершить другие сеансы.'
    return run(async current => {
      if (board.value?.kind !== 'account') return
      const response = await request(logout ? '/session' : '/session/revoke-others', {
        method: logout ? 'DELETE' : 'POST',
        headers: { 'x-orbitree-account': board.value.id },
      })
      if (!current()) return
      if (response.status === 404) return disable()
      if (response.status === 401) return requireSignIn()
      if (!response.ok) {
        const message = await failure(response, fallback)
        if (current()) error.value = message
        return
      }
      if (logout) {
        signInRequired = true
        board.value = undefined
        accountEmail.value = ''
        writeLocal(accountKey, null)
        email.value = ''
        signIn()
      } else {
        notice.value = 'Сеансы на остальных устройствах завершены.'
      }
    }, fallback)
  }

  return {
    enabled, board, panel, email, accountEmail, code, busy, error, notice, guestNotesUnknown, resendSeconds,
    show, signIn, disable, requireSignIn, enterGuest, begin, continueSignIn, resend, verify, manageSession,
  }
}
