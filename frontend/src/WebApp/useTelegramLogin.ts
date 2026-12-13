import { onMounted, ref } from 'vue'

interface TelegramLogin {
  user: { id: number; firstName: string; username?: string }
  isNew: boolean
  isAdmin: boolean
}

export function useTelegramLogin(initData: string) {
  const profile = ref<TelegramLogin>()
  const status = ref<'outside' | 'loading' | 'ready' | 'error'>(initData ? 'loading' : 'outside')
  const errorMessage = ref('')

  async function login() {
    if (!initData) return
    status.value = 'loading'

    try {
      const response = await fetch('/api/telegram/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData }),
      })

      if (!response.ok) {
        errorMessage.value = response.status === 401
          ? 'Не удалось подтвердить вход. Закрой и снова открой Orbitree в Telegram.'
          : 'Сервер входа недоступен. Попробуй ещё раз чуть позже.'
        status.value = 'error'
        return
      }

      profile.value = await response.json() as TelegramLogin
      status.value = 'ready'
    } catch {
      errorMessage.value = 'Не удалось связаться с сервером. Попробуй ещё раз.'
      status.value = 'error'
    }
  }

  onMounted(login)

  return { profile, status, errorMessage, login }
}
