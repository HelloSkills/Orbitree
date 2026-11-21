import { onMounted, onUnmounted, ref } from 'vue'

type Theme = 'dark' | 'light'
export const backgrounds = [
  { id: 'space', label: 'Космос' },
  { id: 'plain', label: 'Без фона' },
] as const
type Background = typeof backgrounds[number]['id'] | 'custom'
export const palettes = [
  { id: 'standard', label: 'Стандартная' },
  { id: 'rose', label: 'Розовый кварц' },
  { id: 'neon', label: 'Неоновый импульс' },
  { id: 'blue', label: 'Лазурь' },
  { id: 'mono', label: 'Монохром' },
  { id: 'ember', label: 'Синий закат' },
] as const
export type AppearancePalette = typeof palettes[number]['id']
export type { Theme as AppearanceTheme, Background as AppearanceBackground }

const settingsKey = 'orbitree:appearance'
const imageKey = 'graph-background'
const defaultEdgeSpeed = 80
const defaultBreathingStrength = 8

function normalizeEdgeSpeed(value: number) {
  return Number.isFinite(value) ? Math.max(1, Math.min(100, Math.round(value))) : defaultEdgeSpeed
}

function imageStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('orbitree-appearance', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('images')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('images', mode)
      const request = action(tx.objectStore('images'))
      tx.oncomplete = () => { db.close(); resolve(request.result) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}

export function useAppearance() {
  const theme = ref<Theme>('dark')
  const palette = ref<AppearancePalette>('standard')
  const background = ref<Background>('space')
  const imageUrl = ref('')
  const error = ref('')
  const busy = ref(false)
  const animatedEdges = ref(true)
  const edgeSpeed = ref(defaultEdgeSpeed)
  const breathing = ref(true)
  const breathingStrength = ref(defaultBreathingStrength)
  const magneticField = ref(true)
  const testBlackHole = new URLSearchParams(window.location.search).get('blackhole') === '1'
  const blackHoleEnabled = ref(testBlackHole)
  let savedBlackHole = false
  let disposed = false

  function save() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({
        theme: theme.value, palette: palette.value, background: background.value,
        animatedEdges: animatedEdges.value, edgeSpeed: edgeSpeed.value,
        breathing: breathing.value, breathingStrength: breathingStrength.value, magneticField: magneticField.value,
        blackHoleEnabled: savedBlackHole,
      }))
    } catch {
      error.value = 'Настройки доступны только в текущем сеансе.'
    }
  }

  function setTheme(value: Theme) {
    error.value = ''
    theme.value = value
    save()
  }

  function setBackground(value: Background) {
    error.value = ''
    background.value = value
    save()
  }

  function setPalette(value: AppearancePalette) {
    error.value = ''
    palette.value = value
    save()
  }

  function setAnimatedEdges(value: boolean) {
    error.value = ''
    animatedEdges.value = value
    save()
  }

  function setEdgeSpeed(value: number) {
    error.value = ''
    edgeSpeed.value = normalizeEdgeSpeed(value)
    save()
  }

  function setBreathing(value: boolean) {
    error.value = ''
    breathing.value = value
    save()
  }

  function setBreathingStrength(value: number) {
    if (!Number.isFinite(value)) return
    error.value = ''
    breathingStrength.value = Math.max(0, Math.min(100, Math.round(value)))
    save()
  }

  function setMagneticField(value: boolean) {
    error.value = ''
    magneticField.value = value
    save()
  }

  function setBlackHoleEnabled(value: boolean) {
    error.value = ''
    blackHoleEnabled.value = value
    savedBlackHole = value
    save()
  }

  function showImage(file: Blob) {
    if (disposed) return
    if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
    imageUrl.value = URL.createObjectURL(file)
  }

  async function upload(file: File) {
    error.value = ''
    busy.value = true
    try {
      const preview = new Image()
      const url = URL.createObjectURL(file)
      try {
        preview.src = url
        await preview.decode()
      } catch {
        error.value = 'Это изображение не удалось открыть.'
        return
      } finally {
        URL.revokeObjectURL(url)
      }
      showImage(file)
      try {
        await imageStore('readwrite', store => store.put(file, imageKey))
        setBackground('custom')
      } catch {
        background.value = 'custom'
        error.value = 'Изображение доступно только в текущем сеансе.'
      }
    } finally {
      busy.value = false
    }
  }

  onMounted(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as Partial<{
        theme: Theme; palette: AppearancePalette; background: Background; animatedEdges: boolean; edgeSpeed: number
        breathing: boolean; breathingStrength: number; magneticField: boolean; blackHoleEnabled: boolean
      }>
      if (saved.theme === 'light' || saved.theme === 'dark') theme.value = saved.theme
      const savedPalette = palettes.find(item => item.id === saved.palette)
      if (savedPalette) palette.value = savedPalette.id
      const choice = saved.background
      if (choice && (choice === 'custom' || backgrounds.some(item => item.id === choice))) background.value = choice
      if (typeof saved.animatedEdges === 'boolean') animatedEdges.value = saved.animatedEdges
      if (typeof saved.edgeSpeed === 'number') edgeSpeed.value = normalizeEdgeSpeed(saved.edgeSpeed)
      if (typeof saved.breathing === 'boolean') breathing.value = saved.breathing
      if (typeof saved.magneticField === 'boolean') magneticField.value = saved.magneticField
      if (typeof saved.blackHoleEnabled === 'boolean') {
        savedBlackHole = saved.blackHoleEnabled
        if (!testBlackHole) blackHoleEnabled.value = savedBlackHole
      }
      if (typeof saved.breathingStrength === 'number' && Number.isFinite(saved.breathingStrength)) {
        breathingStrength.value = Math.max(0, Math.min(100, Math.round(saved.breathingStrength)))
      }
    } catch {
      // Use the defaults when browser preferences are unavailable.
    }
    try {
      const file = await imageStore<Blob | undefined>('readonly', store => store.get(imageKey))
      if (file && !imageUrl.value) showImage(file)
    } catch {
      // IndexedDB may be unavailable in the embedded browser.
    }
    if (background.value === 'custom' && !imageUrl.value && !busy.value) background.value = 'space'
  })

  onUnmounted(() => {
    disposed = true
    if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  })

  return {
    theme, palette, background, imageUrl, error, busy, animatedEdges, edgeSpeed, breathing, breathingStrength,
    magneticField, setTheme, setPalette, setBackground, setAnimatedEdges, setEdgeSpeed,
    setBreathing, setBreathingStrength, setMagneticField, blackHoleEnabled, setBlackHoleEnabled, upload,
  }
}
