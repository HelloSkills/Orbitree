import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'
import { useVueFlow, type Edge, type Node, type XYPosition } from '@vue-flow/core'
import { gsap } from 'gsap'
import { standaloneNotes, topics, type DemoNote, type DemoTopic } from './demo'
import { createDragPhysics } from './graphDragPhysics'
import { nodeBox } from './graphCollision'
import { hasMagneticContact } from './graphMagneticField'
import { frameGather, gatherEase, gatherMix, mixGatherCamera, type GatherNode } from './graphGather'

type Topic = DemoTopic
const noteSpacing = 230
const firstRingOffsets = [
  { x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 },
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
]
function noteOffset(index: number) {
  if (index < firstRingOffsets.length) {
    const slot = firstRingOffsets[index]
    return { x: slot.x * noteSpacing, y: slot.y * noteSpacing }
  }
  let ring = 2
  let slot = index - firstRingOffsets.length
  while (slot >= ring * 8) {
    slot -= ring * 8
    ring++
  }
  const perimeter: Array<{ x: number; y: number }> = []
  for (let x = -ring; x <= ring; x++) perimeter.push({ x, y: -ring })
  for (let y = -ring + 1; y <= ring; y++) perimeter.push({ x: ring, y })
  for (let x = ring - 1; x >= -ring; x--) perimeter.push({ x, y: ring })
  for (let y = ring - 1; y > -ring; y--) perimeter.push({ x: -ring, y })
  const point = perimeter[slot]
  return { x: point.x * noteSpacing, y: point.y * noteSpacing }
}
const nodeGroup = (id: string) => topics.find(topic => topic.id === id || topic.notes.some(note => note.id === id))?.id ?? id

