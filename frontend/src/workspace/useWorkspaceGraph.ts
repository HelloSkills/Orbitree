import { nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useVueFlow, type Edge, type Node, type XYPosition } from '@vue-flow/core'
import { gsap } from 'gsap'
import { topics, type DemoNote } from './demo'
import { createDragPhysics } from './graphDragPhysics'

type Topic = typeof topics[number]
const offsets = [{ x: -139, y: -150 }, { x: 173, y: -82 }, { x: -77, y: 158 }]

export function useWorkspaceGraph() {
  const flow = useVueFlow('orbitree-workspace')
  const expanded = reactive(new Set(['cards']))
  const positions = new Map<string, XYPosition>()
  const tweens = new Map<string, gsap.core.Tween>()
  const generations = new Map<string, number>()
  const opacities = new Map<string, number>()
  const nodes = ref<Node[]>([])
  const edges = ref<Edge[]>([])
  const draggingId = ref('')
  let physics: ReturnType<typeof createDragPhysics>
  let lastDragEnd = -Infinity

  function rootPosition(topic: Topic) {
    const index = topics.indexOf(topic)
    return flow.findNode(topic.id)?.position ?? positions.get(topic.id) ?? { x: 300 + index * 385, y: 200 + index * 65 }
  }

  function notePosition(topic: Topic, note: DemoNote, index: number) {
    const origin = rootPosition(topic)
    const offset = offsets[index]
    return positions.get(note.id) ?? { x: origin.x + offset.x, y: origin.y + offset.y }
  }

  function rootCenterForNote(topic: Topic) {
    const root = rootPosition(topic)
    return { x: root.x - 25, y: root.y + 28 }
  }

  function noteNode(note: DemoNote, position: XYPosition, opacity = 1): Node {
    return { id: note.id, type: 'note', position: { ...position }, data: note, style: { opacity } }
  }

  function branchEdges(topic: Topic): Edge[] {
    return topic.notes.map((note, index) => ({
      id: topic.id + '-' + note.id,
      source: topic.id,
      target: note.id,
      type: 'arc',
      data: { direction: index % 2 ? -1 : 1 },
    }))
  }

  for (const topic of topics) {
    nodes.value.push({ id: topic.id, type: 'topic', position: { ...rootPosition(topic) }, data: topic })
    if (expanded.has(topic.id)) {
      nodes.value.push(...topic.notes.map((note, index) => noteNode(note, notePosition(topic, note, index))))
      edges.value.push(...branchEdges(topic))
    }
    watch(() => expanded.has(topic.id), open => void animateBranch(topic, open))
  }

  function remember(topic: Topic) {
    for (const id of [topic.id, ...topic.notes.map(note => note.id)]) {
      const node = flow.findNode(id)
      if (node) positions.set(id, { ...node.position })
    }
  }

  function stopPhysics() {
    physics?.stop()
    physics = undefined
  }

  function cancelBranch(topic: Topic) {
    const generation = (generations.get(topic.id) ?? 0) + 1
    generations.set(topic.id, generation)
    tweens.get(topic.id)?.kill()
    tweens.delete(topic.id)
    return generation
  }

  async function animateBranch(topic: Topic, open: boolean) {
    stopPhysics()
    const generation = cancelBranch(topic)
    const ids = new Set(topic.notes.map(note => note.id))
    const home = rootCenterForNote(topic)
    const starts = topic.notes.map(note => ({ ...(flow.findNode(note.id)?.position ?? home) }))
    const startOpacities = topic.notes.map(note => flow.findNode(note.id) ? opacities.get(note.id) ?? 1 : 0)
    const targets = topic.notes.map((note, index) => notePosition(topic, note, index))

    if (open) {
      const shown = new Set(nodes.value.map(node => node.id))
      nodes.value = [...nodes.value, ...topic.notes.filter(note => !shown.has(note.id)).map(note => noteNode(note, home, 0))]
      edges.value = [...edges.value.filter(edge => edge.source !== topic.id), ...branchEdges(topic)]
    }
    await nextTick()
    if (generations.get(topic.id) !== generation) return

    const progress = { value: 0 }
    const move = () => {
      const closeTarget = rootCenterForNote(topic)
      topic.notes.forEach((note, index) => {
        const delay = index * 0.055
        const t = Math.max(0, (progress.value - delay) / (1 - delay))
        const start = starts[index]
        const end = open ? targets[index] : closeTarget
        const opacity = startOpacities[index] + ((open ? 1 : 0) - startOpacities[index]) * t
        opacities.set(note.id, opacity)
        flow.updateNode(note.id, {
          position: { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t },
          style: { opacity },
          draggable: open,
        })
      })
    }
    const finish = () => {
      progress.value = 1
      move()
      tweens.delete(topic.id)
      if (open) remember(topic)
      else {
        edges.value = edges.value.filter(edge => edge.source !== topic.id)
        nodes.value = nodes.value.filter(node => !ids.has(node.id))
      }
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    tweens.set(topic.id, gsap.to(progress, { value: 1, duration: open ? 0.86 : 0.65, ease: 'sine.inOut', onUpdate: move, onComplete: finish }))
  }

  function startDrag({ node }: { node: Node }) {
    stopPhysics()
    draggingId.value = node.id
    const topic = topics.find(item => item.id === node.id || item.notes.some(note => note.id === node.id))
    if (!topic || !expanded.has(topic.id)) return
    cancelBranch(topic)
    const points = new Map<string, XYPosition>()
    for (const id of [topic.id, ...topic.notes.map(note => note.id)]) {
      const current = flow.findNode(id)
      if (!current) continue
      opacities.set(id, 1)
      flow.updateNode(id, { style: { opacity: 1 }, draggable: true })
      points.set(id, { ...current.position })
    }
    physics = createDragPhysics(
      points, branchEdges(topic), node.id,
      (id, position) => {
        flow.updateNode(id, { position })
        positions.set(id, position)
      },
      () => {
        physics = undefined
        remember(topic)
      },
    )
    physics?.drag(node.position)
  }

  function dragNode({ node }: { node: Node }) {
    positions.set(node.id, { ...node.position })
    physics?.drag(node.position)
  }

  function endDrag({ node }: { node: Node }) {
    draggingId.value = ''
    lastDragEnd = performance.now()
    positions.set(node.id, { ...node.position })
    physics?.release(node.position)
  }

  function toggleTopic(id: string) {
    if (expanded.has(id)) expanded.delete(id)
    else expanded.add(id)
  }

  function noteTarget(id: string) {
    const topic = topics.find(item => item.notes.some(note => note.id === id))
    const index = topic?.notes.findIndex(note => note.id === id) ?? -1
    return topic && index >= 0 ? notePosition(topic, topic.notes[index], index) : undefined
  }

  onBeforeUnmount(() => {
    stopPhysics()
    for (const topic of topics) cancelBranch(topic)
  })

  return {
    flow, nodes, edges, expanded, draggingId, toggleTopic, noteTarget, startDrag, dragNode, endDrag,
    canClickNode: () => performance.now() - lastDragEnd > 150,
  }
}
