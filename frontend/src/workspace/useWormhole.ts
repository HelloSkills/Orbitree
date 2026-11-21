import { computed, shallowRef } from 'vue'
import { topics } from './demo'

export function useWormhole(userId?: number) {
  const key = `orbitree:wormhole:${userId ?? 'browser'}`
  const knownTopics = new Map(topics.map(topic => [topic.id, topic]))
  const archived = shallowRef(new Set<string>())
  const storedLocally = shallowRef(true)

  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(saved)) archived.value = new Set(saved.filter((id): id is string => typeof id === 'string' && knownTopics.has(id)))
  } catch {
    storedLocally.value = false
  }

  const visibleTopics = computed(() => topics.filter(topic => !archived.value.has(topic.id)))
  const archivedTopics = computed(() => [...archived.value].reverse().flatMap(id => {
    const topic = knownTopics.get(id)
    return topic ? [topic] : []
  }))

  function archiveCompleted(completed: ReadonlySet<string>) {
    const next = new Set(archived.value)
    for (const topic of visibleTopics.value) {
      if (completed.has(topic.id)) next.add(topic.id)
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

  return { visibleTopics, archivedTopics, archiveCompleted, storedLocally }
}
