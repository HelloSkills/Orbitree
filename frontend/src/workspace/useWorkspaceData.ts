import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import { standaloneNotes, topics, type DemoNote, type DemoTopic } from './demo'
import type { TreePreferences } from './useTreeOrder'
import { normalizeOrbitSlots, type OrbitSlots } from './orbit'

interface WorkspaceData {
  topics: DemoTopic[]
  standaloneNotes?: DemoNote[]
  completed: string[]
  positions?: Record<string, XYPosition>
  savedAt: number
  treePreferences?: TreePreferences
  orbitSlots?: OrbitSlots
}

function storage(key: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('orbitree-workspaces', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('workspaces')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const transaction = db.transaction('workspaces', mode)
      const request = action(transaction.objectStore('workspaces'))
      transaction.oncomplete = () => { db.close(); resolve(request.result) }
      request.onerror = () => reject(request.error)
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  })
}

export function useWorkspaceData(userId?: number, initData?: string) {
  const key = `user:${userId ?? 'browser'}`
  const completed = reactive(new Set<string>())
  const savedPositions = ref<Record<string, XYPosition>>({})
  const saveError = ref('')
  const loaded = ref(false)
  const orbitSlots = ref<OrbitSlots>(normalizeOrbitSlots(undefined))
  const treePreferences = ref<TreePreferences>({ pinned: [], order: {} })
  let ready = false
  let remoteTimer: ReturnType<typeof setTimeout> | undefined
  let latest: WorkspaceData | undefined
  let remoteQueue = Promise.resolve()

  function apply(data: WorkspaceData) {
    orbitSlots.value = normalizeOrbitSlots(data.orbitSlots)
    treePreferences.value = { pinned: data.treePreferences?.pinned ?? [], order: data.treePreferences?.order ?? {} }
    savedPositions.value = data.positions ?? {}
    if (Array.isArray(data.topics)) topics.splice(0, topics.length, ...data.topics.map(topic => ({
      ...topic,
      text: typeof topic.text === 'string' ? topic.text : '',
      links: Array.isArray(topic.links) ? topic.links : [],
      images: Array.isArray(topic.images) ? topic.images : [],
    })))
    if (Array.isArray(data.standaloneNotes)) standaloneNotes.splice(0, standaloneNotes.length, ...data.standaloneNotes)
    if (Array.isArray(data.completed)) {
      completed.clear()
      data.completed.filter(id => typeof id === 'string').forEach(id => completed.add(id))
    }
  }

  async function readRemote(): Promise<WorkspaceData | null> {
    if (!initData) return null
    const response = await fetch('/api/workspace/', { headers: { 'x-telegram-init-data': initData }, cache: 'no-store' })
    if (!response.ok) throw new Error('remote read')
    const result = await response.json() as { data: WorkspaceData | null }
    return result.data
  }

  function writeRemote(data: WorkspaceData) {
    if (!initData) return
    remoteQueue = remoteQueue.then(async () => {
      const response = await fetch('/api/workspace/', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-telegram-init-data': initData },
        body: JSON.stringify(data),
      })
      if (!response.ok) throw new Error('remote write')
      saveError.value = ''
    }).catch(() => { saveError.value = 'Изменения сохранены на устройстве, но сервер пока недоступен.' })
  }

  function scheduleRemote(data: WorkspaceData) {
    if (!initData) return
    latest = data
    if (remoteTimer) clearTimeout(remoteTimer)
    remoteTimer = setTimeout(() => {
      if (!latest) return
      const dataToSave = latest
      latest = undefined
      writeRemote(dataToSave)
    }, 400)
  }

  void Promise.allSettled([
    storage(key, 'readonly', store => store.get(key)),
    readRemote(),
  ]).then(([localResult, remoteResult]) => {
    const local = localResult.status === 'fulfilled' ? localResult.value as WorkspaceData | undefined : undefined
    const remote = remoteResult.status === 'fulfilled' ? remoteResult.value : null
    const data = local && (!remote || (local.savedAt ?? 0) >= (remote.savedAt ?? 0)) ? local : remote
    if (data) apply(data)
    ready = true
    loaded.value = true
    if (data && data === local && initData && (local?.savedAt ?? 0) > (remote?.savedAt ?? 0)) scheduleRemote(data)
    if (data && data === remote) void storage(key, 'readwrite', store => store.put(data, key))
    if (localResult.status === 'rejected') saveError.value = 'Не удалось открыть локальное хранилище.'
    else if (remoteResult.status === 'rejected' && initData) saveError.value = 'Сервер временно недоступен. Данные сохранены на устройстве.'
  })

  watch([topics, standaloneNotes, completed, savedPositions, treePreferences, orbitSlots], () => {
    if (!ready) return
    const snapshot: WorkspaceData = {
      topics: JSON.parse(JSON.stringify(topics)) as DemoTopic[], completed: [...completed],
      standaloneNotes: JSON.parse(JSON.stringify(standaloneNotes)) as DemoNote[],
      positions: JSON.parse(JSON.stringify(savedPositions.value)) as Record<string, XYPosition>,
      savedAt: Date.now(),
      orbitSlots: normalizeOrbitSlots(orbitSlots.value),
      treePreferences: JSON.parse(JSON.stringify(treePreferences.value)) as TreePreferences,
    }
    void storage(key, 'readwrite', store => store.put(snapshot, key)).then(() => { saveError.value = '' })
      .catch(() => { saveError.value = 'Не удалось сохранить изменения на этом устройстве.' })
    scheduleRemote(snapshot)
  }, { deep: true, flush: 'sync' })

  onBeforeUnmount(() => {
    if (remoteTimer) clearTimeout(remoteTimer)
    if (latest) writeRemote(latest)
  })

  return { completed, savedPositions, saveError, loaded, treePreferences, orbitSlots }
}
