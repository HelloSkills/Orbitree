import WebApp from '@twa-dev/sdk'
import { onMounted, onBeforeUnmount } from 'vue'

let initialized = false

// Match the native WebView backing and bottom bar to the app instead of showing
// Telegram's chat wallpaper at the edges during fullscreen/rotation.
export function setTelegramSurfaceColors(header: string, canvas: string) {
  if (!WebApp.initData) return
  const toHex = (color: string): `#${string}` | undefined => {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color as `#${string}`
    const rgb = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!rgb) return undefined
    return `#${rgb.slice(1, 4).map(channel => Number(channel).toString(16).padStart(2, '0')).join('')}`
  }
  const canvasHex = toHex(canvas)
  const headerHex = toHex(header)
  if (canvasHex && WebApp.isVersionAtLeast('6.1')) WebApp.setBackgroundColor(canvasHex)
  if (headerHex && WebApp.isVersionAtLeast('6.9')) WebApp.setHeaderColor(headerHex)
  if (canvasHex && WebApp.isVersionAtLeast('7.10')) WebApp.setBottomBarColor(canvasHex)
}

export function useTelegramWebApp() {
  const initData = WebApp.initData
  document.documentElement.dataset.telegramApp = String(Boolean(initData))
  const syncFullscreen = () => {
    document.documentElement.dataset.telegramFullscreen = String(Boolean(WebApp.isFullscreen))
  }
  const expand = () => WebApp.expand()

  onMounted(() => {
    if (!initData || initialized) return
    initialized = true
    setTelegramSurfaceColors('#191925', '#12121e')
    WebApp.ready()
    syncFullscreen()

    try {
      if (WebApp.isVersionAtLeast('8.0')) {
        WebApp.onEvent('fullscreenChanged', syncFullscreen)
        WebApp.onEvent('fullscreenFailed', expand)
        WebApp.requestFullscreen()
      } else {
        WebApp.expand()
      }
    } catch {
      WebApp.expand()
    }

    if (WebApp.isVersionAtLeast('7.7')) WebApp.disableVerticalSwipes()
  })

  onBeforeUnmount(() => {
    WebApp.offEvent('fullscreenChanged', syncFullscreen)
    WebApp.offEvent('fullscreenFailed', expand)
    delete document.documentElement.dataset.telegramFullscreen
    delete document.documentElement.dataset.telegramApp
    initialized = false
  })

  return { initData }
}
