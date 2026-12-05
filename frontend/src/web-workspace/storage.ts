import { ref, shallowRef } from 'vue'
import { isUserNote } from './legacyGuestNotes'
import { emptyAccountBoard, isWebSnapshot, sameSnapshot, versionedSnapshot, type WebSnapshot, type WorkspaceData } from './snapshot'

export { parseBoardExport, serializeBoardExport, type WorkspaceData } from './snapshot'

export interface WorkspaceStorage {
  load(): Promise<WorkspaceData | null>
  save(snapshot: WorkspaceData): Promise<void>
}

export type SyncStatus = 'local' | 'loading' | 'saved' | 'pending' | 'offline' | 'conflict' | 'too-large' | 'invalid' | 'local-error'

type SyncFailure = 'conflict' | 'too-large' | 'invalid'
interface Board {
  data: WebSnapshot | null
  revision: number
}
interface DraftVersion {
  data: WebSnapshot
  revision: number | null
  edit: string
}
interface Draft extends DraftVersion {
  order: number
  attempt?: DraftVersion & { sentAtRevision: number }
  failure?: SyncFailure
  detached?: boolean
}
interface AccountCache {
  board: Board | null
  drafts: Record<string, Draft>
  editOrder: number
}
interface StorageOptions {
  accountId?: string
  onUnauthorized?: () => void
  onDisabled?: () => void
  onRemoteBoard?: (snapshot: WorkspaceData) => void
}

const guestKey = 'user:browser'

function stored<T>(key: string, update?: (value: T | undefined) => T | undefined): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('orbitree-workspaces', 1)
    opening.onerror = () => reject(opening.error)
    opening.onupgradeneeded = () => opening.result.createObjectStore('workspaces')
    opening.onsuccess = () => {
      const database = opening.result
      const transaction = database.transaction('workspaces', update ? 'readwrite' : 'readonly')
      const store = transaction.objectStore('workspaces')
      const request = store.get(key)
      let result: T | undefined
      request.onsuccess = () => {
        result = request.result as T | undefined
        if (update) {
          result = update(result)
          if (result !== undefined) store.put(result, key)
        }
      }
      transaction.oncomplete = () => { database.close(); resolve(result) }
      transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  })
}

function withGuestArchive(saved: WorkspaceData): WebSnapshot {
  if (saved.version === 1 && saved.archived) return saved as WebSnapshot
  let archived: string[] = []
  try {
    const oldArchive: unknown = JSON.parse(localStorage.getItem('orbitree:wormhole:browser') ?? '[]')
    if (Array.isArray(oldArchive)) archived = oldArchive.filter((id): id is string => typeof id === 'string')
  } catch {
    // The guest board is still readable when the legacy archive or localStorage is unavailable.
  }
  return versionedSnapshot({ ...saved, archived: saved.archived ?? archived })
}

export async function hasGuestNotes(): Promise<boolean> {
  const guest = await stored<WorkspaceData>(guestKey)
  return Boolean(guest && (guest.standaloneNotes?.some(isUserNote) || guest.topics.some(topic => topic.notes.some(isUserNote))))
}

function emptyCache(): AccountCache {
  return { board: null, drafts: {}, editOrder: 0 }
}

function newestDraft(cache: AccountCache, matches: (draft: Draft) => boolean): [string, Draft] | undefined {
  return Object.entries(cache.drafts).filter(([, draft]) => matches(draft))
    .sort(([, a], [, b]) => b.order - a.order)[0]
}

const saveFailures: Partial<Record<number, SyncFailure>> = { 400: 'invalid', 409: 'conflict', 413: 'too-large' }

class BoardRequestError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`Board request failed (${status})`)
    this.status = status
  }
}

