import type { XYPosition } from '@vue-flow/core'
import type { DemoNote, DemoTopic } from '../workspace/demo'
import type { TreePreferences } from '../workspace/useTreeOrder'

export interface WorkspaceData {
  version?: 1
  topics: DemoTopic[]
  standaloneNotes?: DemoNote[]
  completed: string[]
  positions?: Record<string, XYPosition>
  savedAt: number
  treePreferences?: TreePreferences
  archived?: string[]
}

export interface WebSnapshot extends WorkspaceData {
  version: 1
  archived: string[]
}

export function versionedSnapshot(snapshot: WorkspaceData): WebSnapshot {
  return { ...snapshot, version: 1, archived: snapshot.archived ?? [] }
}

export function snapshotForStorage(snapshot: WorkspaceData, archived: ReadonlySet<string>): WebSnapshot {
  const { topics, standaloneNotes = [], positions = {}, treePreferences } = snapshot
  const groups = new Set(topics.map(topic => topic.id))
  const standalone = new Set(standaloneNotes.map(note => note.id))
  const notes = new Set([...topics.flatMap(topic => topic.notes.map(note => note.id)), ...standalone])
  const itemExists = (id: string) => groups.has(id) || notes.has(id)
  const scopes = new Set(['topics', 'standalone', ...topics.map(topic => `topic:${topic.id}`)])
  return versionedSnapshot({
    ...snapshot,
    archived: [...archived].filter(id => groups.has(id) || standalone.has(id)),
    completed: snapshot.completed.filter(id => notes.has(id)),
    positions: Object.fromEntries(Object.entries(positions).filter(([id]) => itemExists(id))),
    ...(treePreferences && { treePreferences: {
      pinned: treePreferences.pinned.filter(itemExists),
      order: Object.fromEntries(Object.entries(treePreferences.order)
        .filter(([scope]) => scopes.has(scope)).map(([scope, ids]) => [scope, ids.filter(itemExists)])),
    } }),
  })
}

export function emptyAccountBoard(): WebSnapshot {
  return { version: 1, topics: [], standaloneNotes: [], completed: [], archived: [], savedAt: 0 }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160
    && !Object.hasOwn(Object.prototype, value)
}

function isNote(value: unknown): value is DemoNote {
  return isRecord(value) && isId(value.id) && typeof value.title === 'string'
    && typeof value.text === 'string' && (value.image === undefined || typeof value.image === 'string')
}

function isTopic(value: unknown): value is DemoTopic {
  return isRecord(value) && isId(value.id) && typeof value.title === 'string'
    && Array.isArray(value.notes) && value.notes.every(isNote)
}

function isPosition(value: unknown): value is XYPosition {
  return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y)
}

function isTreePreferences(value: unknown): value is TreePreferences {
  return isRecord(value) && isStringArray(value.pinned) && isRecord(value.order)
    && Object.values(value.order).every(isStringArray)
}

export function isWebSnapshot(value: unknown): value is WebSnapshot {
  return isRecord(value) && value.version === 1 && typeof value.savedAt === 'number' && Number.isFinite(value.savedAt) && value.savedAt >= 0
    && Array.isArray(value.topics) && value.topics.every(isTopic)
    && isStringArray(value.completed) && isStringArray(value.archived)
    && (value.standaloneNotes === undefined || (Array.isArray(value.standaloneNotes) && value.standaloneNotes.every(isNote)))
    && (value.positions === undefined || (isRecord(value.positions) && Object.values(value.positions).every(isPosition)))
    && (value.treePreferences === undefined || isTreePreferences(value.treePreferences))
}

function copyNote({ id, title, text, image }: DemoNote): DemoNote {
  return { id, title, text, ...(image === undefined ? {} : { image }) }
}

export function parseBoardExport(raw: string): WebSnapshot {
  const file: unknown = JSON.parse(raw)
  if (!isRecord(file) || file.format !== 'orbitree-board' || !isWebSnapshot(file.board)) {
    throw new Error('Файл доски Orbitree повреждён или имеет неподдерживаемый формат.')
  }
  const { topics, standaloneNotes, completed, archived, savedAt, positions, treePreferences } = file.board
  const seen = new Set<string>()
  for (const id of [...topics.flatMap(topic => [topic.id, ...topic.notes.map(note => note.id)]),
    ...(standaloneNotes ?? []).map(note => note.id)]) {
    if (seen.has(id)) throw new Error('В файле доски есть повторяющиеся идентификаторы.')
    seen.add(id)
  }
  return {
    version: 1, savedAt, completed, archived,
    topics: topics.map(({ id, title, notes }) => ({ id, title, notes: notes.map(copyNote) })),
    ...(standaloneNotes && { standaloneNotes: standaloneNotes.map(copyNote) }),
    ...(positions && { positions: Object.fromEntries(Object.entries(positions).map(([id, { x, y }]) => [id, { x, y }])) }),
    ...(treePreferences && { treePreferences: { pinned: treePreferences.pinned, order: treePreferences.order } }),
  }
}

export function serializeBoardExport(snapshot: WorkspaceData): string {
  return JSON.stringify({ format: 'orbitree-board', board: versionedSnapshot(snapshot) }, null, 2)
}

export function sameSnapshot(left: WebSnapshot | null, right: WebSnapshot): boolean {
  function equals(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((value, index) => equals(value, b[index]))
    if (!isRecord(a) || !isRecord(b)) return false
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equals(a[key], b[key]))
  }
  return equals(left, right)
}
