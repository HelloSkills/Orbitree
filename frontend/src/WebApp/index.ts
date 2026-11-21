import WebApp from '@twa-dev/sdk'
import { onMounted, ref } from 'vue'

const profileKey = 'orbitree:telegram-user'
let initialized = false

export function useTelegramWebApp() {
  const userInfo = WebApp.initData ? WebApp.initDataUnsafe.user : undefined
  const profileSaved = ref(false)

  onMounted(() => {
    if (!WebApp.initData) return

    if (userInfo) {
      try {
        localStorage.setItem(profileKey, JSON.stringify(userInfo))
        profileSaved.value = true
      } catch {
        // Telegram can restrict browser storage. Keep the profile available for this session.
      }
    }

    if (initialized) return
    initialized = true
    WebApp.ready()

    try {
      if (WebApp.isVersionAtLeast('8.0')) {
        WebApp.onEvent('fullscreenFailed', () => WebApp.expand())
        WebApp.requestFullscreen()
      } else {
        WebApp.expand()
      }
    } catch {
      WebApp.expand()
    }

    if (WebApp.isVersionAtLeast('7.7')) WebApp.disableVerticalSwipes()
  })

  return { userInfo, profileSaved }
}