export function createWebWorkspaceStorage({ accountId, onUnauthorized, onDisabled, onRemoteBoard }: StorageOptions = {}) {
  const status = ref<SyncStatus>(accountId ? 'loading' : 'local')
  const recovery = shallowRef<WebSnapshot | null>(null)
  const key = accountId ? `web-account:${accountId}` : guestKey
  const writer = accountId ? crypto.randomUUID() : ''
  const controller = new AbortController()
  let draftId: string | undefined
  let viewedEdit: string | undefined
  let baseRevision: number | null = null
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 2000
  let syncing: Promise<void> | undefined
  let retryRequested = false
  let localWrites = Promise.resolve()

  async function readCache() {
    return await stored<AccountCache>(key) ?? emptyCache()
  }

  async function updateCache(update: (value: AccountCache) => AccountCache) {
    try {
      return (await stored<AccountCache>(key, value => update(value ?? emptyCache())))!
    } catch (error) {
      if (!stopped) status.value = 'local-error'
      throw error
    }
  }

  async function requestBoard(draft?: Draft, revision?: number): Promise<Board> {
    const headers: Record<string, string> = { 'x-orbitree-account': accountId! }
    if (draft) headers['Content-Type'] = 'application/json'
    const response = await fetch('/api/web-workspace/board', {
      method: draft ? 'PUT' : 'GET',
      headers,
      body: draft && JSON.stringify({ data: draft.data, revision }),
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
    })
    if (!response.ok) throw new BoardRequestError(response.status)
    const board = await response.json() as { data?: unknown; revision?: unknown }
    if (typeof board.revision !== 'number' || !Number.isSafeInteger(board.revision) || board.revision < 0) {
      throw new Error('Invalid board revision')
    }
    const data = draft?.data ?? board.data
    if (data !== null && !isWebSnapshot(data)) throw new Error('Invalid board snapshot')
    return { data, revision: board.revision }
  }

  function rememberBoard(cache: AccountCache, board: Board) {
    if (!cache.board || cache.board.revision <= board.revision) cache.board = board
    return cache
  }

  function stop() {
    if (stopped) return
    stopped = true
    controller.abort()
    clearTimeout(timer)
    if (accountId) window.removeEventListener('online', online)
  }

  function schedule(delay: number) {
    clearTimeout(timer)
    if (!stopped && accountId) timer = setTimeout(() => { void retry() }, delay)
  }

  function handleRemoteError(error: unknown) {
    if (stopped) return
    if (error instanceof BoardRequestError && error.status === 401) {
      stop()
      onUnauthorized?.()
    } else if (error instanceof BoardRequestError && error.status === 404) {
      stop()
      onDisabled?.()
    } else {
      status.value = 'offline'
      retryDelay = Math.min(retryDelay * 2, 30000)
      if (draftId) schedule(retryDelay)
    }
  }

  async function load(): Promise<WorkspaceData | null> {
    if (!accountId) {
      try {
        const saved = await stored<WorkspaceData>(guestKey)
        status.value = 'local'
        if (!saved) return null
        if (saved.version === 1 && saved.archived) return saved
        try {
          return await stored<WorkspaceData>(guestKey, latest => latest && withGuestArchive(latest)) ?? null
        } catch {
          status.value = 'local-error'
          return withGuestArchive(saved)
        }
      } catch {
        status.value = 'local-error'
        return null
      }
    }
    let cache: AccountCache
    try {
      cache = await readCache()
    } catch (error) {
      status.value = 'local-error'
      throw error
    }
    let remote: Board | undefined
    try {
      remote = await requestBoard()
    } catch (error) {
      handleRemoteError(error)
    }
    if (remote && !stopped) cache = await updateCache(value => rememberBoard(value, remote))
    const newest = newestDraft(cache, draft => !draft.detached)
    draftId = newest?.[0]
    viewedEdit = newest?.[1].edit
    recovery.value = newestDraft(cache, draft => Boolean(draft.failure))?.[1].data ?? null
    baseRevision = newest ? newest[1].revision : cache.board?.revision ?? null
    if (!stopped && newest) {
      status.value = newest[1].failure ?? (remote ? 'pending' : 'offline')
      if (!newest[1].failure) schedule(remote ? 0 : retryDelay)
    } else if (!stopped && remote) {
      status.value = 'saved'
    } else if (!stopped) {
      schedule(retryDelay)
    }
    return newest?.[1].data ?? cache.board?.data ?? emptyAccountBoard()
  }

  async function saveAccount(data: WebSnapshot) {
    const viewedId = draftId
    const edit = crypto.randomUUID()
    const cache = await updateCache(value => {
      const viewed = viewedId ? value.drafts[viewedId] : undefined
      const current = viewed && (viewedId === writer || viewed.edit === viewedEdit) ? viewed : undefined
      const revision = viewedId === writer && current ? current.revision : baseRevision
      const failure = current?.failure === 'conflict' ? 'conflict' : undefined
      const attempt = current?.revision === revision ? current?.attempt : undefined
      value.drafts[writer] = { data, revision, failure, edit, attempt, order: ++value.editOrder }
      if (viewedId && viewedId !== writer && current && !current.failure) delete value.drafts[viewedId]
      return value
    })
    draftId = writer
    viewedEdit = edit
    const draft = cache.drafts[writer]
    baseRevision = draft.revision
    if (stopped) return
    status.value = draft.failure ?? 'pending'
    if (draft.failure) recovery.value = data
    else schedule(400)
  }

  function save(snapshot: WorkspaceData): Promise<void> {
    const data = versionedSnapshot(snapshot)
    const writing = localWrites.then(async () => {
      if (accountId) return saveAccount(data)
      try {
        await stored<WebSnapshot>(key, () => data)
        if (!stopped) status.value = 'local'
      } catch (error) {
        if (!stopped) status.value = 'local-error'
        throw error
      }
    })
    localWrites = writing.catch(() => {})
    return writing
  }

  async function acknowledge(id: string, sent: DraftVersion, board: Board) {
    const cache = await updateCache(value => {
      const current = value.drafts[id]
      if (current?.edit === sent.edit) delete value.drafts[id]
      else if (current?.revision === sent.revision) {
        current.revision = board.revision
        if (current.attempt?.edit === sent.edit) delete current.attempt
      }
      for (const [otherId, other] of Object.entries(value.drafts)) {
        if (otherId !== id && other.revision !== null && other.revision < board.revision && !other.detached) {
          other.failure = 'conflict'
          other.detached = true
        }
      }
      return rememberBoard(value, board)
    })
    if (draftId !== id) return
    const remaining = cache.drafts[id]
    baseRevision = board.revision
    if (stopped) return
    if (!remaining) {
      draftId = undefined
      viewedEdit = undefined
    }
    status.value = remaining ? 'pending' : 'saved'
    recovery.value = newestDraft(cache, draft => Boolean(draft.failure))?.[1].data ?? null
    if (remaining) schedule(0)
  }

  async function block(id: string, failure: SyncFailure, sent: Draft) {
    const cache = await updateCache(value => {
      const draft = value.drafts[id]
      if (draft && (failure === 'conflict' || draft.edit === sent.edit)) draft.failure = failure
      return value
    })
    if (stopped || draftId !== id) return
    const current = cache.drafts[id]
    if (current?.failure) {
      status.value = current.failure
      recovery.value = current.data
    } else {
      schedule(0)
    }
  }

  async function sync() {
    await localWrites
    const id = draftId
    if (stopped) return
    if (!id) {
      if (status.value !== 'offline') return
      let remote: Board
      try {
        remote = await requestBoard()
      } catch (error) {
        handleRemoteError(error)
        schedule(retryDelay)
        return
      }
      if (stopped) return
      const { board } = await updateCache(value => rememberBoard(value, remote))
      await localWrites
      if (stopped || draftId || !board) return
      const previous = baseRevision
      baseRevision = board.revision
      status.value = 'saved'
      retryDelay = 2000
      if (previous !== board.revision) onRemoteBoard?.(board.data ?? emptyAccountBoard())
      return
    }
    let cache: AccountCache
    try {
      cache = await readCache()
    } catch {
      status.value = 'local-error'
      return
    }
    const draft = cache.drafts[id]
    if (!draft || stopped) return
    if (draft.failure) {
      status.value = draft.failure
      recovery.value = draft.data
      return
    }
    let confirmed: Board
    let acknowledged: DraftVersion = draft
    try {
      const remote = await requestBoard()
      if (stopped) return
      if (sameSnapshot(remote.data, draft.data)) confirmed = remote
      else if (draft.attempt && remote.revision === draft.attempt.sentAtRevision + 1
        && sameSnapshot(remote.data, draft.attempt.data)) {
        confirmed = remote
        acknowledged = draft.attempt
      } else if (draft.revision === remote.revision || (draft.revision === null && remote.data === null)) {
        const prepared = await updateCache(value => {
          const current = value.drafts[id]
          if (current?.edit === draft.edit && !current.failure && !current.detached) {
            current.attempt = { data: draft.data, revision: draft.revision, edit: draft.edit, sentAtRevision: remote.revision }
          }
          return value
        })
        if (stopped) return
        if (prepared.drafts[id]?.attempt?.edit !== draft.edit || prepared.drafts[id]?.edit !== draft.edit) {
          schedule(0)
          return
        }
        confirmed = await requestBoard(draft, remote.revision)
      } else {
        await block(id, 'conflict', draft)
        return
      }
    } catch (error) {
      if (stopped || status.value === 'local-error') return
      const failure = error instanceof BoardRequestError ? saveFailures[error.status] : undefined
      if (failure) await block(id, failure, draft)
      else handleRemoteError(error)
      return
    }
    // A confirmed request may finish during logout. Persist the confirmation without updating the new screen.
    await acknowledge(id, acknowledged, confirmed)
    retryDelay = 2000
  }

  function retry(): Promise<void> {
    if (syncing) retryRequested = true
    if (!syncing && !stopped) {
      clearTimeout(timer)
      syncing = sync().catch(() => { if (!stopped) status.value = 'local-error' })
        .finally(() => {
          syncing = undefined
          if (retryRequested && status.value === 'pending') schedule(0)
          retryRequested = false
        })
    }
    return syncing ?? Promise.resolve()
  }

  function online() {
    void retry()
  }

  async function acceptServerBoard(): Promise<void> {
    if (!accountId || stopped) return
    await localWrites
    const id = draftId
    const remote = await requestBoard()
    if (stopped) return
    await updateCache(cache => {
      if (id && cache.drafts[id]?.failure) cache.drafts[id].detached = true
      return rememberBoard(cache, remote)
    })
    draftId = undefined
    viewedEdit = undefined
    baseRevision = remote.revision
    status.value = 'saved'
  }

  if (accountId) window.addEventListener('online', online)

  return { load, save, stop, retry, status, recovery, acceptServerBoard }
}
