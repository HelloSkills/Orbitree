import { reactive, ref, watch } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import { standaloneNotes, topics, type DemoNote, type DemoTopic } from './demo'
import type { TreePreferences } from './useTreeOrder'
import { normalizeOrbitSlots, type OrbitSlots } from './orbit'

export interface WorkspaceData {
  topics: DemoTopic[]
  standaloneNotes?: DemoNote[]
  completed: string[]
  positions?: Record<string, XYPosition>
  savedAt: number
  treePreferences?: TreePreferences
  orbitSlots?: OrbitSlots
}

const databaseName = 'orbitree-workspaces'
const workspaceKey = 'workspace:local'

function storage<T>(key: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(databaseName, 1)
    opening.onupgradeneeded = () => {
      if (!opening.result.objectStoreNames.contains('workspaces')) opening.result.createObjectStore('workspaces')
    }
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const transaction = db.transaction('workspaces', mode)
      let request: IDBRequest
      try { request = action(transaction.objectStore('workspaces')) }
      catch (error) { transaction.abort(); db.close(); reject(error); return }
      let result: unknown
      request.addEventListener('success', () => { result = request.result }, { once: true })
      transaction.oncomplete = () => { db.close(); resolve(result as T) }
      request.onerror = () => reject(request.error)
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  })
}

function normalizeNote(note: DemoNote): DemoNote {
  const images = Array.isArray(note.images) ? note.images.filter(image => typeof image === 'string') : []
  if (!images.length && typeof note.image === 'string' && note.image) images.push(note.image)
  const { image: _legacyImage, ...rest } = note
  return { ...rest, images }
}

async function loadLocalWorkspace(): Promise<WorkspaceData | undefined> {
  const current = await storage<WorkspaceData | undefined>(workspaceKey, 'readonly', store => store.get(workspaceKey))
  const keys = await storage<IDBValidKey[]>(workspaceKey, 'readonly', store => store.getAllKeys())
  const legacyKeys = keys.filter((key): key is string => typeof key === 'string' && key.startsWith('user:'))

  let data = current
  if (!data && legacyKeys.length) {
    const legacyData = await Promise.all(legacyKeys.map(key =>
      storage<WorkspaceData | undefined>(key, 'readonly', store => store.get(key))))
    data = legacyData.filter((item): item is WorkspaceData => Boolean(item && Array.isArray(item.topics)))
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0]
    if (data) await storage(workspaceKey, 'readwrite', store => store.put(data, workspaceKey))
  }

  if (legacyKeys.length) {
    await storage(workspaceKey, 'readwrite', store => {
      const request = store.getAllKeys()
      request.addEventListener('success', () => {
        for (const key of request.result) {
          if (typeof key === 'string' && key.startsWith('user:')) store.delete(key)
        }
      }, { once: true })
      return request
    })
  }
  return data
}

export function useWorkspaceData() {
  const completed = reactive(new Set<string>())
  const savedPositions = ref<Record<string, XYPosition>>({})
  const saveError = ref('')
  const loaded = ref(false)
  const orbitSlots = ref<OrbitSlots>(normalizeOrbitSlots(undefined))
  const treePreferences = ref<TreePreferences>({ pinned: [], order: {} })
  let ready = false
  function apply(data: WorkspaceData) {
    orbitSlots.value = normalizeOrbitSlots(data.orbitSlots)
    treePreferences.value = { pinned: data.treePreferences?.pinned ?? [], order: data.treePreferences?.order ?? {} }
    savedPositions.value = data.positions ?? {}
    if (Array.isArray(data.topics)) topics.splice(0, topics.length, ...data.topics.map(topic => ({
      ...topic,
      notes: Array.isArray(topic.notes) ? topic.notes.map(normalizeNote) : [],
      text: typeof topic.text === 'string' ? topic.text : '',
      links: Array.isArray(topic.links) ? topic.links : [],
      images: Array.isArray(topic.images) ? topic.images : [],
    })))
    if (Array.isArray(data.standaloneNotes)) standaloneNotes.splice(0, standaloneNotes.length, ...data.standaloneNotes.map(normalizeNote))
    if (Array.isArray(data.completed)) {
      completed.clear()
      data.completed.filter(id => typeof id === 'string').forEach(id => completed.add(id))
    }
  }

  void loadLocalWorkspace().then(data => {
    if (data) apply(data)
    ready = true
    loaded.value = true
  }).catch(() => {
    saveError.value = 'Не удалось открыть локальное хранилище.'
    ready = true
    loaded.value = true
  })

  function snapshot(): WorkspaceData {
    return {
      topics: JSON.parse(JSON.stringify(topics)) as DemoTopic[], completed: [...completed],
      standaloneNotes: JSON.parse(JSON.stringify(standaloneNotes)) as DemoNote[],
      positions: JSON.parse(JSON.stringify(savedPositions.value)) as Record<string, XYPosition>,
      savedAt: Date.now(),
      orbitSlots: normalizeOrbitSlots(orbitSlots.value),
      treePreferences: JSON.parse(JSON.stringify(treePreferences.value)) as TreePreferences,
    }
  }

  async function restore(data: WorkspaceData, appearance: object, archive: string[]) {
    const settings = new Map([
      ['orbitree:appearance', JSON.stringify(appearance)],
      ['orbitree:wormhole:local', JSON.stringify(archive)],
    ])
    const previous = new Map<string, string | null>()
    ready = false
    try {
      await storage(workspaceKey, 'readwrite', store => {
        const request = store.put(data, workspaceKey)
        for (const [key, value] of settings) {
          previous.set(key, localStorage.getItem(key))
          localStorage.setItem(key, value)
        }
        return request
      })
    } catch (error) {
      ready = true
      for (const [key, value] of previous) {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      }
      throw error
    }
    window.location.reload()
  }

  watch([topics, standaloneNotes, completed, savedPositions, treePreferences, orbitSlots], () => {
    if (!ready) return
    const data = snapshot()
    void storage(workspaceKey, 'readwrite', store => store.put(data, workspaceKey)).then(() => { saveError.value = '' })
      .catch(() => { saveError.value = 'Не удалось сохранить изменения на этом устройстве.' })
  }, { deep: true, flush: 'sync' })

  return { completed, savedPositions, saveError, loaded, treePreferences, orbitSlots, snapshot, restore }
}
