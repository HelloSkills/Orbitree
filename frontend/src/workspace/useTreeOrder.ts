import { ref, type Ref } from 'vue'

export interface TreePreferences {
  pinned: string[]
  order: Record<string, string[]>
}

export function sortTreeItems<T extends { id: string }>(items: readonly T[], scope: string, preferences: TreePreferences): T[] {
  const pinned = new Map(preferences.pinned.map((id, index) => [id, index]))
  const order = new Map((preferences.order[scope] ?? []).map((id, index) => [id, index]))
  const natural = new Map(items.map((item, index) => [item.id, index]))
  return [...items].sort((a, b) => {
    const ap = pinned.get(a.id), bp = pinned.get(b.id)
    if (ap !== undefined || bp !== undefined) return ap === undefined ? 1 : bp === undefined ? -1 : ap - bp
    return (order.get(a.id) ?? order.size + natural.get(a.id)!) - (order.get(b.id) ?? order.size + natural.get(b.id)!)
  })
}

export function useTreeOrder(preferences: Ref<TreePreferences>) {
  const dragging = ref<{ scope: string; id: string }>()
  const dropTarget = ref<{ id: string; after: boolean }>()
  const isPinned = (id: string) => preferences.value.pinned.includes(id)
  const sort = <T extends { id: string }>(items: readonly T[], scope: string) => sortTreeItems(items, scope, preferences.value)

  function togglePin(id: string) {
    preferences.value = { ...preferences.value, pinned: isPinned(id)
      ? preferences.value.pinned.filter(item => item !== id) : [id, ...preferences.value.pinned] }
  }

  function startDrag(event: DragEvent, scope: string, id: string) {
    if (!event.dataTransfer) return
    dragging.value = { scope, id }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }

  function endDrag() { dragging.value = undefined; dropTarget.value = undefined }

  function dragOver(event: DragEvent, scope: string, id: string) {
    const source = dragging.value
    if (!source || source.scope !== scope || source.id === id || isPinned(source.id) !== isPinned(id)) {
      dropTarget.value = undefined
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    dropTarget.value = { id, after: event.clientY >= box.top + box.height / 2 }
  }

  function drop(event: DragEvent, items: readonly { id: string }[], scope: string, id: string) {
    const source = dragging.value, target = dropTarget.value
    if (!source || source.scope !== scope || !target || target.id !== id || isPinned(source.id) !== isPinned(id)) { endDrag(); return }
    event.preventDefault()
    const pinned = isPinned(id)
    const ids = sort(items, scope).filter(item => isPinned(item.id) === pinned && item.id !== source.id).map(item => item.id)
    const index = ids.indexOf(id)
    if (index < 0) { endDrag(); return }
    ids.splice(index + (target.after ? 1 : 0), 0, source.id)
    if (pinned) {
      const moved = new Set(ids)
      preferences.value = { ...preferences.value, pinned: [...ids, ...preferences.value.pinned.filter(item => !moved.has(item))] }
    } else {
      preferences.value = { ...preferences.value, order: { ...preferences.value.order,
        [scope]: [...ids, ...items.filter(item => isPinned(item.id)).map(item => item.id)] } }
    }
    endDrag()
  }

  const rowClass = (id: string) => ({ 'tree-row-pinned': isPinned(id), 'tree-row-dragging': dragging.value?.id === id,
    'tree-drop-before': dropTarget.value?.id === id && !dropTarget.value.after,
    'tree-drop-after': dropTarget.value?.id === id && dropTarget.value.after })
  return { sort, isPinned, togglePin, startDrag, dragOver, drop, endDrag, rowClass }
}
