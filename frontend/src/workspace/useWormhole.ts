import { computed, shallowRef } from 'vue'
import { standaloneNotes, topics } from './demo'

const key = 'orbitree:wormhole:local'

function readArchivedIds(): { ids: Set<string>; stored: boolean } {
  const ids = new Set<string>()
  try {
    const current: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(current)) current.filter((id): id is string => typeof id === 'string').forEach(id => ids.add(id))
    const legacyKeys = Object.keys(localStorage).filter(item => item.startsWith('orbitree:wormhole:') && item !== key)
    for (const legacyKey of legacyKeys) {
      try {
        const legacy: unknown = JSON.parse(localStorage.getItem(legacyKey) ?? '[]')
        if (Array.isArray(legacy)) legacy.filter((id): id is string => typeof id === 'string').forEach(id => ids.add(id))
      } catch { /* discard unreadable legacy archive entries */ }
    }
    if (legacyKeys.length || ids.size) localStorage.setItem(key, JSON.stringify([...ids]))
    for (const legacyKey of legacyKeys) localStorage.removeItem(legacyKey)
    return { ids, stored: true }
  } catch {
    return { ids, stored: false }
  }
}

export function useWormhole() {
  const saved = readArchivedIds()
  const archived = shallowRef(saved.ids)
  const storedLocally = shallowRef(saved.stored)

  const visibleTopics = computed(() => topics.filter(topic => !archived.value.has(topic.id)))
  const archivedTopics = computed(() => [...archived.value].reverse().flatMap(id => {
    const topic = topics.find(item => item.id === id)
    return topic ? [topic] : []
  }))
  const visibleStandaloneNotes = computed(() => standaloneNotes.filter(note => !archived.value.has(note.id)))
  const archivedStandaloneNotes = computed(() => [...archived.value].reverse().flatMap(id => {
    const note = standaloneNotes.find(item => item.id === id)
    return note ? [note] : []
  }))
  const archivedCount = computed(() => archivedTopics.value.length + archivedStandaloneNotes.value.length)

  function archiveCompleted(completed: ReadonlySet<string>, protectedIds: ReadonlySet<string> = new Set()) {
    const next = new Set(archived.value)
    for (const topic of visibleTopics.value) {
      if (!protectedIds.has(topic.id) && !topic.notes.some(note => protectedIds.has(note.id)) && topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id))) next.add(topic.id)
    }
    for (const note of visibleStandaloneNotes.value) {
      if (!protectedIds.has(note.id) && completed.has(note.id)) next.add(note.id)
    }
    if (next.size === archived.value.size) return
    archived.value = next
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      storedLocally.value = true
    } catch {
      storedLocally.value = false
    }
  }

  function forgetArchivedItems(ids: ReadonlySet<string>) {
    archived.value = new Set([...archived.value].filter(id => !ids.has(id)))
    try {
      localStorage.setItem(key, JSON.stringify([...archived.value]))
      storedLocally.value = true
    } catch {
      storedLocally.value = false
    }
  }

  function restoreArchivedItems(ids: ReadonlySet<string>) {
    const next = new Set([...archived.value].filter(id => !ids.has(id)))
    if (next.size === archived.value.size) return
    archived.value = next
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      storedLocally.value = true
    } catch {
      storedLocally.value = false
    }
  }

  return { visibleTopics, archivedTopics, visibleStandaloneNotes, archivedStandaloneNotes, archivedCount, archiveCompleted, forgetArchivedItems, restoreArchivedItems, storedLocally }
}