export function useWorkspaceGraph(
  magneticField: Readonly<Ref<boolean>>, visibleTopics: Readonly<Ref<Topic[]>>,
  savedPositions: Ref<Record<string, XYPosition>>, loaded: Readonly<Ref<boolean>>,
) {
  const flow = useVueFlow('orbitree-workspace')
  const expanded = reactive(new Set(['cards']))
  const positions = new Map<string, XYPosition>()
  const tweens = new Map<string, gsap.core.Tween>()
  const transitioningTopics = reactive(new Set<string>())
  const branchAnimating = computed(() => transitioningTopics.size > 0)
  const generations = new Map<string, number>()
  const opacities = new Map<string, number>()
  const nodes = ref<Node[]>([])
  const edges = ref<Edge[]>([])
  const draggingId = ref('')
  const gathering = ref(false)
  let gatherTween: gsap.core.Tween | undefined
  let gatherRevision = 0
  let physics: ReturnType<typeof createDragPhysics> | undefined

  function rootPosition(topic: Topic) {
    const index = topics.indexOf(topic)
    return flow.findNode(topic.id)?.position ?? positions.get(topic.id) ?? { x: 300 + index * 385, y: 200 + index * 65 }
  }

  function notePosition(topic: Topic, note: DemoNote, index: number) {
    const origin = rootPosition(topic)
    const offset = noteOffset(index)
    return flow.findNode(note.id)?.position ?? positions.get(note.id) ?? { x: origin.x + offset.x, y: origin.y + offset.y }
  }

  function defaultNotePosition(topic: Topic, index: number) {
    const origin = rootPosition(topic)
    const offset = noteOffset(index)
    return { x: origin.x + offset.x, y: origin.y + offset.y }
  }

  function topicHasOverlappingNodes(topic: Topic, targetNodes: Node[]) {
    const members = [topic.id, ...topic.notes.map(note => note.id)]
      .map(id => targetNodes.find(node => node.id === id))
      .filter((node): node is Node => Boolean(node))
      .map(node => nodeBox(flow.findNode(node.id) ?? node))
    for (let i = 0; i < members.length; i++) {
      const a = members[i]
      for (let j = i + 1; j < members.length; j++) {
        const b = members[j]
        const dx = Math.abs((a.x + a.width / 2) - (b.x + b.width / 2))
        const dy = Math.abs((a.y + a.height / 2) - (b.y + b.height / 2))
        if (dx < (a.width + b.width) / 2 + 28 && dy < (a.height + b.height) / 2 + 28) return true
      }
    }
    return false
  }

  function resetTopicNotePositions(topic: Topic, targetNodes: Node[]) {
    topic.notes.forEach((note, index) => {
      const position = defaultNotePosition(topic, index)
      positions.set(note.id, position)
      const nodeIndex = targetNodes.findIndex(node => node.id === note.id)
      if (nodeIndex >= 0) targetNodes[nodeIndex] = { ...targetNodes[nodeIndex], position }
    })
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

  function addTopic(topic: Topic, targetNodes: Node[], targetEdges: Edge[]) {
    if (!targetNodes.some(node => node.id === topic.id)) {
      targetNodes.push({ id: topic.id, type: 'topic', position: { ...rootPosition(topic) }, data: topic })
    }
    if (expanded.has(topic.id)) {
      const nodeIds = new Set(targetNodes.map(node => node.id))
      for (const [index, note] of topic.notes.entries()) {
        if (!nodeIds.has(note.id)) {
          const position = defaultNotePosition(topic, index)
          positions.set(note.id, position)
          targetNodes.push(noteNode(note, position))
          nodeIds.add(note.id)
        }
      }
      const edgeIds = new Set(targetEdges.map(edge => edge.id))
      targetEdges.push(...branchEdges(topic).filter(edge => !edgeIds.has(edge.id)))
    }
  }

  for (const topic of visibleTopics.value) addTopic(topic, nodes.value, edges.value)
  nodes.value.push(...standaloneNotes.map(note => noteNode(note, savedPositions.value[note.id] ?? { x: 300, y: 200 })))
  watch(loaded, ready => {
    if (!ready) return
    positions.clear()
    for (const [id, position] of Object.entries(savedPositions.value)) positions.set(id, position)
    nodes.value = nodes.value.map(node => ({ ...node, position: positions.get(node.id) ?? node.position }))
  })

  function savePositions() {
    savedPositions.value = Object.fromEntries(positions)
  }

  function moveGraphCenterTo(center: XYPosition) {
    const layout = visibleTopics.value.flatMap(topic => {
      const root = rootPosition(topic)
      return [
        { id: topic.id, position: root, width: 116, height: 116 },
        ...topic.notes.map((note, index) => ({
          id: note.id, position: notePosition(topic, note, index), width: 166, height: 60,
        })),
      ]
    })
    if (!layout.length) return
    const bounds = layout.reduce((result, item) => ({
      left: Math.min(result.left, item.position.x),
      top: Math.min(result.top, item.position.y),
      right: Math.max(result.right, item.position.x + item.width),
      bottom: Math.max(result.bottom, item.position.y + item.height),
    }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity })
    const dx = center.x - (bounds.left + bounds.right) / 2
    const dy = center.y - (bounds.top + bounds.bottom) / 2
    for (const item of layout) {
      const position = { x: item.position.x + dx, y: item.position.y + dy }
      positions.set(item.id, position)
      if (flow.findNode(item.id)) flow.updateNode(item.id, { position })
    }
    savePositions()
  }

  watch(() => `${visibleTopics.value.map(topic => `${topic.id}:${topic.notes.map(note => note.id).join(',')}`).join('|')}#${standaloneNotes.map(note => note.id).join(',')}`, () => {
    const current = visibleTopics.value
    const visible = new Set(current.map(topic => topic.id))
    stopPhysics()
    cancelGather()
    for (const topic of topics) {
      if (visible.has(topic.id)) continue
      if (flow.findNode(topic.id) && !tweens.has(topic.id)) remember(topic)
      cancelBranch(topic)
    }
    const validIds = new Set([...current.flatMap(topic => [topic.id, ...(expanded.has(topic.id) ? topic.notes.map(note => note.id) : [])]), ...standaloneNotes.map(note => note.id)])
    const keptNodeIds = new Set<string>()
    const nextNodes: Node[] = nodes.value.filter(node => {
      if (!validIds.has(node.id) || keptNodeIds.has(node.id)) return false
      keptNodeIds.add(node.id)
      return true
    }).map(node => {
      const topic = current.find(item => item.id === node.id || item.notes.some(note => note.id === node.id))
      return { ...node, data: topic?.id === node.id ? topic : topic?.notes.find(note => note.id === node.id) ?? node.data }
    })
    const nextEdges = edges.value.filter(edge => visible.has(edge.source) && validIds.has(edge.target))
    const existing = new Set(nextNodes.map(node => node.id))
    for (const topic of current) {
      if (!existing.has(topic.id)) { addTopic(topic, nextNodes, nextEdges); continue }
      if (!expanded.has(topic.id)) continue
      topic.notes.forEach((note, index) => {
        if (!existing.has(note.id)) nextNodes.push(noteNode(note, notePosition(topic, note, index)))
      })
    }
    for (const note of standaloneNotes) {
      if (!existing.has(note.id)) nextNodes.push(noteNode(note, positions.get(note.id) ?? savedPositions.value[note.id] ?? { x: 300, y: 200 }))
    }
    let relaidOut = false
    for (const topic of current) {
      if (!expanded.has(topic.id) || !topicHasOverlappingNodes(topic, nextNodes)) continue
      resetTopicNotePositions(topic, nextNodes)
      relaidOut = true
    }
    const edgeIds = new Set(nextEdges.map(edge => edge.id))
    for (const topic of current) if (expanded.has(topic.id)) {
      for (const edge of branchEdges(topic)) if (!edgeIds.has(edge.id)) nextEdges.push(edge)
    }
    nodes.value = nextNodes
    edges.value = nextEdges
    if (relaidOut) savePositions()
    if (loaded.value) {
      const kept = new Set([...topics.flatMap(topic => [topic.id, ...topic.notes.map(note => note.id)]), ...standaloneNotes.map(note => note.id)])
      let removed = false
      for (const id of positions.keys()) if (!kept.has(id)) { positions.delete(id); removed = true }
      if (removed) savePositions()
    }
    void nextTick(relaxMagneticField)
  })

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

  function physicsBoxes(draggedId?: string) {
    const animatingNotes = new Set(topics.filter(item => tweens.has(item.id)).flatMap(item => item.notes.map(note => note.id)))
    return nodes.value
      .filter(item => !animatingNotes.has(item.id) || item.id === draggedId)
      .map(item => ({ ...nodeBox(flow.findNode(item.id) ?? item), group: nodeGroup(item.id) }))
  }

  function startPhysics(boxes: ReturnType<typeof physicsBoxes>, draggedId?: string) {
    physics = createDragPhysics(
      boxes, edges.value, draggedId, () => magneticField.value,
      (id, position) => {
        const current = flow.findNode(id)
        if (!current || (current.position.x === position.x && current.position.y === position.y)) return
        flow.updateNode(id, { position })
        positions.set(id, position)
      },
      () => { physics = undefined; savePositions() },
    )
    return physics
  }

  function relaxMagneticField() {
    if (!magneticField.value || physics || gathering.value || draggingId.value || branchAnimating.value) return
    const boxes = physicsBoxes()
    if (hasMagneticContact(boxes)) startPhysics(boxes).relax()
  }

  watch(magneticField, relaxMagneticField)
  onMounted(relaxMagneticField)

  function cancelBranch(topic: Topic) {
    const generation = (generations.get(topic.id) ?? 0) + 1
    generations.set(topic.id, generation)
    tweens.get(topic.id)?.kill()
    tweens.delete(topic.id)
    transitioningTopics.delete(topic.id)
    return generation
  }

  async function animateBranch(topic: Topic, open: boolean) {
    if (!visibleTopics.value.includes(topic)) return
    cancelGather()
    stopPhysics()
    const generation = cancelBranch(topic)
    transitioningTopics.add(topic.id)
    if (open) topic.notes.forEach(note => positions.delete(note.id))
    const ids = new Set(topic.notes.map(note => note.id))
    const home = rootCenterForNote(topic)
    const starts = topic.notes.map(note => ({ ...(flow.findNode(note.id)?.position ?? home) }))
    const startOpacities = topic.notes.map(note => flow.findNode(note.id) ? opacities.get(note.id) ?? 1 : 0)
    const targets = topic.notes.map((note, index) => open
      ? defaultNotePosition(topic, index)
      : notePosition(topic, note, index))
    topic.notes.forEach(note => {
      if (flow.findNode(note.id)) flow.updateNode(note.id, { style: { pointerEvents: 'none' }, draggable: false })
    })

    if (open) {
      const shown = new Set(nodes.value.map(node => node.id))
      const appearing = topic.notes.filter(note => !shown.has(note.id))
        .map(note => ({ ...noteNode(note, home, 0), style: { opacity: 0, pointerEvents: 'none' as const }, draggable: false }))
      nodes.value = [...nodes.value, ...appearing]
      edges.value = [...edges.value.filter(edge => edge.source !== topic.id), ...branchEdges(topic)]
    }
    await nextTick()
    if (generations.get(topic.id) !== generation) return

    const progress = { value: 0 }
    const move = (settled = false) => {
      const closeTarget = rootCenterForNote(topic)
      topic.notes.forEach((note, index) => {
        const delay = open ? 0.12 + index * 0.035 : index * 0.055
        const t = Math.max(0, (progress.value - delay) / (1 - delay))
        const start = starts[index]
        const end = open ? targets[index] : closeTarget
        const opacity = startOpacities[index] + ((open ? 1 : 0) - startOpacities[index]) * t
        opacities.set(note.id, opacity)
        flow.updateNode(note.id, {
          position: { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t },
          style: { opacity, pointerEvents: settled && open ? 'auto' as const : 'none' as const },
          draggable: open && settled,
        })
      })
    }
    const finish = () => {
      progress.value = 1
      move(true)
      tweens.delete(topic.id)
      if (open) {
        remember(topic)
      }
      else {
        edges.value = edges.value.filter(edge => edge.source !== topic.id)
        nodes.value = nodes.value.filter(node => !ids.has(node.id))
      }
      transitioningTopics.delete(topic.id)
      savePositions()
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    tweens.set(topic.id, gsap.to(progress, { value: 1, duration: open ? 1.1 : 0.65, ease: 'sine.inOut', onUpdate: move, onComplete: finish }))
  }

  function startDrag({ node }: { node: Node }) {
    cancelGather()
    stopPhysics()
    draggingId.value = node.id
    if (branchAnimating.value) return
    const topic = topics.find(item => item.id === node.id || item.notes.some(note => note.id === node.id))
    if (!topic) return
    if (expanded.has(topic.id)) {
      cancelBranch(topic)
      for (const note of topic.notes) {
        opacities.set(note.id, 1)
        flow.updateNode(note.id, { style: { opacity: 1 }, draggable: true })
      }
    }
    startPhysics(physicsBoxes(node.id), node.id).drag(node.position)
  }

  function dragNode({ node }: { node: Node }) {
    positions.set(node.id, { ...node.position })
    physics?.drag(node.position)
  }

  function endDrag({ node }: { node: Node }) {
    draggingId.value = ''
    positions.set(node.id, { ...node.position })
    physics?.release(node.position)
    savePositions()
  }

  function toggleTopic(id: string) {
    const topic = topics.find(item => item.id === id)
    if (!topic) return
    const open = !expanded.has(id)
    if (open) expanded.add(id)
    else expanded.delete(id)
    void animateBranch(topic, open)
  }

  function canClickNode(_id: string) {
    return true
  }

  function noteTarget(id: string) {
    const topic = topics.find(item => item.notes.some(note => note.id === id))
    const index = topic?.notes.findIndex(note => note.id === id) ?? -1
    return topic && index >= 0 ? notePosition(topic, topic.notes[index], index) : undefined
  }

  function setNewNotePosition(id: string, position: XYPosition) {
    positions.set(id, { ...position })
    const node = flow.findNode(id)
    if (node) flow.updateNode(id, { position: { ...position } })
    savePositions()
  }

  function cancelGather() {
    gatherRevision++
    gatherTween?.kill()
    gatherTween = undefined
    gathering.value = false
  }

  async function gatherTopics() {
    cancelGather()
    stopPhysics()
    const revision = gatherRevision
    const { width, height } = flow.dimensions.value
    const groups = visibleTopics.value
    if (!width || !height || !groups.length || draggingId.value) return
    gathering.value = true

    const kept = new Set<string>()
    for (const topic of groups) {
      cancelBranch(topic)
      kept.add(topic.id)
      if (expanded.has(topic.id)) topic.notes.forEach(note => kept.add(note.id))
    }
    edges.value = edges.value.filter(edge => kept.has(edge.target))
    nodes.value = nodes.value.filter(node => kept.has(node.id))
    await nextTick()
    if (revision !== gatherRevision) return

    const roots = groups.map(rootPosition)
    const center = {
      x: (Math.min(...roots.map(point => point.x)) + Math.max(...roots.map(point => point.x))) / 2,
      y: (Math.min(...roots.map(point => point.y)) + Math.max(...roots.map(point => point.y))) / 2,
    }
    const columns = Math.ceil(Math.sqrt(groups.length))
    const rows = Math.ceil(groups.length / columns)
    const moves: GatherNode[] = []
    groups.forEach((topic, index) => {
      const destination = {
        x: center.x + (index % columns - (columns - 1) / 2) * 410,
        y: center.y + (Math.floor(index / columns) - (rows - 1) / 2) * 400,
      }
      const add = (id: string, end: XYPosition, isTopic: boolean) => {
        const node = flow.findNode(id)
        if (!node) return
        opacities.set(id, 1)
        flow.updateNode(id, { style: { opacity: 1 }, draggable: true })
        moves.push({
          id, start: { ...node.position }, end,
          width: node.dimensions.width || (isTopic ? 116 : 166),
          height: node.dimensions.height || (isTopic ? 116 : 60),
        })
      }
      add(topic.id, destination, true)
      if (expanded.has(topic.id)) topic.notes.forEach((note, noteIndex) => {
        const offset = noteOffset(noteIndex)
        add(note.id, { x: destination.x + offset.x, y: destination.y + offset.y }, false)
      })
    })
    if (!moves.length) {
      cancelGather()
      return
    }

    const initialCamera = flow.getViewport()
    const overview = frameGather(moves, 'start', width, height, 0.8)
    const finalCamera = frameGather(moves, 'end', width, height, 1.12)
    const progress = { value: 0 }
    const render = (value: number) => {
      const arrival = gatherEase(Math.max(0, (value - 0.32) / 0.68))
      for (const node of moves) {
        const position = {
          x: gatherMix(node.start.x, node.end.x, arrival),
          y: gatherMix(node.start.y, node.end.y, arrival),
        }
        flow.updateNode(node.id, { position })
        positions.set(node.id, position)
      }
      const camera = value < 0.32
        ? mixGatherCamera(initialCamera, overview, gatherEase(value / 0.32), width, height)
        : mixGatherCamera(overview, finalCamera, arrival, width, height)
      void flow.setViewport(camera)
    }
    const finish = () => {
      render(1)
      gatherTween = undefined
      gathering.value = false
      savePositions()
      relaxMagneticField()
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish()
    else gatherTween = gsap.to(progress, { value: 1, duration: 2.15, ease: 'none', onUpdate: () => render(progress.value), onComplete: finish })
  }

  onBeforeUnmount(() => {
    cancelGather()
    stopPhysics()
    for (const topic of topics) cancelBranch(topic)
  })

  return {
    flow, nodes, edges, expanded, draggingId, gathering, branchAnimating, transitioningTopics, gatherTopics, cancelGather, stopPhysics,
    toggleTopic, noteTarget, setNewNotePosition, startDrag, dragNode, endDrag,
    setNewTopicPosition: (id: string, position: XYPosition) => positions.set(id, position), savePositions, moveGraphCenterTo,
    canClickNode,
  }
}
