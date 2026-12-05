import { computed, shallowRef, type ShallowRef } from 'vue'
import type { BoardState } from './demo'

export function useWormhole({ topics, standaloneNotes }: BoardState, userId?: number, snapshotArchive?: ShallowRef<Set<string>>) {
  const key = `orbitree:wormhole:${userId ?? 'browser'}`
  const archived = snapshotArchive ?? shallowRef(new Set<string>())
  const storedLocally = shallowRef(true)

  if (!snapshotArchive) {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(saved)) archived.value = new Set(saved.filter((id): id is string => typeof id === 'string'))
    } catch {
      storedLocally.value = false
    }
  }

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

  function archiveCompleted(completed: ReadonlySet<string>) {
    const next = new Set(archived.value)
    for (const topic of visibleTopics.value) {
      if (topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id))) next.add(topic.id)
    }
    for (const note of visibleStandaloneNotes.value) {
      if (completed.has(note.id)) next.add(note.id)
    }
    if (next.size === archived.value.size) return
    updateArchive(next)
  }

  function updateArchive(next: Set<string>) {
    archived.value = next
    if (snapshotArchive) return
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      storedLocally.value = true
    } catch {
      storedLocally.value = false
    }
  }

  function forgetArchivedItems(ids: ReadonlySet<string>) {
    updateArchive(new Set([...archived.value].filter(id => !ids.has(id))))
  }

  return { visibleTopics, archivedTopics, visibleStandaloneNotes, archivedStandaloneNotes, archivedCount, archiveCompleted, forgetArchivedItems, storedLocally }
}
