import { onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import type { BoardState, DemoNote, DemoTopic } from './demo'
import type { TreePreferences } from './useTreeOrder'
import { snapshotForStorage, type WorkspaceData } from '../web-workspace/snapshot'
import type { WorkspaceStorage } from '../web-workspace/storage'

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

export function useWorkspaceData({ topics, standaloneNotes }: BoardState, userId?: number, initData?: string, adapter?: WorkspaceStorage) {
  const key = `user:${userId ?? 'browser'}`
  const completed = reactive(new Set<string>())
  const savedPositions = ref<Record<string, XYPosition>>({})
  const saveError = ref('')
  const loaded = ref(false)
  const treePreferences = ref<TreePreferences>({ pinned: [], order: {} })
  const archived = shallowRef(new Set<string>())
  let ready = false
  let disposed = false
  let webSavePending = false
  let webSaveSequence = 0
  let remoteTimer: ReturnType<typeof setTimeout> | undefined
  let latest: WorkspaceData | undefined
  let remoteQueue = Promise.resolve()

  function apply(data: WorkspaceData) {
    treePreferences.value = { pinned: data.treePreferences?.pinned ?? [], order: data.treePreferences?.order ?? {} }
    savedPositions.value = data.positions ?? {}
    if (Array.isArray(data.topics)) topics.splice(0, topics.length, ...data.topics)
    if (Array.isArray(data.standaloneNotes)) standaloneNotes.splice(0, standaloneNotes.length, ...data.standaloneNotes)
    if (Array.isArray(data.completed)) {
      completed.clear()
      data.completed.filter(id => typeof id === 'string').forEach(id => completed.add(id))
    }
    if (adapter) archived.value = new Set(data.archived ?? [])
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

  if (adapter) {
    void adapter.load().then(data => {
      if (disposed) return
      if (data) apply(data)
      ready = true
      loaded.value = true
    }).catch(() => {
      if (!disposed) saveError.value = 'Не удалось открыть доску. Повторите попытку.'
    })
  } else {
    void Promise.allSettled([
      storage(key, 'readonly', store => store.get(key)),
      readRemote(),
    ]).then(([localResult, remoteResult]) => {
      if (disposed) return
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
  }

  function getSnapshot(): WorkspaceData | null {
    if (!ready) return null
    const snapshot: WorkspaceData = {
      topics: JSON.parse(JSON.stringify(topics)) as DemoTopic[], completed: [...completed],
      standaloneNotes: JSON.parse(JSON.stringify(standaloneNotes)) as DemoNote[],
      positions: JSON.parse(JSON.stringify(savedPositions.value)) as Record<string, XYPosition>,
      savedAt: Date.now(),
      treePreferences: JSON.parse(JSON.stringify(treePreferences.value)) as TreePreferences,
    }
    return adapter ? snapshotForStorage(snapshot, archived.value) : snapshot
  }

  function flushWebSave() {
    if (!adapter || !webSavePending) return
    webSavePending = false
    const snapshot = getSnapshot()
    if (!snapshot) return
    const sequence = ++webSaveSequence
    void adapter.save(snapshot).then(() => {
      if (sequence === webSaveSequence) saveError.value = ''
    }).catch(() => {
      if (sequence === webSaveSequence) saveError.value = 'Не удалось сохранить изменения на этом устройстве.'
    })
  }

  async function replaceSnapshot(snapshot: WorkspaceData) {
    if (!adapter || !ready || disposed) throw new Error('board unavailable')
    flushWebSave()
    await adapter.save(snapshot)
  }

  watch([topics, standaloneNotes, completed, savedPositions, treePreferences, archived], () => {
    if (!ready) return
    if (adapter) {
      if (webSavePending) return
      webSavePending = true
      queueMicrotask(flushWebSave)
      return
    }
    const snapshot = getSnapshot()
    if (!snapshot) return
    void storage(key, 'readwrite', store => store.put(snapshot, key)).then(() => { saveError.value = '' })
      .catch(() => { saveError.value = 'Не удалось сохранить изменения на этом устройстве.' })
    scheduleRemote(snapshot)
  }, { deep: true, flush: 'sync' })

  onBeforeUnmount(() => {
    flushWebSave()
    disposed = true
    if (remoteTimer) clearTimeout(remoteTimer)
    if (latest) writeRemote(latest)
  })

  return { completed, savedPositions, saveError, loaded, treePreferences, archived, getSnapshot, replaceSnapshot }
}
