import { onMounted, onBeforeUnmount } from 'vue'

interface TelegramWebApp {
  isFullscreen: boolean
  isVersionAtLeast(version: string): boolean
  ready(): void
  expand(): void
  requestFullscreen(): void
  disableVerticalSwipes(): void
  setBackgroundColor(color: string): void
  setHeaderColor(color: string): void
  setBottomBarColor(color: string): void
  onEvent(event: string, handler: () => void): void
  offEvent(event: string, handler: () => void): void
}

try { sessionStorage.removeItem('initParams') } catch { /* browser storage may be disabled */ }
try {
  if (location.hash.includes('tgWebAppData=')) history.replaceState(history.state, '', `${location.pathname}${location.search}`)
} catch { /* the current document URL may not be mutable */ }

function getTelegramWebApp() {
  return (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp
}

let initialized = false

// Match the native WebView backing and bottom bar to the app instead of showing
// Telegram's chat wallpaper at the edges during fullscreen/rotation.
export function setTelegramSurfaceColors(header: string, canvas: string) {
  const webApp = getTelegramWebApp()
  if (!webApp) return
  const toHex = (color: string): `#${string}` | undefined => {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color as `#${string}`
    const rgb = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!rgb) return undefined
    return `#${rgb.slice(1, 4).map(channel => Number(channel).toString(16).padStart(2, '0')).join('')}`
  }
  const canvasHex = toHex(canvas)
  const headerHex = toHex(header)
  if (canvasHex && webApp.isVersionAtLeast('6.1')) webApp.setBackgroundColor(canvasHex)
  if (headerHex && webApp.isVersionAtLeast('6.9')) webApp.setHeaderColor(headerHex)
  if (canvasHex && webApp.isVersionAtLeast('7.10')) webApp.setBottomBarColor(canvasHex)
}

export function useTelegramWebApp() {
  const webApp = getTelegramWebApp()
  document.documentElement.dataset.telegramApp = String(Boolean(webApp))
  const syncFullscreen = () => {
    document.documentElement.dataset.telegramFullscreen = String(Boolean(webApp?.isFullscreen))
  }
  const expand = () => webApp?.expand()

  onMounted(() => {
    if (!webApp || initialized) return
    initialized = true
    setTelegramSurfaceColors('#191925', '#12121e')
    webApp.ready()
    syncFullscreen()

    try {
      if (webApp.isVersionAtLeast('8.0')) {
        webApp.onEvent('fullscreenChanged', syncFullscreen)
        webApp.onEvent('fullscreenFailed', expand)
        webApp.requestFullscreen()
      } else {
        webApp.expand()
      }
    } catch {
      webApp.expand()
    }

    if (webApp.isVersionAtLeast('7.7')) webApp.disableVerticalSwipes()
  })

  onBeforeUnmount(() => {
    webApp?.offEvent('fullscreenChanged', syncFullscreen)
    webApp?.offEvent('fullscreenFailed', expand)
    delete document.documentElement.dataset.telegramFullscreen
    delete document.documentElement.dataset.telegramApp
    initialized = false
  })

}
