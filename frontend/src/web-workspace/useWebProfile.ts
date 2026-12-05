import { onBeforeUnmount, onMounted, ref } from 'vue'
import { hasGuestNotes } from './storage'

const api = '/api/web-workspace'
const accountKey = 'orbitree:web-account'
const guestKey = 'orbitree:web-guest'
const enabledKey = 'orbitree:web-enabled'
const telegramOrigin = 'https://oauth.telegram.org'
const telegramLoginFailure = 'Не удалось войти через Telegram. Попробуйте ещё раз.'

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

function takeTelegramCallbackError() {
  const url = new URL(window.location.href)
  const result = url.searchParams.get('telegram_login')
  if (result === null) return false
  url.searchParams.delete('telegram_login')
  window.history.replaceState(window.history.state, '', url)
  return result === 'error'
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
  if (body?.error === 'session_active') return 'В этом браузере уже открыт аккаунт.'
  return fallback
}

export type ProfilePanel = 'login' | 'guest' | 'guest-notes' | 'profile' | 'import'
type Board = { kind: 'guest' } | { kind: 'account'; id: string }

export function useWebProfile() {
  const enabled = ref<boolean>()
  const board = ref<Board>()
  const panel = ref<ProfilePanel>()
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const guestNotesUnknown = ref(false)
  let guestAccepted = readLocal(guestKey) === '1'
  let signInRequired = false
  let telegramCallbackFailed = false
  let generation = 0
  let initialSessionPending = true
  let checking = false
  let refreshQueued = false
  let active = true

  function show(next?: ProfilePanel) {
    panel.value = next
    error.value = ''
    notice.value = ''
  }

  function signIn() {
    show('login')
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
    initialSessionPending = false
    telegramCallbackFailed = false
    enabled.value = false
    writeLocal(enabledKey, '0')
    if (board.value?.kind !== 'guest') {
      board.value = { kind: 'guest' }
      show()
    }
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
      const session = await request('/session')
      if (!current()) return
      if (session.status === 404) {
        disable()
        return
      }
      if (session.status === 401) {
        initialSessionPending = false
        const wasAccount = board.value?.kind === 'account' || Boolean(readLocal(accountKey))
        enabled.value = true
        writeLocal(enabledKey, '1')
        writeLocal(accountKey, null)
        if (wasAccount) signInRequired = true
        if (signInRequired || !guestAccepted) {
          board.value = undefined
          if (wasAccount || !panel.value || panel.value === 'profile' || panel.value === 'import') {
            signIn()
            if (wasAccount) notice.value = 'Войдите снова, чтобы открыть доску аккаунта.'
          }
        } else if (board.value?.kind !== 'guest') {
          board.value = { kind: 'guest' }
          show()
        }
        if (telegramCallbackFailed) {
          telegramCallbackFailed = false
          signIn()
          error.value = telegramLoginFailure
        }
      } else if (session.ok) {
        const profile = await session.json() as { accountId?: string }
        if (!current()) return
        if (!profile.accountId) throw new Error('Invalid profile')
        initialSessionPending = false
        telegramCallbackFailed = false
        enabled.value = true
        writeLocal(enabledKey, '1')
        setAccount(profile.accountId)
      } else {
        unavailable()
      }
    } catch {
      if (current()) unavailable()
    } finally {
      checking = false
      if (refreshQueued && !busy.value) void refresh()
    }
  }

  function connectionEvent() {
    if (initialSessionPending) void refresh()
  }
  function storageEvent(event: StorageEvent) {
    if (event.key === accountKey) void refresh()
    if (event.key === guestKey) guestAccepted = event.newValue === '1'
  }
  onMounted(() => {
    telegramCallbackFailed = takeTelegramCallbackError()
    void refresh()
    window.addEventListener('online', connectionEvent)
    window.addEventListener('storage', storageEvent)
  })
  onBeforeUnmount(() => {
    active = false
    generation++
    window.removeEventListener('online', connectionEvent)
    window.removeEventListener('storage', storageEvent)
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

  async function startTelegramLogin(current: () => boolean) {
    const response = await request('/auth/telegram/start', { method: 'POST' })
    if (!current()) return
    if (response.status === 404) return disable()
    if (!response.ok) {
      const message = await failure(response, telegramLoginFailure)
      if (current()) error.value = message
      if (current() && response.status === 409) void refresh()
      return
    }
    const result = await response.json() as { url?: string }
    if (!current()) return
    if (typeof result.url !== 'string') throw new Error('Missing Telegram authorization URL')
    const url = new URL(result.url)
    if (url.origin !== telegramOrigin || url.pathname !== '/auth' || url.username || url.password) {
      throw new Error('Unexpected Telegram authorization URL')
    }
    window.location.assign(url.href)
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
      if (current()) await startTelegramLogin(current)
    }, telegramLoginFailure)
  }

  function continueSignIn() {
    return run(startTelegramLogin, telegramLoginFailure)
  }

  function requireSignIn() {
    generation++
    signInRequired = true
    board.value = undefined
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
        writeLocal(accountKey, null)
        signIn()
      } else {
        notice.value = 'Сеансы на остальных устройствах завершены.'
      }
    }, fallback)
  }

  return {
    enabled, board, panel, busy, error, notice, guestNotesUnknown,
    show, signIn, disable, requireSignIn, enterGuest, begin, continueSignIn, manageSession,
  }
}
