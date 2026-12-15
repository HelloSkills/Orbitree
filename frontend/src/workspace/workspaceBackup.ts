import type { WorkspaceData } from './useWorkspaceData'

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(item => typeof item === 'string')

export function parseBackup(text: string) {
  const file = JSON.parse(text, (key, value) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error()
    return value
  })
  if (file?.format !== 'orbitree' || file.version !== 1 || !record(file.appearance)
    || !strings(file.archive) || !record(file.workspace)) throw Error()
  const data: Record<string, unknown> = file.workspace
  const ids = new Set<string>()
  function valid(item: unknown, group: boolean): boolean {
    if (!record(item) || typeof item.id !== 'string' || !item.id || item.id in Object.prototype || ids.has(item.id)
      || typeof item.title !== 'string' || ((!group || item.text !== undefined) && typeof item.text !== 'string')
      || (item.links !== undefined && !strings(item.links))
      || (item.images !== undefined && (!strings(item.images) || item.images.some(src => !/^data:image\/[^,]+;base64,/i.test(src))))
      || (item.importance !== undefined && ![1,2,3].some(level => level === item.importance))) return false
    ids.add(item.id)
    if (group) return Array.isArray(item.notes) && item.notes.every(note => valid(note, false))
    return item.image === undefined && (item.subtasks === undefined || (Array.isArray(item.subtasks)
      && item.subtasks.every(task => record(task) && typeof task.id === 'string'
        && typeof task.title === 'string' && typeof task.done === 'boolean')))
  }
  if (!Array.isArray(data.topics) || !data.topics.every(group => valid(group, true))
    || !Array.isArray(data.standaloneNotes) || !data.standaloneNotes.every(note => valid(note, false))
    || !strings(data.completed) || !record(data.positions)
    || !Object.values(data.positions).every(p => record(p) && Number.isFinite(p.x) && Number.isFinite(p.y))
    || !record(data.treePreferences) || !strings(data.treePreferences.pinned)
    || !record(data.treePreferences.order) || !Object.values(data.treePreferences.order).every(strings)
    || !Array.isArray(data.orbitSlots) || !data.orbitSlots.every(id => id === null || typeof id === 'string')) throw Error()
  return { data: data as unknown as WorkspaceData, appearance: file.appearance, archive: file.archive,
    notes: ids.size - data.topics.length }
}
