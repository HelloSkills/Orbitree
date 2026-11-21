import WebApp from '@twa-dev/sdk'
import { onMounted } from 'vue'

let initialized = false

export function useTelegramWebApp() {
  const initData = WebApp.initData

  onMounted(() => {
    if (!initData || initialized) return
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

  return { initData }
}
