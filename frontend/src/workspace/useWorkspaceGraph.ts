import { graphZoomMin } from './graphZoom'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { useVueFlow, type Edge, type Node, type ViewportTransform, type XYPosition } from '@vue-flow/core'
import { gsap } from 'gsap'
import { standaloneNotes, topics, type DemoNote, type DemoTopic } from './demo'
import { createDragPhysics } from './graphDragPhysics'
import { linkedNotePosition, nodeBox, type GraphBounds } from './graphCollision'
import { hasMagneticContact } from './graphMagneticField'
import { frameGather, gatherEase, gatherMix, mixGatherCamera, type GatherNode } from './graphGather'

type Topic = DemoTopic
type BranchOptions = { concurrent?: boolean; fitCamera?: boolean; keepCameraCenter?: boolean; allowSpaceMoves?: boolean; duration?: number; closeDuration?: number; initialDelay?: number; noteIds?: readonly string[]; rootTarget?: XYPosition; moveRoot?: (progress: number) => number; orbitInsets?: { left: number; right: number } }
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
  visibleStandaloneNotes: Readonly<Ref<DemoNote[]>> = computed(() => standaloneNotes),
  gatherOrder: Readonly<Ref<readonly string[]>> = computed(() => []),
  getCanvasSize?: () => { width: number; height: number } | undefined,
  isolatedIds: Readonly<Ref<ReadonlySet<string>>> = computed(() => new Set<string>()),
  boundedCanvas: Readonly<Ref<boolean>> = computed(() => false),
  getMovementBounds?: () => GraphBounds,
) {
  const flow = useVueFlow('orbitree-workspace')
  const expanded = reactive(new Set(['cards']))
  // Empty groups have no open branch to preserve, including after unlinking or pinning the last child.
  watch(() => topics.map(topic => [topic.id, topic.notes.length] as const), groups => {
    for (const [id, count] of groups) if (count === 0) expanded.delete(id)
  }, { immediate: true, flush: 'sync' })
  const positions = new Map<string, XYPosition>()
  const tweens = new Map<string, gsap.core.Tween>()
  const linkTweens = new Map<string, gsap.core.Tween>()
  const mergeSpaceTweens = new Map<string, gsap.core.Tween>()
  const transitioningTopics = reactive(new Set<string>())
  const expansionReservations = shallowRef(new Map<string, XYPosition>())
  const branchReservations = new Map<string, Map<string, XYPosition>>()
  const pendingBranchTransitions = ref(0)
  const pendingBranchTopics = reactive(new Set<string>())
  const pendingBranchCounts = new Map<string, number>()
  const pendingNewNotes = new Set<string>()
  const mergingNotes = ref(false)
  const branchAnimating = computed(() => mergingNotes.value || transitioningTopics.size > 0 || pendingBranchTransitions.value > 0)
  const generations = new Map<string, number>()
  const opacities = new Map<string, number>()
  const nodes = ref<Node[]>([])
  const edges = ref<Edge[]>([])
  const draggingId = ref('')
  const gathering = ref(false)
  let gatherTween: gsap.core.Tween | undefined
  let gatherRevision = 0
  let physics: ReturnType<typeof createDragPhysics> | undefined
  let skipNextMagneticRelax = false
  let skipNextLayoutReflow = false
  let branchQueue: Promise<void> = Promise.resolve()

  function rootPosition(topic: Topic) {
    const position = flow.findNode(topic.id)?.position ?? positions.get(topic.id)
    if (position) return position
    const index = topics.indexOf(topic)
    return { x: 300 + index * 385, y: 200 + index * 65 }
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
      .map(nodeBox)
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

  function reflowTopic(topic: Topic, targetNodes: Node[]) {
    resetTopicNotePositions(topic, targetNodes)
    const targets = topic.notes.map((_, index) => defaultNotePosition(topic, index))
    const moves = planExpansionSpace(topic, targets, targetNodes)
    for (const move of moves) {
      const position = { x: move.start.x + move.delta.x, y: move.start.y + move.delta.y }
      positions.set(move.id, position)
      const nodeIndex = targetNodes.findIndex(node => node.id === move.id)
      if (nodeIndex >= 0) targetNodes[nodeIndex] = { ...targetNodes[nodeIndex], position }
    }
  }

  function rootCenterForNote(topic: Topic) {
    const root = rootPosition(topic)
    return { x: root.x - 25, y: root.y + 28 }
  }

  function noteNode(note: DemoNote, position: XYPosition, opacity = 1): Node {
    return { id: note.id, type: 'note', position: { ...position }, data: note, style: { opacity } }
  }

  function branchEdges(topic: Topic): Edge[] {
    return topic.notes.map((note, index) => {
      const offset = noteOffset(index)
      return {
        id: topic.id + '-' + note.id,
        source: topic.id,
        target: note.id,
        type: 'arc',
        data: { direction: index % 2 ? -1 : 1, restLength: Math.hypot(offset.x, offset.y) },
      }
    })
  }

  function appendBranchEdges(topic: Topic) {
    const edgeIds = new Set(edges.value.map(edge => edge.id))
    const nodeIds = new Set(nodes.value.map(node => node.id))
    const additions = branchEdges(topic).filter(edge => !edgeIds.has(edge.id) && nodeIds.has(edge.target))
    if (additions.length) edges.value = [...edges.value, ...additions]
  }

  function attachToOpenTopic(note: Node, topic: Topic, attach: () => void) {
    const root = nodeBox(flow.findNode(topic.id)!)
    const start = nodeBox(note)
    const occupied = nodes.value.filter(item => item.id !== note.id).map(item => nodeBox(flow.findNode(item.id) ?? item))
    const target = linkedNotePosition(start, root, occupied, noteSpacing, movementBounds())
    const distance = Math.hypot(target.x - start.x, target.y - start.y)
    positions.set(note.id, { x: start.x, y: start.y })
    preservePositionsOnNextRefresh()
    attach()
    // Keep this edge's spring at the chosen length until the branch is reopened.
    const updated = visibleTopics.value.find(item => item.id === topic.id)
    const edge = updated && branchEdges(updated).find(item => item.target === note.id)
    if (edge) {
      edge.data.restLength = Math.hypot(target.x - root.x, target.y - root.y)
      edges.value = [...edges.value, edge]
    }
    if (distance < 1) return
    const move = (position: XYPosition) => {
      positions.set(note.id, position)
      flow.updateNode(note.id, { position })
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      move(target)
      savePositions()
      return
    }
    transitioningTopics.add(topic.id)
    setGraphDraggable(false)
    const progress = { t: 0 }
    linkTweens.set(note.id, gsap.to(progress, {
      t: 1, duration: Math.min(.72, .32 + distance / 1400), ease: 'power2.out',
      onUpdate: () => move({
        x: start.x + (target.x - start.x) * progress.t,
        y: start.y + (target.y - start.y) * progress.t,
      }),
      onComplete: () => {
        linkTweens.delete(note.id)
        transitioningTopics.delete(topic.id)
        restoreGraphDraggingWhenIdle()
        savePositions()
      },
    }))
  }

  function animateNoteLink(noteId: string, topicId: string, onComplete: () => void) {
    const topic = visibleTopics.value.find(item => item.id === topicId)
    const node = flow.findNode(noteId)
    if (!topic || !node) { onComplete(); return }
    cancelGather()
    stopPhysics()
    linkTweens.get(noteId)?.kill()
    if (expanded.has(topicId) && flow.findNode(topicId)) {
      attachToOpenTopic(node, topic, onComplete)
      return
    }
    const start = { ...node.position }
    const target = rootCenterForNote(topic)
    const startOpacity = opacities.get(noteId) ?? 1
    const endOpacity = 0
    const progress = { value: 0 }
    const update = () => {
      const t = progress.value
      const position = {
        x: start.x + (target.x - start.x) * t,
        y: start.y + (target.y - start.y) * t,
      }
      const opacity = startOpacity + (endOpacity - startOpacity) * t
      positions.set(noteId, position)
      opacities.set(noteId, opacity)
      flow.updateNode(noteId, { position, style: { opacity, pointerEvents: 'none' }, draggable: false })
    }
    const finish = () => {
      linkTweens.delete(noteId)
      positions.set(noteId, target)
      opacities.set(noteId, endOpacity)
      flow.updateNode(noteId, {
        position: target,
        style: { opacity: endOpacity, pointerEvents: 'none' },
        draggable: false,
      })
      preservePositionsOnNextRefresh()
      onComplete()
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      progress.value = 1
      update()
      finish()
      return
    }
    linkTweens.set(noteId, gsap.to(progress, {
      value: 1, duration: 0.42, ease: 'power2.inOut', onUpdate: update, onComplete: finish,
    }))
  }

  function animateNoteMerge(
    sourceId: string,
    targetId: string,
    onComplete: (position: XYPosition) => void | Promise<void>,
    getBreathingOffset: (id: string) => XYPosition | undefined = () => undefined,
  ) {
    const source = flow.findNode(sourceId)
    const target = flow.findNode(targetId)
    if (!source || !target || sourceId === targetId || branchAnimating.value) return
    cancelGather()
    stopPhysics()
    mergingNotes.value = true
    setGraphDraggable(false)
    const start = { ...source.position }
    const destination = { ...target.position }
    const targetBox = nodeBox(target)
    const groupPosition = {
      x: destination.x + (targetBox.width - 116) / 2,
      y: destination.y + (targetBox.height - 116) / 2,
    }
    const progress = { value: 0 }
    const update = () => {
      const t = gatherEase(Math.min(1, progress.value * 2))
      const sourceOffset = getBreathingOffset(sourceId) ?? { x: 0, y: 0 }
      const targetOffset = getBreathingOffset(targetId) ?? { x: 0, y: 0 }
      flow.updateNode(sourceId, {
        position: {
          x: gatherMix(start.x, destination.x, t) + (targetOffset.x - sourceOffset.x) * t,
          y: gatherMix(start.y, destination.y, t) + (targetOffset.y - sourceOffset.y) * t,
        },
        style: { opacity: 1 - t, pointerEvents: 'none' }, draggable: false,
      })
    }
    const finish = async () => {
      linkTweens.delete(sourceId)
      preservePositionsOnNextRefresh()
      try {
        await onComplete(groupPosition)
        await nextTick()
      }
      finally {
        // Restore only an aborted merge. During a successful hand-off the source
        // must stay invisible until Vue Flow has removed its old node.
        if (visibleStandaloneNotes.value.some(note => note.id === sourceId) && flow.findNode(sourceId)) {
          flow.updateNode(sourceId, { position: start, style: { opacity: 1, pointerEvents: 'auto' } })
        }
        mergingNotes.value = false
        restoreGraphDraggingWhenIdle()
      }
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return }
    linkTweens.set(sourceId, gsap.to(progress, {
      value: 1, duration: 0.84, ease: 'none', onUpdate: update, onComplete: finish,
    }))
  }

  function makeMergeSpace(position: XYPosition, excludedIds: ReadonlySet<string>, size: { width: number; height: number }): Promise<void> {
    const clearance = 42
    const incoming = { id: '__orbit-release__', ...position, ...size }
    const currentById = new Map(nodes.value.map(node => [node.id, node]))
    const bundles = visibleTopics.value
      .map(topic => {
        const ids = [topic.id, ...(expanded.has(topic.id) ? topic.notes.map(note => note.id) : [])]
          .filter(id => !excludedIds.has(id))
        const boxes = ids.flatMap(id => {
          const node = currentById.get(id) ?? flow.findNode(id)
          return node ? [nodeBox(node)] : []
        })
        return { id: topic.id, boxes }
      })
      .filter(bundle => bundle.boxes.length)
    for (const note of visibleStandaloneNotes.value) {
      if (excludedIds.has(note.id)) continue
      const node = currentById.get(note.id) ?? flow.findNode(note.id)
      if (node) bundles.push({ id: note.id, boxes: [nodeBox(node)] })
    }

    const overlaps = (a: ReturnType<typeof nodeBox>, b: ReturnType<typeof nodeBox>, dx = 0, dy = 0) =>
      Math.abs((a.x + dx + a.width / 2) - (b.x + b.width / 2)) < (a.width + b.width) / 2 + clearance
      && Math.abs((a.y + dy + a.height / 2) - (b.y + b.height / 2)) < (a.height + b.height) / 2 + clearance
    const occupied = [incoming]
    const ordered = bundles.map(bundle => ({
      ...bundle,
      distance: Math.hypot(
        bundle.boxes[0].x + bundle.boxes[0].width / 2 - (incoming.x + incoming.width / 2),
        bundle.boxes[0].y + bundle.boxes[0].height / 2 - (incoming.y + incoming.height / 2),
      ),
    })).sort((a, b) => a.distance - b.distance)
    const moves: Array<{ id: string; start: XYPosition; end: XYPosition }> = []
    for (const bundle of ordered) {
      const fits = (delta: XYPosition) => bundle.boxes.every(box =>
        occupied.every(obstacle => !overlaps(box, obstacle, delta.x, delta.y)))
      let selected = { x: 0, y: 0 }
      if (!fits(selected)) {
        let best = Infinity
        // Test the nearest clear translations along the four axes, then diagonals.
        const candidates = new Set<string>()
        for (const box of bundle.boxes) for (const obstacle of occupied) {
          const xs = [obstacle.x + obstacle.width + clearance - box.x, obstacle.x - clearance - (box.x + box.width)]
          const ys = [obstacle.y + obstacle.height + clearance - box.y, obstacle.y - clearance - (box.y + box.height)]
          for (const x of xs) { candidates.add(`${x},0`); for (const y of ys) candidates.add(`${x},${y}`) }
          for (const y of ys) candidates.add(`0,${y}`)
        }
        for (const candidate of candidates) {
          const [x, y] = candidate.split(',').map(Number)
          const distance = Math.hypot(x, y)
          if (distance < best && fits({ x, y })) { selected = { x, y }; best = distance }
        }
        // Dense layouts may need more than one node-width of travel.
        for (let radius = 1; best === Infinity && radius <= 12; radius++) {
          const distance = radius * 180
          for (let step = -radius; step <= radius; step++) {
            for (const candidate of [
              { x: step * 180, y: -distance }, { x: step * 180, y: distance },
              ...(Math.abs(step) < radius ? [{ x: -distance, y: step * 180 }, { x: distance, y: step * 180 }] : []),
            ]) {
              const score = Math.hypot(candidate.x, candidate.y)
              if (score < best && fits(candidate)) { selected = candidate; best = score }
            }
          }
        }
      }
      for (const box of bundle.boxes) {
        const start = { x: box.x, y: box.y }
        const end = { x: start.x + selected.x, y: start.y + selected.y }
        if (selected.x || selected.y) moves.push({ id: box.id, start, end })
      }
      occupied.push(...bundle.boxes.map(box => ({ ...box, x: box.x + selected.x, y: box.y + selected.y })))
    }
    if (!moves.length) return Promise.resolve()

    const progress = { value: 0 }
    const render = () => {
      const t = progress.value * progress.value * (3 - 2 * progress.value)
      for (const move of moves) {
        const position = {
          x: move.start.x + (move.end.x - move.start.x) * t,
          y: move.start.y + (move.end.y - move.start.y) * t,
        }
        positions.set(move.id, position)
        flow.updateNode(move.id, { position })
      }
    }
    return new Promise(resolve => {
      let tween: gsap.core.Tween | undefined
      const finish = () => {
        render()
        for (const move of moves) if (mergeSpaceTweens.get(move.id) === tween) mergeSpaceTweens.delete(move.id)
        savePositions()
        resolve()
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        progress.value = 1
        finish()
        return
      }
      tween = gsap.to(progress, { value: 1, duration: 0.26, ease: 'power2.inOut', onUpdate: render, onComplete: finish })
      for (const move of moves) {
        mergeSpaceTweens.get(move.id)?.kill()
        mergeSpaceTweens.set(move.id, tween)
      }
    })
  }

  function addTopic(topic: Topic, targetNodes: Node[], targetEdges: Edge[]) {
    if (!targetNodes.some(node => node.id === topic.id)) {
      targetNodes.push({ id: topic.id, type: 'topic', position: { ...rootPosition(topic) }, data: topic })
    }
    if (expanded.has(topic.id) && !pendingBranchTopics.has(topic.id)) {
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
  nodes.value.push(...visibleStandaloneNotes.value.map(note => noteNode(note, savedPositions.value[note.id] ?? { x: 300, y: 200 })))
  watch(loaded, ready => {
    if (!ready) return
    positions.clear()
    for (const [id, position] of Object.entries(savedPositions.value)) positions.set(id, position)
    nodes.value = nodes.value.map(node => ({ ...node, position: positions.get(node.id) ?? node.position }))
    let relaidOut = false
    for (const topic of visibleTopics.value) {
      if (!expanded.has(topic.id) || !topicHasOverlappingNodes(topic, nodes.value)) continue
      reflowTopic(topic, nodes.value)
      relaidOut = true
    }
    if (relaidOut) savePositions()
  })

  function savePositions() {
    savedPositions.value = Object.fromEntries(positions)
  }

  function forgetNodePositions(ids: ReadonlySet<string>) {
    for (const id of ids) {
      positions.delete(id)
      opacities.delete(id)
    }
    savePositions()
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

  watch(() => `${visibleTopics.value.map(topic => `${topic.id}:${topic.notes.map(note => note.id).join(',')}`).join('|')}#${visibleStandaloneNotes.value.map(note => note.id).join(',')}`, () => {
    const preserveLayout = skipNextLayoutReflow
    skipNextLayoutReflow = false
    const current = visibleTopics.value
    const visible = new Set(current.map(topic => topic.id))
    stopPhysics()
    cancelGather()
    for (const topic of topics) {
      if (visible.has(topic.id)) continue
      if (flow.findNode(topic.id) && !tweens.has(topic.id)) remember(topic)
      cancelBranch(topic)
    }
    const validIds = new Set([...current.flatMap(topic => [topic.id, ...(expanded.has(topic.id) ? topic.notes.map(note => note.id) : [])]), ...visibleStandaloneNotes.value.map(note => note.id)])
    const keptNodeIds = new Set<string>()
    const nextNodes: Node[] = nodes.value.filter(node => {
      if (!validIds.has(node.id) || keptNodeIds.has(node.id)) return false
      keptNodeIds.add(node.id)
      return true
    }).map(node => {
      const topic = current.find(item => item.id === node.id || item.notes.some(note => note.id === node.id))
      const live = flow.findNode(node.id)
      return {
        ...node, position: { ...(positions.get(node.id) ?? live?.position ?? node.position) },
        style: live?.style ?? node.style,
        data: topic?.id === node.id ? topic : topic?.notes.find(note => note.id === node.id) ?? node.data,
      }
    })
    const nextEdges = edges.value.filter(edge => expanded.has(edge.source)
      && current.some(topic => topic.id === edge.source && topic.notes.some(note => note.id === edge.target))
      && validIds.has(edge.target))
    const existing = new Set(nextNodes.map(node => node.id))
    for (const topic of current) {
      if (!existing.has(topic.id)) { addTopic(topic, nextNodes, nextEdges); continue }
      // The queued animation creates its children hidden at the group centre.
      // Rendering them here first exposes a frame at their final positions.
      if (!expanded.has(topic.id) || (pendingBranchTopics.has(topic.id) && !transitioningTopics.has(topic.id))) continue
      topic.notes.forEach((note, index) => {
        if (!existing.has(note.id) && !pendingNewNotes.has(note.id)) nextNodes.push(noteNode(note, notePosition(topic, note, index)))
      })
    }
    for (const note of visibleStandaloneNotes.value) {
      if (!existing.has(note.id)) nextNodes.push(noteNode(note, positions.get(note.id) ?? savedPositions.value[note.id] ?? { x: 300, y: 200 }))
    }
    let relaidOut = false
    if (!preserveLayout) {
      for (const topic of current) {
        if (!expanded.has(topic.id) || pendingBranchTopics.has(topic.id) || !topicHasOverlappingNodes(topic, nextNodes)) continue
        reflowTopic(topic, nextNodes)
        relaidOut = true
      }
    }
    const edgeIds = new Set(nextEdges.map(edge => edge.id))
    for (const topic of current) if (expanded.has(topic.id)) {
      for (const edge of branchEdges(topic)) {
        if (edgeIds.has(edge.id) || pendingBranchTopics.has(topic.id)) continue
        nextEdges.push(edge)
      }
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
    if (skipNextMagneticRelax) skipNextMagneticRelax = false
    else void nextTick(relaxMagneticField)
  })

  function remember(topic: Topic) {
    for (const id of [topic.id, ...topic.notes.map(note => note.id)]) {
      const node = flow.findNode(id)
      if (node) positions.set(id, { ...node.position })
    }
  }

  function settledNodeSnapshot(node: Node): Node {
    const live = flow.findNode(node.id)
    const opacity = opacities.get(node.id)
    return {
      ...node,
      position: { ...(positions.get(node.id) ?? live?.position ?? node.position) },
      style: { ...(typeof live?.style === 'object' ? live.style : typeof node.style === 'object' ? node.style : {}),
        ...(opacity === undefined ? {} : { opacity }) },
    }
  }

  function stopPhysics() {
    physics?.stop()
    physics = undefined
  }

  function setGraphDraggable(enabled: boolean) {
    const collapsedNotes = enabled
      ? new Set(topics.filter(topic => !expanded.has(topic.id)).flatMap(topic => topic.notes.map(note => note.id)))
      : undefined
    nodes.value.forEach(node => {
      const draggable = enabled && !collapsedNotes?.has(node.id)
      // Vue Flow may already have newer animation positions and styles than
      // the v-model snapshot. Replacing that snapshot restores opacity: 0.
      node.draggable = draggable
      const current = flow.findNode(node.id)
      if (current && current.draggable !== draggable) flow.updateNode(node.id, { draggable })
    })
  }

  function restoreGraphDraggingWhenIdle() {
    if (!branchAnimating.value) setGraphDraggable(true)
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
      movementBounds(),
      50 / flow.getViewport().zoom,
    )
    return physics
  }

  function movementBounds(): GraphBounds | undefined {
    if (!boundedCanvas.value) return
    return getMovementBounds?.()
  }

  function relaxMagneticField() {
    if (!magneticField.value || physics || gathering.value || draggingId.value || branchAnimating.value) return
    const boxes = physicsBoxes()
    if (hasMagneticContact(boxes)) startPhysics(boxes).relax()
  }

  function resumePhysicsAfterRelease() {
    if (gathering.value || draggingId.value || branchAnimating.value) return
    stopPhysics()
    startPhysics(physicsBoxes()).relax()
  }

  function preservePositionsOnNextRefresh() {
    skipNextMagneticRelax = true
    skipNextLayoutReflow = true
  }

  watch(magneticField, relaxMagneticField)
  watch(boundedCanvas, stopPhysics)
  onMounted(relaxMagneticField)

  function cancelBranch(topic: Topic) {
    const generation = (generations.get(topic.id) ?? 0) + 1
    generations.set(topic.id, generation)
    tweens.get(topic.id)?.kill()
    tweens.delete(topic.id)
    transitioningTopics.delete(topic.id)
    clearExpansionReservation(topic.id)
    restoreGraphDraggingWhenIdle()
    return generation
  }

  function clearExpansionReservation(topicId: string, expected?: Map<string, XYPosition>) {
    const reservation = branchReservations.get(topicId)
    if (!reservation || (expected && reservation !== expected)) return
    const next = new Map(expansionReservations.value)
    for (const [id, position] of reservation) {
      if (next.get(id) === position) next.delete(id)
    }
    branchReservations.delete(topicId)
    expansionReservations.value = next
  }

  function planExpansionSpace(topic: Topic, noteTargets: XYPosition[], currentNodes: Node[] = nodes.value, rootPositionOverride?: XYPosition) {
    const clearance = 42
    const openingBoxes = [
      flow.findNode(topic.id) && rootPositionOverride
        ? { ...flow.findNode(topic.id)!, position: rootPositionOverride }
        : flow.findNode(topic.id),
      ...topic.notes.map((note, index) => {
        const existing = flow.findNode(note.id)
        return existing
          ? { ...existing, position: noteTargets[index] }
          : { ...noteNode(note, noteTargets[index]), dimensions: { width: 166, height: 60 } }
      }),
    ].filter((node): node is NonNullable<typeof node> => Boolean(node)).map(nodeBox)
    if (!openingBoxes.length) return [] as { id: string; start: XYPosition; delta: XYPosition }[]

    const currentById = new Map(currentNodes.map(node => [node.id, node]))
    const bundleBoxes = (ids: string[]) => [...new Set(ids)].flatMap(id => {
      const node = currentById.get(id) ?? flow.findNode(id)
      return node ? [nodeBox(node)] : []
    })
    const bundles = visibleTopics.value
      .filter(other => other.id !== topic.id)
      .map(other => ({ topic: other, boxes: bundleBoxes([other.id, ...(expanded.has(other.id) ? other.notes.map(note => note.id) : [])]) }))
      .filter(bundle => bundle.boxes.length)
    for (const note of visibleStandaloneNotes.value) {
      if (flow.findNode(note.id)) bundles.push({ topic: { id: note.id, title: note.title, notes: [note] }, boxes: bundleBoxes([note.id]) })
    }

    const boundsCenter = (boxes: typeof openingBoxes) => {
      const left = Math.min(...boxes.map(box => box.x))
      const right = Math.max(...boxes.map(box => box.x + box.width))
      const top = Math.min(...boxes.map(box => box.y))
      const bottom = Math.max(...boxes.map(box => box.y + box.height))
      return { x: (left + right) / 2, y: (top + bottom) / 2 }
    }
    const openingCenter = boundsCenter(openingBoxes)
    const orderedBundles = bundles.map(({ boxes }) => {
      const center = boundsCenter(boxes)
      return { boxes, distance: Math.hypot(center.x - openingCenter.x, center.y - openingCenter.y) }
    })
    orderedBundles.sort((a, b) => a.distance - b.distance)

    const overlaps = (a: typeof openingBoxes[number], b: typeof openingBoxes[number], dx = 0, dy = 0) =>
      Math.abs((a.x + dx + a.width / 2) - (b.x + b.width / 2)) < (a.width + b.width) / 2 + clearance
      && Math.abs((a.y + dy + a.height / 2) - (b.y + b.height / 2)) < (a.height + b.height) / 2 + clearance
    const occupied = [...openingBoxes]
    const moves: { id: string; start: XYPosition; delta: XYPosition }[] = []

    for (const bundle of orderedBundles) {
      const fits = (delta: XYPosition) => bundle.boxes.every(box =>
        occupied.every(obstacle => !overlaps(box, obstacle, delta.x, delta.y)))
      const origin = { x: 0, y: 0 }
      if (fits(origin)) {
        occupied.push(...bundle.boxes)
        continue
      }
      const xs = new Set([0])
      const ys = new Set([0])
      for (const box of bundle.boxes) for (const obstacle of occupied) {
        xs.add(obstacle.x + obstacle.width + clearance - box.x)
        xs.add(obstacle.x - clearance - (box.x + box.width))
        ys.add(obstacle.y + obstacle.height + clearance - box.y)
        ys.add(obstacle.y - clearance - (box.y + box.height))
      }
      const near = (values: Set<number>) => [...values].sort((a, b) => Math.abs(a) - Math.abs(b)).slice(0, 24)
      let selected = origin
      let bestScore = Infinity
      const consider = (x: number, y: number) => {
        const distance = Math.hypot(x, y)
        if (distance >= bestScore) return
        const delta = { x, y }
        if (!fits(delta)) return
        const score = distance
        if (score < bestScore) {
          bestScore = score
          selected = delta
        }
      }
      const nearY = near(ys)
      for (const x of near(xs)) for (const y of nearY) consider(x, y)
      for (let radius = 1; bestScore === Infinity && radius <= 12; radius++) {
        const distance = radius * 180
        for (let step = -radius; step <= radius; step++) {
          consider(step * 180, -distance)
          consider(step * 180, distance)
          if (step !== -radius && step !== radius) {
            consider(-distance, step * 180)
            consider(distance, step * 180)
          }
        }
      }
      if (selected.x || selected.y) {
        for (const box of bundle.boxes) {
          const start = { x: box.x, y: box.y }
          moves.push({ id: box.id, start, delta: { ...selected } })
        }
      }
      occupied.push(...bundle.boxes.map(box => ({ ...box, x: box.x + selected.x, y: box.y + selected.y })))
    }
    return moves
  }

  function expansionViewport(topic: Topic, noteTargets: XYPosition[], spaceMoves: { id: string; start: XYPosition; delta: XYPosition }[], options: BranchOptions) {
    const { width, height } = flow.dimensions.value
    if (!width || !height) return undefined
    const { rootTarget, orbitInsets } = options
    // Include stationary pins too. Moving groups are already counted at their
    // planned destinations below, so don't also frame their old positions.
    const moving = new Set(spaceMoves.map(move => move.id))
    const otherPins = orbitInsets ? visibleTopics.value
      .filter(other => other.id !== topic.id && isolatedIds.value.has(other.id))
      .flatMap(other => [other.id, ...other.notes.map(note => note.id)])
      .flatMap(id => {
        const node = flow.findNode(id)
        return node && !moving.has(id) ? [nodeBox(node)] : []
      }) : []
    const boxes = [
      ...otherPins,
      nodeBox({ ...(flow.findNode(topic.id) ?? { id: topic.id, type: 'topic', position: rootPosition(topic) }),
        position: rootTarget ?? rootPosition(topic) }),
      ...topic.notes.map((note, index) => {
        const node = flow.findNode(note.id) ?? noteNode(note, noteTargets[index])
        return nodeBox({ ...node, position: noteTargets[index] })
      }),
      ...spaceMoves.flatMap(item => {
        const node = flow.findNode(item.id) ?? nodes.value.find(candidate => candidate.id === item.id)
        return node ? [nodeBox({ ...node, position: { x: item.start.x + item.delta.x, y: item.start.y + item.delta.y } })] : []
      }),
    ]
    const left = Math.min(...boxes.map(box => box.x))
    const right = Math.max(...boxes.map(box => box.x + box.width))
    const top = Math.min(...boxes.map(box => box.y))
    const bottom = Math.max(...boxes.map(box => box.y + box.height))
    const cameraStart = flow.getViewport()
    const margin = { left: orbitInsets?.left ?? 24, right: orbitInsets?.right ?? 24, top: 24, bottom: 88 }
    const screenLeft = left * cameraStart.zoom + cameraStart.x
    const screenRight = right * cameraStart.zoom + cameraStart.x
    const screenTop = top * cameraStart.zoom + cameraStart.y
    const screenBottom = bottom * cameraStart.zoom + cameraStart.y
    if (screenLeft >= margin.left && screenRight <= width - margin.right
      && screenTop >= margin.top && screenBottom <= height - margin.bottom) return undefined

    let zoom = Math.max(graphZoomMin, Math.min(
      cameraStart.zoom,
      (width - margin.left - margin.right) / Math.max(1, right - left),
      (height - margin.top - margin.bottom) / Math.max(1, bottom - top),
    ))
    const centerX = (left + right) / 2
    const centerY = (top + bottom) / 2
    const viewCenterY = (margin.top + height - margin.bottom) / 2
    let cameraEnd: ViewportTransform
    if (options.keepCameraCenter) {
      const screenCenterX = width / 2
      const screenCenterY = height / 2
      const worldCenterX = (screenCenterX - cameraStart.x) / cameraStart.zoom
      const worldCenterY = (screenCenterY - cameraStart.y) / cameraStart.zoom
      const fitLeft = worldCenterX > left ? (screenCenterX - margin.left) / (worldCenterX - left) : Infinity
      const fitRight = right > worldCenterX ? (width - margin.right - screenCenterX) / (right - worldCenterX) : Infinity
      const fitTop = worldCenterY > top ? (screenCenterY - margin.top) / (worldCenterY - top) : Infinity
      const fitBottom = bottom > worldCenterY ? (height - margin.bottom - screenCenterY) / (bottom - worldCenterY) : Infinity
      zoom = Math.max(graphZoomMin, Math.min(cameraStart.zoom, zoom, fitLeft, fitRight, fitTop, fitBottom))
      cameraEnd = {
        x: screenCenterX - worldCenterX * zoom,
        y: screenCenterY - worldCenterY * zoom,
        zoom,
      }
    } else {
      cameraEnd = {
        x: (margin.left + width - margin.right) / 2 - centerX * zoom,
        y: viewCenterY - centerY * zoom,
        zoom,
      }
    }
    return { cameraStart, cameraEnd, width, height }
  }

  async function animateBranch(topic: Topic, open: boolean, options: BranchOptions = {}) {
    if (!visibleTopics.value.includes(topic)) return
    const requestedIds = options.noteIds && new Set(options.noteIds)
    const notes = topic.notes.filter(note => requestedIds ? requestedIds.has(note.id) : !pendingNewNotes.has(note.id))
    if (requestedIds && !notes.length) return
    cancelGather()
    stopPhysics()
    const generation = cancelBranch(topic)
    transitioningTopics.add(topic.id)
    setGraphDraggable(false)
    if (open) notes.forEach(note => positions.delete(note.id))
    const noteIds = notes.map(note => note.id)
    const ids = new Set(noteIds)
    const home = rootCenterForNote(topic)
    const rootStart = rootPosition(topic)
    const rootTravel = options.rootTarget
      ? { x: options.rootTarget.x - rootStart.x, y: options.rootTarget.y - rootStart.y }
      : { x: 0, y: 0 }
    const starts = notes.map(note => open ? { ...home } : { ...(flow.findNode(note.id)?.position ?? home) })
    const startOpacities = notes.map(note => open ? 0 : flow.findNode(note.id) ? opacities.get(note.id) ?? 1 : 0)
    const allTargets = open ? topic.notes.map((note, index) => ids.has(note.id)
      ? defaultNotePosition(topic, index) : notePosition(topic, note, index)) : []
    if (open && requestedIds) {
      // Adding a child must not reset or displace the manually arranged branch.
      const occupied = nodes.value.filter(node => !ids.has(node.id))
        .map(node => {
          const live = flow.findNode(node.id) ?? node
          return nodeBox({ ...live, position: positions.get(node.id) ?? live.position })
        })
      for (const note of notes) {
        let slot = 0
        let candidate = defaultNotePosition(topic, slot)
        const blocked = () => occupied.some(box =>
          candidate.x < box.x + box.width + 42 && candidate.x + 166 + 42 > box.x
          && candidate.y < box.y + box.height + 42 && candidate.y + 60 + 42 > box.y)
        while (blocked()) candidate = defaultNotePosition(topic, ++slot)
        allTargets[topic.notes.indexOf(note)] = candidate
        occupied.push({ id: note.id, ...candidate, width: 166, height: 60 })
      }
    }
    const targets = notes.map(note => allTargets[topic.notes.indexOf(note)])
    const finalTargets = allTargets.map(target => ({ x: target.x + rootTravel.x, y: target.y + rootTravel.y }))
    const spaceMoves = open && !requestedIds && options.allowSpaceMoves !== false
      ? planExpansionSpace(topic, finalTargets, nodes.value, options.rootTarget) : []
    const cameraPlan = open && options.fitCamera !== false
      ? expansionViewport(topic, finalTargets, spaceMoves, options) : undefined
    let reservation: Map<string, XYPosition> | undefined
    if (open) {
      reservation = new Map(notes.map((note, index) => [note.id, finalTargets[topic.notes.indexOf(note)]]))
      for (const item of spaceMoves) reservation.set(item.id, { x: item.start.x + item.delta.x, y: item.start.y + item.delta.y })
      branchReservations.set(topic.id, reservation)
      expansionReservations.value = new Map([...expansionReservations.value, ...reservation])
    }
    if (open) {
      const shown = new Set(nodes.value.map(node => node.id))
      const appearing = notes.filter(note => !shown.has(note.id))
        .map(note => ({ ...noteNode(note, home, 0), style: { opacity: 0, pointerEvents: 'none' as const }, draggable: false }))
      const resetChildren = nodes.value.map(node => ids.has(node.id)
        ? { ...node, position: { ...home }, style: { ...node.style, opacity: 0, pointerEvents: 'none' as const }, draggable: false }
        : settledNodeSnapshot(node))
      nodes.value = [...resetChildren, ...appearing]
      notes.forEach(note => opacities.set(note.id, 0))
      appendBranchEdges(topic)
    } else {
      noteIds.forEach((id, index) => {
        flow.updateNode(id, { style: { opacity: startOpacities[index], pointerEvents: 'none' }, draggable: false })
      })
    }
    await nextTick()
    if (generations.get(topic.id) !== generation) return

    const progress = { value: 0 }
    const orbitFlight = Boolean(options.moveRoot)
    const initialDelay = open || orbitFlight ? (options.initialDelay ?? 0.12) : 0
    // On large branches even the last note gets at least 30% of the animation to travel.
    const stagger = Math.min(open || orbitFlight ? 0.035 : 0.055, (0.7 - initialDelay) / Math.max(1, noteIds.length - 1))
    const lastNoteProgress = new Float64Array(noteIds.length)
    let lastFrameProgress = 0
    const move = () => {
      if (progress.value === lastFrameProgress) return
      lastFrameProgress = progress.value
      const settled = progress.value === 1
      // Match the camera to the root so automatic framing keeps its screen path straight.
      const flightProgress = options.moveRoot?.(progress.value)
      const currentHome = options.rootTarget ? rootCenterForNote(topic) : home
      const closeTarget = open ? home : currentHome
      // Reverse the same stagger and easing so all notes disappear before travel.
      const noteProgress = orbitFlight && !open ? 1 - progress.value
        : open && !orbitFlight ? gatherEase(progress.value) : progress.value
      const spaceProgress = flightProgress ?? (open ? 1 - (1 - progress.value) ** 2 : progress.value)
      if (cameraPlan) {
        void flow.setViewport(mixGatherCamera(cameraPlan.cameraStart, cameraPlan.cameraEnd, flightProgress ?? gatherEase(progress.value), cameraPlan.width, cameraPlan.height))
      }
      for (const item of spaceMoves) {
        const position = {
          x: item.start.x + item.delta.x * spaceProgress,
          y: item.start.y + item.delta.y * spaceProgress,
        }
        flow.updateNode(item.id, { position })
        positions.set(item.id, position)
      }
      const currentTravel = { x: currentHome.x - home.x, y: currentHome.y - home.y }
      noteIds.forEach((id, index) => {
        const delay = initialDelay + index * stagger
        const local = Math.max(0, Math.min(1, (noteProgress - delay) / (1 - delay)))
        const t = !orbitFlight ? local : open ? gatherEase(local) : 1 - gatherEase(local)
        // Even a still-hidden child must follow a flying root during its stagger delay.
        if (lastNoteProgress[index] === t && !settled && !options.rootTarget) return
        lastNoteProgress[index] = t
        const start = open && options.rootTarget ? currentHome : starts[index]
        const target = targets[index]
        const end = open ? { x: target.x + currentTravel.x, y: target.y + currentTravel.y } : closeTarget
        const targetOpacity = open ? 1 : 0
        const opacity = settled ? targetOpacity : startOpacities[index] + (targetOpacity - startOpacities[index]) * t
        const position = settled ? { ...end } : { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }
        positions.set(id, position)
        opacities.set(id, opacity)
        flow.updateNode(id, {
          position,
          style: { opacity, pointerEvents: settled && open ? 'auto' : 'none' },
          draggable: open && settled,
        })
      })
    }
    await new Promise<void>(resolve => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        progress.value = 1
        move()
        tweens.delete(topic.id)
        if (open) {
          nodes.value = nodes.value.map(settledNodeSnapshot)
          appendBranchEdges(topic)
        }
        else {
          edges.value = edges.value.filter(edge => edge.source !== topic.id)
          nodes.value = nodes.value.filter(node => !ids.has(node.id))
        }
        transitioningTopics.delete(topic.id)
        restoreGraphDraggingWhenIdle()
        savePositions()
        if (reservation) void nextTick(() => clearExpansionReservation(topic.id, reservation))
        resolve()
      }
      const interrupted = () => {
        if (settled) return
        settled = true
        progress.value = 1
        move()
        if (open) {
          nodes.value = nodes.value.map(settledNodeSnapshot)
          appendBranchEdges(topic)
        } else {
          edges.value = edges.value.filter(edge => edge.source !== topic.id)
          nodes.value = nodes.value.filter(node => !ids.has(node.id))
        }
        tweens.delete(topic.id)
        transitioningTopics.delete(topic.id)
        restoreGraphDraggingWhenIdle()
        savePositions()
        if (reservation) clearExpansionReservation(topic.id, reservation)
        resolve()
      }

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        finish()
        return
      }
      tweens.set(topic.id, gsap.to(progress, {
        value: 1, duration: open ? (options.duration ?? 1.1) : (options.closeDuration ?? 0.65), ease: open || orbitFlight ? 'none' : 'sine.inOut',
        onUpdate: move, onComplete: finish, onInterrupt: interrupted,
      }))
    })
  }

  function startDrag({ node }: { node: Node }) {
    if (branchAnimating.value) {
      const saved = positions.get(node.id)
      if (saved) flow.updateNode(node.id, { position: { ...saved }, draggable: false })
      return
    }
    cancelGather()
    stopPhysics()
    draggingId.value = node.id
    const topic = visibleTopics.value.find(item => item.id === node.id || item.notes.some(note => note.id === node.id))
    if (topic && expanded.has(topic.id)) {
      if (tweens.has(topic.id) || branchReservations.has(topic.id)) cancelBranch(topic)
      for (const note of topic.notes) {
        const child = flow.findNode(note.id)
        if (!child) continue
        if ((opacities.get(note.id) ?? 1) !== 1) opacities.set(note.id, 1)
        const style = child.style
        if ((child.draggable ?? flow.nodesDraggable.value) && typeof style !== 'function'
          && (style?.opacity == null || Number(style.opacity) === 1)
          && (style?.pointerEvents == null || style.pointerEvents === 'auto' || style.pointerEvents === 'all')) continue
        flow.updateNode(note.id, { style: { opacity: 1 }, draggable: true })
      }
    }
    startPhysics(physicsBoxes(node.id), node.id).drag(node.position)
  }

  function dragNode({ node }: { node: Node }) {
    if (draggingId.value !== node.id) return
    positions.set(node.id, { ...node.position })
    physics?.drag(node.position)
  }

  function endDrag({ node }: { node: Node }) {
    if (draggingId.value !== node.id) return
    draggingId.value = ''
    positions.set(node.id, { ...node.position })
    physics?.release(node.position)
    savePositions()
  }

  function toggleTopic(id: string, options: BranchOptions = {}) {
    const topic = visibleTopics.value.find(item => item.id === id)
    if (!topic || pendingBranchTopics.has(id) || transitioningTopics.has(id)) return
    if (!topic.notes.length) {
      expanded.delete(id)
      return
    }
    const open = !expanded.has(id)
    if (open) expanded.add(id)
    else expanded.delete(id)
    return queueBranch(topic, open, options)
  }

  function queueBranch(topic: Topic, open: boolean, options: BranchOptions = {}) {
    const id = topic.id
    pendingBranchTopics.add(id)
    pendingBranchCounts.set(id, (pendingBranchCounts.get(id) ?? 0) + 1)
    pendingBranchTransitions.value++
    if (pendingBranchTransitions.value === 1) setGraphDraggable(false)
    const previousQueue = branchQueue
    const transition = (options.concurrent ? Promise.resolve() : previousQueue).then(() => animateBranch(topic, open, options)).catch(() => undefined).finally(() => {
      const remaining = (pendingBranchCounts.get(id) ?? 1) - 1
      if (remaining) pendingBranchCounts.set(id, remaining)
      else { pendingBranchCounts.delete(id); pendingBranchTopics.delete(id) }
      options.noteIds?.forEach(noteId => pendingNewNotes.delete(noteId))
      pendingBranchTransitions.value = Math.max(0, pendingBranchTransitions.value - 1)
      restoreGraphDraggingWhenIdle()
    })
    branchQueue = Promise.all([previousQueue, transition]).then(() => {})
    return transition
  }

  function animateNewNote(topicId: string, noteId: string) {
    const topic = visibleTopics.value.find(item => item.id === topicId)
    if (!topic) return
    if (!expanded.has(topicId)) { toggleTopic(topicId); return }
    // Reserve the new child before the data watcher can render it at full opacity.
    pendingNewNotes.add(noteId)
    queueBranch(topic, true, { noteIds: [noteId] })
  }

  function prepareTopicsForCleanup(targets: Topic[]) {
    for (const topic of targets) {
      if (expanded.has(topic.id) || pendingBranchTopics.has(topic.id)) continue
      expanded.add(topic.id)
      queueBranch(topic, true, { fitCamera: false, duration: 0.42 })
    }
    return branchQueue
  }

  function canClickNode(_id: string) {
    return true
  }

  function noteTarget(id: string) {
    const topic = visibleTopics.value.find(item => item.notes.some(note => note.id === id))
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
    if (branchAnimating.value || draggingId.value) return
    for (const topic of visibleTopics.value.filter(item => !isolatedIds.value.has(item.id))) {
      if (!expanded.has(topic.id)) continue
      expanded.delete(topic.id)
      queueBranch(topic, false, { fitCamera: false, duration: 0.25 })
    }
    await branchQueue
    const revision = gatherRevision
    const { width, height } = flow.dimensions.value
    const groups = visibleTopics.value.filter(topic => !isolatedIds.value.has(topic.id))
      .map(topic => topic.notes.some(note => isolatedIds.value.has(note.id)) ? { ...topic, notes: topic.notes.filter(note => !isolatedIds.value.has(note.id)) } : topic)
    const standalone = visibleStandaloneNotes.value.filter(note => !isolatedIds.value.has(note.id))
    if (!width || !height || (!groups.length && !standalone.length) || draggingId.value) return
    gathering.value = true

    const kept = new Set<string>(nodes.value.filter(node => isolatedIds.value.has(node.id)).map(node => node.id))
    for (const topic of groups) {
      cancelBranch(topic)
      kept.add(topic.id)
      if (expanded.has(topic.id)) topic.notes.forEach(note => kept.add(note.id))
    }
    standalone.forEach(note => kept.add(note.id))
    edges.value = edges.value.filter(edge => kept.has(edge.target))
    nodes.value = nodes.value.filter(node => kept.has(node.id))
    await nextTick()
    if (revision !== gatherRevision) return

    const roots = [
      ...groups.map(rootPosition),
      ...standalone.map(note => flow.findNode(note.id)?.position ?? positions.get(note.id) ?? { x: 300, y: 200 }),
    ]
    const center = {
      x: (Math.min(...roots.map(point => point.x)) + Math.max(...roots.map(point => point.x))) / 2,
      y: (Math.min(...roots.map(point => point.y)) + Math.max(...roots.map(point => point.y))) / 2,
    }
    const items = [
      ...groups.map(topic => ({ type: 'topic' as const, topic })),
      ...standalone.map(note => ({ type: 'standalone' as const, note })),
    ]
    const priority = new Map(gatherOrder.value.map((id, index) => [id, index]))
    items.sort((a, b) => (priority.get(a.type === 'topic' ? a.topic.id : a.note.id) ?? Infinity)
      - (priority.get(b.type === 'topic' ? b.topic.id : b.note.id) ?? Infinity))
    const cellWidth = 210
    const cellHeight = 160
    const columns = Math.max(1, Math.min(items.length,
      Math.ceil(Math.sqrt(items.length * (width / height) * cellHeight / cellWidth))))
    const spiralTargets = items.map((_, index) => ({
      x: (index % columns) * cellWidth,
      y: Math.floor(index / columns) * cellHeight,
    }))
    const spiralCenter = {
      x: spiralTargets.reduce((sum, point) => sum + point.x, 0) / spiralTargets.length,
      y: spiralTargets.reduce((sum, point) => sum + point.y, 0) / spiralTargets.length,
    }
    const moves: GatherNode[] = []
    items.forEach((item, index) => {
      const destination = {
        x: center.x + spiralTargets[index].x - spiralCenter.x,
        y: center.y + spiralTargets[index].y - spiralCenter.y,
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
      if (item.type === 'standalone') add(item.note.id, destination, false)
      else {
        add(item.topic.id, destination, true)
        if (expanded.has(item.topic.id)) item.topic.notes.forEach((note, noteIndex) => {
          const offset = noteOffset(noteIndex)
          add(note.id, { x: destination.x + offset.x, y: destination.y + offset.y }, false)
        })
      }
    })
    if (!moves.length) {
      cancelGather()
      return
    }

    // The nebula is anchored at world (0, 0). Center the actual node bounds
    // there, rather than around the old positions or the average grid cell.
    const offsetX = (Math.min(...moves.map(node => node.end.x))
      + Math.max(...moves.map(node => node.end.x + node.width))) / 2
    const offsetY = (Math.min(...moves.map(node => node.end.y))
      + Math.max(...moves.map(node => node.end.y + node.height))) / 2
    for (const node of moves) {
      node.end = { x: node.end.x - offsetX, y: node.end.y - offsetY }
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
    for (const tween of linkTweens.values()) tween.kill()
    linkTweens.clear()
    for (const tween of new Set(mergeSpaceTweens.values())) tween.kill()
    mergeSpaceTweens.clear()
  })

  return {
    flow, nodes, edges, expanded, draggingId, gathering, branchAnimating, transitioningTopics, expansionReservations, gatherTopics, cancelGather, stopPhysics, resumePhysicsAfterRelease, animateNoteMerge, makeMergeSpace,
    toggleTopic, animateNewNote, animateNoteLink, prepareTopicsForCleanup, noteTarget, setNewNotePosition, preservePositionsOnNextRefresh, startDrag, dragNode, endDrag,
    setNewTopicPosition: (id: string, position: XYPosition) => positions.set(id, position), savePositions, forgetNodePositions, moveGraphCenterTo,
    canClickNode,
  }
}
