import { computed, shallowRef } from 'vue'
import { topics } from './demo'

export function useWormhole(userId?: number) {
  const key = `orbitree:wormhole:${userId ?? 'browser'}`
  const archived = shallowRef(new Set<string>())
  const storedLocally = shallowRef(true)

  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(saved)) archived.value = new Set(saved.filter((id): id is string => typeof id === 'string'))
  } catch {
    storedLocally.value = false
  }

  const visibleTopics = computed(() => topics.filter(topic => !archived.value.has(topic.id)))
  const archivedTopics = computed(() => [...archived.value].reverse().flatMap(id => {
    const topic = topics.find(item => item.id === id)
    return topic ? [topic] : []
  }))

  function archiveCompleted(completed: ReadonlySet<string>) {
    const next = new Set(archived.value)
    for (const topic of visibleTopics.value) {
      if (topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id))) next.add(topic.id)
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

  function forgetArchivedTopics(ids: ReadonlySet<string>) {
    archived.value = new Set([...archived.value].filter(id => !ids.has(id)))
    try {
      localStorage.setItem(key, JSON.stringify([...archived.value]))
      storedLocally.value = true
    } catch {
      storedLocally.value = false
    }
  }

  return { visibleTopics, archivedTopics, archiveCompleted, forgetArchivedTopics, storedLocally }
}
