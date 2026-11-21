import { onMounted, onUnmounted, ref } from 'vue'

type Theme = 'dark' | 'light'
export const backgrounds = [
  { id: 'space', label: 'Космос' },
  { id: 'forest', label: 'Ночной лес' },
  { id: 'mist', label: 'Светлый туман' },
] as const
type Background = typeof backgrounds[number]['id'] | 'plain' | 'custom'
export type { Theme as AppearanceTheme, Background as AppearanceBackground }

const settingsKey = 'orbitree:appearance'
const imageKey = 'graph-background'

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
  const background = ref<Background>('space')
  const imageUrl = ref('')
  const error = ref('')
  const busy = ref(false)
  let disposed = false

  function save() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({ theme: theme.value, background: background.value }))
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
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as Partial<{ theme: Theme; background: Background }>
      if (saved.theme === 'light' || saved.theme === 'dark') theme.value = saved.theme
      const choice = saved.background
      if (choice && (choice === 'plain' || choice === 'custom' || backgrounds.some(item => item.id === choice))) background.value = choice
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

  return { theme, background, imageUrl, error, busy, setTheme, setBackground, upload }
}
