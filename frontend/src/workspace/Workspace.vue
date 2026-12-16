<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { Handle, Position, VueFlow, type CoordinateExtent, type FlowEvents, type TransitionOptions, type ViewportTransform, type XYPosition } from '@vue-flow/core'
import { standaloneNotes, topics, type DemoNote, type DemoTopic } from './demo'
import { graphZoomMin } from './graphZoom'
import { useWorkspaceData } from './useWorkspaceData'
import AppearanceDrawer from './AppearanceDrawer.vue'
import DrawerPanel from './DrawerPanel.vue'
import WorkspaceBackup from './WorkspaceBackup.vue'
import CanvasEdges from './CanvasEdges.vue'
import GraphBackground from './GraphBackground.vue'
import AutoGrowTextarea from './AutoGrowTextarea.vue'
import NoteLinks from './NoteLinks.vue'
import NoteSubtasks from './NoteSubtasks.vue'
import LinkAnimation from './LinkAnimation.vue'
import BlackHole from './BlackHole.vue'
import OrbitDock from './OrbitDocks.vue'
import CompletionMark from './CompletionMark.vue'
import ImportancePicker from './ImportancePicker.vue'
import ImportancePulse from './ImportancePulse.vue'
import NoteHint from './NoteHint.vue'
import SmoothRing from './SmoothRing.vue'
import { normalizeOrbitSlots, placeInOrbit, orbitCapacity, orbitLaunchFrame, orbitNotesStart, orbitRevealEnd, orbitTransferDuration, orbitTransferFrame, orbitTransferSplit, type OrbitItem } from './orbit'
import TreeNoteRow from './TreeNoteRow.vue'
import TreePin from './TreePin.vue'
import { useTreeOrder } from './useTreeOrder'
import { priorityAnimationKey, useAppearance } from './useAppearance'
import { useGraphBreathing } from './useGraphBreathing'
import { useBlackHole } from './useBlackHole'
import { prepareCleanupDecorations, prepareCleanupDust } from './cleanupDust'
import { prepareDeletion } from './gravityCollapse'
import { useWormhole } from './useWormhole'
import { clampGraphBox, graphEdgeInset, nodeBox } from './graphCollision'
import { frameGather } from './graphGather'
import { setTelegramSurfaceColors } from '../WebApp'
import { useWorkspaceGraph } from './useWorkspaceGraph'
import { nextGroupTitle } from './groupTitle'
import { topicTitleStyle } from './groupTitleStyle'
import '@vue-flow/core/dist/style.css'
import './workspace.css'
import './graph-palettes.css'

const workspaceGrid = ref<HTMLDivElement | null>(null)
const { visibleTopics, archivedTopics, visibleStandaloneNotes, archivedStandaloneNotes, archivedCount, archiveCompleted, forgetArchivedItems, restoreArchivedItems, storedLocally } = useWormhole()
const {
  deletionAnimation, setDeletionAnimation,
  priorityAnimation, setPriorityAnimation,
  palette, background, error, chainAnimation, edgeSpeed, linkAnimation, linkSpeed, setLinkAnimation, setLinkSpeed, breathing, breathingStrength,
  magneticField, infiniteCanvas, setInfiniteCanvas, setPalette, setBackground, setChainAnimation, setEdgeSpeed,
  setBreathing, setBreathingStrength, setMagneticField, blackHoleEnabled,
  orbitEnabled, setOrbitEnabled, orbitLeft, orbitRight, setOrbitSide, tooltipsEnabled, setTooltipsEnabled,
} = useAppearance()
provide(priorityAnimationKey, priorityAnimation)
const edgeAnimationDuration = computed(() => {
  const slowDuration = 6
  const fastDuration = 0.82 / 1.18
  const progress = (edgeSpeed.value - 1) / 99
  return slowDuration * (fastDuration / slowDuration) ** progress
})
const gridColor = computed(() => ({
  standard: '#e7e1ff45', neon: '#69edff43', monochrome: '#ffffff38',
  ocean: '#69e2d543', amethyst: '#ffabd23f', aqua: '#68e6e044',
})[palette.value])

const { completed, savedPositions, saveError, loaded, treePreferences, orbitSlots, snapshot, restore } = useWorkspaceData()
const orbitIds = computed(() => new Set(orbitSlots.value.filter((id): id is string => Boolean(id))))
const orbitProtectedIds = computed(() => new Set([
  ...orbitIds.value,
  ...topics.filter(topic => orbitIds.value.has(topic.id)).flatMap(topic => topic.notes.map(note => note.id)),
]))
const orbitProtectedRoots = computed(() => new Set(topics.filter(topic =>
  orbitIds.value.has(topic.id) || topic.notes.some(note => orbitIds.value.has(note.id))).map(topic => topic.id)))
const orbitMedia = window.matchMedia('(min-width: 1021px) and (hover: hover) and (pointer: fine)')
const orbitDesktop = ref(orbitMedia.matches)
function updateOrbitDesktop() { orbitDesktop.value = orbitMedia.matches }
onMounted(() => orbitMedia.addEventListener('change', updateOrbitDesktop))
onBeforeUnmount(() => orbitMedia.removeEventListener('change', updateOrbitDesktop))
watch([loaded, () => [...topics.flatMap(topic => [topic.id, ...topic.notes.map(note => note.id)]), ...standaloneNotes.map(note => note.id)].join('|')], () => {
  if (!loaded.value) return
  const valid = new Set([...topics.flatMap(topic => [topic.id, ...topic.notes.map(note => note.id)]), ...standaloneNotes.map(note => note.id)])
  const next = normalizeOrbitSlots(orbitSlots.value.map(id => id && valid.has(id) ? id : null))
  if (next.some((id, index) => id !== orbitSlots.value[index])) orbitSlots.value = next
})
const parentByNote = computed(() => {
  const parents = new Map<string, DemoTopic>()
  for (const topic of topics) {
    for (const note of topic.notes) parents.set(note.id, topic)
  }
  return parents
})
const standaloneIds = computed(() => new Set(standaloneNotes.map(note => note.id)))
const treeOrder = useTreeOrder(treePreferences)
const treeTopics = computed(() => treeOrder.sort(shownTopics.value, 'topics'))
const treeNotes = computed(() => new Map(shownTopics.value.map(topic => [topic.id, treeOrder.sort(topic.notes, `topic:${topic.id}`)])))
const treeStandaloneNotes = computed(() => treeOrder.sort(shownStandaloneNotes.value, 'standalone'))
type DeletedEntry =
  | { kind: 'topic'; topic: DemoTopic; index: number; completedIds: string[]; activeNoteId?: string; selectedTopicId: string }
  | { kind: 'note'; topicId: string; note: DemoNote; index: number; wasCompleted: boolean; activeNoteId?: string; selectedTopicId: string }
  | { kind: 'standalone-note'; note: DemoNote; index: number; wasCompleted: boolean; activeNoteId?: string; selectedTopicId: string }
const undoStack: DeletedEntry[] = []
const redoStack: DeletedEntry[] = []
const completedTopics = computed(() => new Set(
  [...archivedTopics.value, ...topics.filter(topic => topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id)))].map(topic => topic.id),
))
const clearableTopics = computed(() => visibleTopics.value.filter(topic => !orbitProtectedRoots.value.has(topic.id) && topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id))))
const clearableStandaloneNotes = computed(() => visibleStandaloneNotes.value.filter(note => !orbitProtectedIds.value.has(note.id) && completed.has(note.id)))
const activeNote = ref<DemoNote | undefined>(visibleTopics.value[0]?.notes[0])
const activeGroup = ref<DemoTopic>()
const activeGroupText = computed({
  get: () => activeGroup.value?.text ?? '',
  set: (value: string) => { if (activeGroup.value) activeGroup.value.text = value },
})
const activeGroupLinks = computed<string[]>({
  get: () => activeGroup.value?.links ?? [],
  set: (value: string[]) => { if (activeGroup.value) activeGroup.value.links = value },
})
watch(loaded, ready => {
  if (!ready) return
  const id = activeNote.value?.id
  activeNote.value = [...visibleTopics.value.flatMap(topic => topic.notes), ...visibleStandaloneNotes.value].find(note => note.id === id)
    ?? visibleTopics.value[0]?.notes[0] ?? visibleStandaloneNotes.value[0]
})
const imageGallery = computed(() => activeGroup.value
  ? activeGroup.value.images ?? []
  : activeNote.value?.images?.length ? activeNote.value.images : activeNote.value?.image ? [activeNote.value.image] : [])
const currentGalleryImage = computed(() => imageGallery.value[imageIndex.value])
const wormholeOpen = ref(false)
const shownTopics = computed(() => wormholeOpen.value ? archivedTopics.value : visibleTopics.value)
const shownStandaloneNotes = computed(() => wormholeOpen.value ? archivedStandaloneNotes.value : visibleStandaloneNotes.value)
const orbitActive = computed(() => orbitDesktop.value && orbitEnabled.value && !wormholeOpen.value)
const orbitDisabling = ref(false)
const orbitLeftProgress = ref<number>()
const orbitRightProgress = ref<number>()
function updateOrbitFormation(side: 'left' | 'right', progress: number) {
  if (side === 'left') orbitLeftProgress.value = progress
  else orbitRightProgress.value = progress
}
const orbitDock = ref<InstanceType<typeof OrbitDock>>()
const openOrbitTopics = ref(new Set<string>())
const orbitFlightBusy = ref(false)
const orbitGroupPulse = ref<{ id: string; key: number } | null>(null)
let orbitGroupPulseKey = 0
const orbitFlightDuration = 1.22
const graphTopics = computed(() => !orbitActive.value ? shownTopics.value : shownTopics.value
  .filter(topic => !orbitIds.value.has(topic.id) || openOrbitTopics.value.has(topic.id)).map(topic => topic.notes.some(note => orbitIds.value.has(note.id))
    ? { ...topic, notes: topic.notes.filter(note => !orbitIds.value.has(note.id)) } : topic))
const graphStandaloneNotes = computed(() => !orbitActive.value ? shownStandaloneNotes.value
  : shownStandaloneNotes.value.filter(note => !orbitIds.value.has(note.id)))
const groupImportance = computed(() => new Map(topics.map(topic => {
  let level = topic.importance
  if (!expanded.has(topic.id)) {
    for (const note of topic.notes) {
      if (note.importance && (!level || note.importance > level)) level = note.importance
    }
  }
  return [topic.id, level] as const
})))
const editedGroup = computed(() => topics.find(topic => topic.id === activeGroup.value?.id))
const orbitItems = computed<(OrbitItem | null)[]>(() => orbitSlots.value.map(id => {
  if (!id) return null
  const topic = visibleTopics.value.find(item => item.id === id)
  if (topic) return { id, title: topic.title, kind: 'topic', importance: groupImportance.value.get(id), count: topic.notes.length, completed: topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id)) }
  const note = [...visibleTopics.value.flatMap(topic => topic.notes), ...visibleStandaloneNotes.value].find(item => item.id === id)
  return note ? {
    id, title: note.title, kind: 'note', completed: completed.has(id),
    hasImage: Boolean(note.images?.length || note.image),
    importance: note.importance,
    subtaskCount: note.subtasks?.length ?? 0,
    completedSubtaskCount: note.subtasks?.filter(subtask => subtask.done).length ?? 0,
  } : null
}))
const shownBackground = computed(() => wormholeOpen.value ? 'space' : background.value)
const savedViews: { main?: ViewportTransform; wormhole?: ViewportTransform } = {}
const treeVisible = ref(false)
const detailVisible = ref(false)
const mobilePanel = ref<'graph' | 'tree' | 'detail'>('graph')
const treePinned = ref(false)
let detailDismissedOnPointer = false
const detailDismissedClicks = new WeakSet<Event>()
let recentNodePointer: { x: number; y: number; at: number } | undefined
const imageOpen = ref(false)
const imageIndex = ref(0)
const detailImageInput = ref<HTMLInputElement>()
const cleanupRunning = ref(false)
const cleanupAnimationActive = ref(false)
const cleanupMode = ref<'archive' | 'delete' | 'purge-archive'>('archive')
const deleteAllDialog = ref<HTMLDialogElement>()
const deleteScope = ref<'board' | 'archive'>('board')
const cleanupDissolvingIds = ref(new Set<string>())
const restoringArchivedIds = ref(new Set<string>())
const archiveRestoreTimers = new Map<string, number>()
const archiveRestoreDuration = 480
let pasteShortcutExpiresAt = 0
const selectedTopicId = ref('')
const renamingTopicId = ref('')
const topicRenameSurface = ref<'tree' | 'detail' | 'graph'>('tree')
const topicTitleDraft = ref('')
const topicRenameScreen = ref<XYPosition>({ x: 12, y: 12 })
const graphRenameForm = ref<HTMLFormElement>()
const draft = ref<{ kind: 'topic' | 'note'; topicId?: string; title: string; screen: XYPosition; position: XYPosition }>()
const draftImages = ref<string[]>([])
let pendingTopicPointer: { id: string; pointerId: number; x: number; y: number } | undefined
let pendingNotePointer: { note: DemoNote; pointerId: number; x: number; y: number; moved: boolean; dismissDetail: boolean } | undefined
const noteLinkDrag = ref<{
  noteId: string
  pointerId: number
  from: XYPosition
  sourceOffset: XYPosition
  point: XYPosition
  targetId?: string
}>()
const recentlyLinkedTopicId = ref('')
let linkFlashTimer: ReturnType<typeof setTimeout> | undefined
const unlinkingNoteIds = ref(new Set<string>())
const fadingEdgeNoteIds = computed(() => new Set([...unlinkingNoteIds.value, ...cleanupDissolvingIds.value]))
const mergingTargetId = ref('')
const mergingGroupTitle = ref('')
const mergingMorphSize = ref({ width: 166, height: 60 })
const mergingMorphRingRect = computed(() => {
  const { width, height } = mergingMorphSize.value
  const radiusX = 57 * width / 116
  const radiusY = 57 * height / 116
  return { x: width / 2 - radiusX, y: height / 2 - radiusY, width: radiusX * 2, height: radiusY * 2 }
})
const draftInput = ref<HTMLInputElement>()
const draftForm = ref<HTMLFormElement>()
let draftViewportWidth = 0
const graphElement = ref<HTMLElement>()
const graphControls = ref<HTMLElement>()
function getGraphUsableSize() {
  const graph = graphElement.value
  if (!graph) return undefined
  const controls = graphControls.value
  const covered = controls ? graph.getBoundingClientRect().bottom - controls.getBoundingClientRect().top : 0
  return { width: graph.clientWidth, height: Math.max(1, graph.clientHeight - covered) }
}
async function syncTelegramColors() {
  await nextTick()
  const graph = graphElement.value
  const header = graph?.closest('.workspace')?.querySelector('.workspace-bar')
  if (!graph || !header) return
  const canvasColor = getComputedStyle(graph).backgroundColor
  document.body.style.backgroundColor = canvasColor
  setTelegramSurfaceColors(getComputedStyle(header).backgroundColor === 'rgba(0, 0, 0, 0)'
    ? getComputedStyle(graph.closest('.workspace')!).backgroundColor : getComputedStyle(header).backgroundColor, canvasColor)
}
watch([palette, wormholeOpen], syncTelegramColors, { flush: 'post' })
onMounted(syncTelegramColors)

const {
  flow, nodes, edges, expanded, draggingId, branchAnimating, transitioningTopics, expansionReservations, gathering, gatherTopics, cancelGather, stopPhysics, resumePhysicsAfterRelease, animateNoteMerge, makeMergeSpace,
  toggleTopic: toggleGraphTopic, animateNewNote, animateNoteLink, noteTarget, setNewNotePosition, preservePositionsOnNextRefresh, startDrag, dragNode, endDrag, canClickNode, setNewTopicPosition, savePositions, forgetNodePositions, moveGraphCenterTo,
} = useWorkspaceGraph(magneticField, graphTopics, savedPositions, loaded, graphStandaloneNotes,
  computed(() => [...treeTopics.value, ...treeStandaloneNotes.value]
    .map(item => item.id)), getGraphUsableSize, orbitProtectedIds, computed(() => !infiniteCanvas.value), () => ({
      left: graphExtent.value[0][0], top: graphExtent.value[0][1],
      right: graphExtent.value[1][0], bottom: graphExtent.value[1][1],
    }))
watch(orbitActive, active => {
  if (active) return
  for (const id of openOrbitTopics.value) expanded.delete(id)
  openOrbitTopics.value.clear()
}, { flush: 'sync' })

type OrbitGraphDrag = Parameters<typeof startDrag>[0]
function orbitGraphSlot({ node }: OrbitGraphDrag) {
  const graph = graphElement.value
  if (!orbitActive.value || !graph || !orbitDock.value) return null
  // Vue Flow can emit the last move before the DOM has painted the new position.
  const bounds = graph.getBoundingClientRect()
  const camera = viewport.value
  const box = nodeBox(flow.findNode(node.id) ?? node)
  const drift = nodeOffset(node.id)
  return orbitDock.value.hitTest({
    x: bounds.left + camera.x + (node.position.x + box.width / 2 + (drift?.x ?? 0)) * camera.zoom,
    y: bounds.top + camera.y + (node.position.y + box.height / 2 + (drift?.y ?? 0)) * camera.zoom,
    width: box.width * camera.zoom, height: box.height * camera.zoom,
  }, node.id)
}
let orbitPickup: { center: XYPosition; card: HTMLElement; image?: HTMLElement } | undefined
function startOrbitGraphDrag(event: OrbitGraphDrag) {
  const card = orbitActive.value && graphCardElement(event.node.id)
  orbitPickup?.image?.remove()
  orbitPickup = card ? { center: cardCenter(card), card } : undefined
  startDrag(event)
}
// Over a free slot, show the pickup point just like the dimmed pin on a drag out.
function showOrbitPickup(overSlot: boolean) {
  if (!orbitPickup || !graphElement.value) return
  if (overSlot && !orbitPickup.image) {
    const { card, center } = orbitPickup
    const image = card.cloneNode(true) as HTMLElement
    image.inert = true
    image.setAttribute('aria-hidden', 'true')
    image.removeAttribute('data-topic-id')
    image.removeAttribute('data-note-id')
    image.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'))
    Object.assign(image.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '5', opacity: '0.42',
      left: center.x - card.offsetWidth / 2 + 'px', top: center.y - card.offsetHeight / 2 + 'px',
      transform: `scale(${viewport.value.zoom})`, transition: 'none',
    })
    graphElement.value.append(image)
    orbitPickup.image = image
  }
  if (orbitPickup.image) orbitPickup.image.style.visibility = overSlot ? 'visible' : 'hidden'
}
onBeforeUnmount(() => orbitPickup?.image?.remove())
function moveOrbitGraphDrag(event: OrbitGraphDrag) {
  dragNode(event)
  showOrbitPickup(orbitGraphSlot(event) != null)
}
function endOrbitGraphDrag(event: OrbitGraphDrag) {
  const slot = orbitGraphSlot(event)
  showOrbitPickup(slot != null)
  const image = orbitPickup?.image
  orbitPickup = undefined
  endDrag(event)
  if (slot != null) void dockOnOrbit(event.node.id, slot, true, image).finally(() => image?.remove())
  else image?.remove()
  orbitDock.value?.clearHover()
}
function orbitCardElement(id: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-orbit-id]')).find(element => element.dataset.orbitId === id)
}
function graphCardElement(id: string) {
  const node = Array.from(graphElement.value?.querySelectorAll<HTMLElement>('.vue-flow__node[data-id]') ?? [])
    .find(element => element.dataset.id === id)
  return node?.querySelector<HTMLElement>('.topic-node, .note-node')
}
const orbitSwapIds = ref<string[]>([])
const transferFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
function transferSnapshot(element: HTMLElement) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.classList.remove('orbit-transfer-hidden')
  const originals = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))]
  const copies = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))]
  originals.forEach((original, index) => {
    const computed = getComputedStyle(original)
    const copy = copies[index]
    for (let i = 0; i < computed.length; i++) {
      const property = computed.item(i)
      copy.style.setProperty(property, computed.getPropertyValue(property))
    }
    copy.removeAttribute('id')
    copy.style.transition = 'none'
    copy.style.animation = 'none'
    copy.style.pointerEvents = 'none'
    copy.style.visibility = 'visible'
  })
  clone.querySelectorAll('.node-sheen, .node-tooltip, .note-content-tooltip, .node-delete-action, .topic-add-note, .orbit-action, .orbit-release').forEach(element => element.remove())
  Object.assign(clone.style, {
    position: 'absolute', left: '0', top: '0', margin: '0', visibility: 'visible', opacity: '1',
    width: element.offsetWidth + 'px', height: element.offsetHeight + 'px',
    transform: 'none', transformOrigin: '0 0', boxShadow: 'none', outline: 'none',
    mixBlendMode: element.matches('.topic-node, .orbit-topic') ? 'normal' : 'plus-lighter',
  })
  return { element: clone, width: element.offsetWidth, height: element.offsetHeight }
}
function orbitTeleportAccent(element: HTMLElement) {
  return getComputedStyle(element).getPropertyValue('--accent').trim()
    || getComputedStyle(graphElement.value ?? document.documentElement).getPropertyValue('--accent').trim()
    || '#67e6d1'
}
function cardCenter(card: HTMLElement) {
  const box = card.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

function sparkStyle(origin: XYPosition, point: XYPosition, opacity: number, trail: number) {
  const dx = point.x - origin.x
  const dy = point.y - origin.y
  return {
    opacity: String(opacity),
    width: `${Math.min(80 * trail, Math.hypot(dx, dy))}px`,
    transform: `translate3d(${point.x}px, ${point.y}px, 0) rotate(${Math.atan2(dy, dx)}rad)`,
  }
}

async function animateOrbitTransfers(
  ids: string[], prepareTargets: () => Promise<Map<string, HTMLElement | undefined>>,
  options: { pickup?: HTMLElement; onProgress?: (progress: number, time: number) => void } = {},
) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await prepareTargets()
    options.onProgress?.(1, 1)
    return
  }
  const animations: Animation[] = []
  const journeys = ids.flatMap(id => {
    // A drag preview already sits at the destination. Keep the original pickup point.
    const preview = options.pickup ? graphCardElement(id) : Array.from(document.querySelectorAll<HTMLElement>('[data-orbit-drag-id]'))
      .find(element => element.dataset.orbitDragId === id)
    const source = options.pickup ?? (preview ? orbitCardElement(id) : graphCardElement(id) ?? orbitCardElement(id))
    if (!source) return []
    const from = cardCenter(source)
    const spark = document.createElement('span')
    spark.className = 'orbit-teleport-spark'
    spark.setAttribute('aria-hidden', 'true')
    spark.style.setProperty('--teleport-accent', orbitTeleportAccent(source))
    return [{ id, source, preview, from, spark }]
  })
  const cards = new Set<HTMLElement>()
  function cardAnimation(card: HTMLElement, opacity: number) {
    cards.add(card)
    card.classList.add('orbit-transfer-card')
    return (frame: ReturnType<typeof orbitTransferFrame>) => {
      card.style.setProperty('--transfer-scale', String(frame.scale))
      card.style.setProperty('--transfer-opacity', String(frame.opacity * opacity))
    }
  }
  const duration = orbitFlightDuration * 1000 * orbitTransferDuration
  async function play(start: number, end: number, draw: (frame: ReturnType<typeof orbitTransferFrame>) => void) {
    const began = performance.now()
    const render = (time: number) => {
      draw(orbitTransferFrame(time))
      options.onProgress?.(time ** 3 * (time * (time * 6 - 15) + 10), time)
    }
    render(start)
    await new Promise<void>(resolve => {
      const tick = (now: number) => {
        const time = Math.min(end, start + Math.max(0, now - began) / duration)
        render(time)
        if (time < end) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
  }
  document.body.classList.add('orbit-transfer-active')
  orbitDock.value?.clearHover()
  try {
    const departures = journeys.map(({ source, preview, spark }) => {
      if (preview) animations.push(preview.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 150, easing: 'ease-out', fill: 'forwards',
      }))
      document.body.append(spark)
      return cardAnimation(source, Number(getComputedStyle(source).opacity))
    })
    await play(0, orbitTransferSplit, frame => {
      journeys.forEach(({ from, spark }, index) => {
        departures[index](frame)
        Object.assign(spark.style, sparkStyle(from, from, frame.spark, 0))
      })
    })
    options.pickup?.remove()
    const targets = await prepareTargets()
    await nextTick()
    const arrivals = journeys.flatMap(({ id, from, spark }) => {
      const target = targets.get(id)
      if (!target) { spark.remove(); return [] }
      return [{ from, to: cardCenter(target), spark, reveal: cardAnimation(target, 1) }]
    })
    await play(orbitTransferSplit, 1, frame => {
      for (const { from, to, spark, reveal } of arrivals) {
        const point = {
          x: from.x + (to.x - from.x) * frame.travel,
          y: from.y + (to.y - from.y) * frame.travel,
        }
        Object.assign(spark.style, sparkStyle(from, point, frame.spark, frame.trail))
        reveal(frame)
      }
    })
  } finally {
    animations.forEach(animation => animation.cancel())
    cards.forEach(card => {
      card.classList.remove('orbit-transfer-card')
      card.style.removeProperty('--transfer-scale')
      card.style.removeProperty('--transfer-opacity')
    })
    journeys.forEach(({ spark }) => spark.remove())
    document.body.classList.remove('orbit-transfer-active')
  }
}
async function animateOrbitReorder(id: string, slot: number, next: (string | null)[]) {
  const from = orbitSlots.value.indexOf(id)
  if (from < 0 || from === slot) return
  const outward = Math.floor(from / orbitCapacity) !== Math.floor(slot / orbitCapacity)
  const otherId = orbitSlots.value[slot]
  const journeys = [{ id, from, to: slot }, ...(otherId ? [{ id: otherId, from: slot, to: from }] : [])]
    .flatMap(journey => {
      const card = orbitCardElement(journey.id)
      if (!card) return []
      const bounds = card.getBoundingClientRect()
      const snapshot = transferSnapshot(card)
      const layer = document.createElement('div')
      Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: bounds.width + 'px', height: bounds.height + 'px',
        zIndex: '24', pointerEvents: 'none', willChange: 'transform', isolation: 'isolate' })
      snapshot.element.style.transform = 'scale(' + bounds.width / snapshot.width + ',' + bounds.height / snapshot.height + ')'
      snapshot.element.style.opacity = openOrbitTopics.value.has(journey.id) ? '0.16' : '1'
      const spark = outward ? document.createElement('span') : undefined
      if (spark) {
        spark.className = 'orbit-teleport-spark orbit-swap-spark'
        spark.setAttribute('aria-hidden', 'true')
        spark.style.setProperty('--teleport-accent', orbitTeleportAccent(card))
        document.body.append(spark)
      }
      layer.setAttribute('aria-hidden', 'true')
      layer.append(snapshot.element)
      document.body.append(layer)
      const place = (progress: number, drawSpark = true) => {
        const sameSide = Math.floor(journey.from / orbitCapacity) === Math.floor(journey.to / orbitCapacity)
        const start = orbitDock.value?.getOrbitPoint(journey.from)
        const end = orbitDock.value?.getOrbitPoint(journey.to)
        const point = sameSide ? orbitDock.value?.getOrbitPoint(journey.from + (journey.to - journey.from) * progress)
          : start && end ? { x: start.x + (end.x - start.x) * progress, y: start.y + (end.y - start.y) * progress } : undefined
        const scale = outward ? progress < 0.4 ? 1 - 0.94 * progress / 0.4 : progress > 0.6 ? 0.06 + 0.94 * (progress - 0.6) / 0.4 : 0.06 : 1
        if (point) {
          layer.style.transform = 'translate3d(' + (point.x - bounds.width / 2) + 'px,' + (point.y - bounds.height / 2) + 'px,0) scale(' + scale + ')'
          layer.style.opacity = String(!outward || progress < 0.4 || progress > 0.6)
        }
        if (point && spark) {
          const angle = Math.atan2((end?.y ?? point.y) - (start?.y ?? point.y), (end?.x ?? point.x) - (start?.x ?? point.x))
          const pulse = Math.sin(Math.PI * progress)
          const sparkWidth = 18 + pulse * 34
          const arrivalFade = 1 - Math.min(1, Math.max(0, (progress - 0.78) / 0.22))
          spark.style.opacity = String(drawSpark ? (0.72 + pulse * 0.28) * arrivalFade : 0)
          spark.style.width = `${sparkWidth}px`
          spark.style.transform = `translate3d(${point.x - sparkWidth / 2}px,${point.y - 1}px,0) rotate(${angle}rad)`
        }
      }
      place(0)
      return [{ ...journey, layer, spark, place }]
    })
  orbitSwapIds.value = journeys.map(journey => journey.id)
  document.body.classList.add('orbit-transfer-active')
  orbitDock.value?.clearHover()
  try {
    await nextTick()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const started = performance.now()
    const duration = 600 + Math.abs(slot - from) * 120
    await new Promise<void>(resolve => {
      const frame = (now: number) => {
        const t = reduced ? 1 : Math.min(1, (now - started) / duration)
        const eased = t * t * t * (t * (t * 6 - 15) + 10)
        journeys.forEach(journey => {
          journey.place(eased, true)
        })
        if (t < 1) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    orbitSlots.value = next
    await nextTick()
    orbitSwapIds.value = []
    await nextTick()
  } finally {
    journeys.forEach(journey => { journey.layer.remove(); journey.spark?.remove() })
    orbitSwapIds.value = []
    document.body.classList.remove('orbit-transfer-active')
  }
}
function detachOrbitNote(id: string) {
  const parent = parentByNote.value.get(id)
  if (!parent) return
  const index = parent.notes.findIndex(note => note.id === id)
  if (index < 0) return
  preservePositionsOnNextRefresh()
  const [note] = parent.notes.splice(index, 1)
  standaloneNotes.push(note)
  edges.value = edges.value.filter(edge => !(edge.source === parent.id && edge.target === id))
}
async function dockOnOrbit(id: string, slot: number, fromGraph = false, pickup?: HTMLElement) {
  if (!orbitActive.value || orbitFlightBusy.value || branchAnimating.value || cleanupRunning.value) return
  // A group on the canvas may use a free slot or return to its own reserved slot.
  if (fromGraph && orbitSlots.value[slot] && orbitSlots.value[slot] !== id) return
  const next = placeInOrbit(orbitSlots.value, id, slot)
  const returningToOwnSlot = fromGraph && openOrbitTopics.value.has(id) && orbitSlots.value[slot] === id
  if (!returningToOwnSlot && next.every((item, index) => item === orbitSlots.value[index])) return
  orbitFlightBusy.value = true
  cancelGather(); preservePositionsOnNextRefresh()
  try {
    if (!fromGraph && orbitSlots.value.includes(id)) {
      await animateOrbitReorder(id, slot, next)
      return
    }
    const topic = topics.find(item => item.id === id)
    stopPhysics()
    if (topic && expanded.has(id)) await toggleGraphTopic(id)
    await animateOrbitTransfers([id], async () => {
      openOrbitTopics.value.delete(id)
      detachOrbitNote(id)
      expanded.delete(id)
      orbitSlots.value = next
      await nextTick()
      return new Map([[id, orbitCardElement(id)]])
    }, { pickup })
  } finally { orbitFlightBusy.value = false }
}
async function dropFromOrbit(id: string, slot: number | null, point: XYPosition) {
  if (orbitFlightBusy.value || branchAnimating.value) return
  if (slot !== null) { await dockOnOrbit(id, slot); return }
  const box = graphElement.value?.getBoundingClientRect()
  if (!box) return
  orbitFlightBusy.value = true
  cancelGather(); preservePositionsOnNextRefresh()
  const topic = topics.find(item => item.id === id)
  const center = flow.screenToFlowCoordinate({
    x: Math.max(box.left + 100, Math.min(box.right - 100, point.x)),
    y: Math.max(box.top + 80, Math.min(box.bottom - 100, point.y)),
  })
  const size = topic ? { width: 116, height: 116 } : { width: 166, height: 60 }
  const position = { x: center.x - size.width / 2, y: center.y - size.height / 2 }
  const spaceReady = makeMergeSpace(position, new Set([id]), size)
  try {
    await animateOrbitTransfers([id], async () => {
      openOrbitTopics.value.delete(id)
      // Clear any overlap before the arriving card is rendered on the canvas.
      await spaceReady
      // Older saved pins may still have a parent; releasing them must also produce a standalone note.
      detachOrbitNote(id)
      if (topic) expanded.delete(id)
      if (topic) setNewTopicPosition(id, position)
      else setNewNotePosition(id, position)
      orbitSlots.value = orbitSlots.value.map(item => item === id ? null : item)
      await nextTick()
      flow.updateNode(id, { position })
      resetBreathingOffset(id)
      await nextTick()
      return new Map([[id, graphCardElement(id) ?? undefined]])
    })
  } finally { orbitFlightBusy.value = false }
}
async function changeOrbitEnabled(enabled: boolean, side?: 'left' | 'right') {
  if (orbitDisabling.value) return
  if (enabled) {
    if (side === 'right') orbitRightProgress.value = 0
    else if (side === 'left') orbitLeftProgress.value = 0
    else { orbitLeftProgress.value = 0; orbitRightProgress.value = 0 }
    if (side) setOrbitSide(side, true)
    else setOrbitEnabled(true)
    await nextTick()
    await orbitDock.value?.assemble(side)
    return
  }
  orbitDisabling.value = true
  try {
    // Let an existing transfer finish before taking a snapshot of all pins.
    while (!loaded.value || orbitFlightBusy.value || branchAnimating.value || draggingId.value) await transferFrame()
    orbitFlightBusy.value = true
    cancelGather()
    const ids = orbitSlots.value.filter((id, index): id is string => Boolean(id) && (!side || (side === 'left' ? index < orbitCapacity : index >= orbitCapacity)))
    const openIds = ids.filter(id => openOrbitTopics.value.has(id))
    await Promise.all(openIds.filter(id => expanded.has(id)).map(id =>
      toggleGraphTopic(id, { concurrent: true, closeDuration: 0.55 })))
    const bounds = graphElement.value?.getBoundingClientRect()
    const positions = new Map(ids.map((id, index) => {
      const live = openOrbitTopics.value.has(id) ? findNode(id)?.position : undefined
      const topic = topics.find(item => item.id === id)
      const halfWidth = topic ? 58 : 83
      const halfHeight = topic ? 58 : 30
      const slot = orbitSlots.value.indexOf(id)
      const anchor = orbitDock.value?.getAnchorCenter(slot)
      // Fan out from the arc's middle, including empty slots in the geometry.
      // Leave space for the full-size cards before handing them back to physics.
      const direction = (slot % orbitCapacity - 2) / 2
      const horizontalDirection = slot < orbitCapacity ? 1 : -1
      const angle = direction * .42
      const zoom = viewport.value.zoom
      const marginX = halfWidth * zoom + 24
      const marginY = halfHeight * zoom + 24
      const usableHeight = getGraphUsableSize()?.height ?? bounds?.height ?? 700
      const center = bounds ? flow.screenToFlowCoordinate({
        x: Math.max(bounds.left + marginX, Math.min(bounds.right - marginX, (anchor?.x ?? bounds.left + 125) + horizontalDirection * Math.cos(angle) * 110)),
        y: Math.max(bounds.top + marginY, Math.min(bounds.top + usableHeight - marginY,
          (anchor?.y ?? bounds.top + 100 + index * 140) + Math.sin(angle) * 110)),
      }) : { x: 350, y: 120 + index * 150 }
      return [id, live ? { ...live } : { x: center.x - halfWidth, y: center.y - halfHeight }] as const
    }))
    await animateOrbitTransfers(ids, async () => {
      preservePositionsOnNextRefresh()
      for (const id of ids) {
        detachOrbitNote(id)
        const position = positions.get(id)!
        if (topics.some(topic => topic.id === id)) {
          expanded.delete(id)
          setNewTopicPosition(id, position)
        } else setNewNotePosition(id, position)
      }
      openIds.forEach(id => openOrbitTopics.value.delete(id))
      orbitSlots.value = orbitSlots.value.map(id => id && ids.includes(id) ? null : id)
      await nextTick()
      for (const [id, position] of positions) {
        flow.updateNode(id, { position, draggable: true })
        resetBreathingOffset(id)
      }
      savePositions()
      await nextTick()
      return new Map(ids.map(id => [id, graphCardElement(id) ?? undefined]))
    }, { onProgress: (progress, time) => orbitDock.value?.releaseFrame(progress, time, side) })
    if (side) setOrbitSide(side, false)
    else setOrbitEnabled(false)
    await nextTick()
  } finally {
    orbitDisabling.value = false
    orbitFlightBusy.value = false
  }
}
function changeOrbitSide(side: 'left' | 'right', enabled: boolean) {
  if (!orbitEnabled.value || orbitDisabling.value || (!enabled && !(side === 'left' ? orbitRight.value : orbitLeft.value))) return
  return changeOrbitEnabled(enabled, side)
}
function orbitHome(id: string) {
  const slot = orbitSlots.value.indexOf(id)
  const anchor = slot >= 0 ? orbitDock.value?.getAnchorCenter(slot) : undefined
  if (!anchor) return
  const point = flow.screenToFlowCoordinate(anchor)
  return { x: point.x - 58, y: point.y - 58 }
}
const orbitFlightVisual = shallowRef<Record<string, { scale: number; opacity: number; dockOpacity: number; glow: number }>>({})
const orbitSpark = shallowRef<{ origin: XYPosition; position: XYPosition; opacity: number; trail: number }>()
const orbitSparkStyle = computed(() => {
  const spark = orbitSpark.value
  if (!spark) return
  // Project the same centre as Vue Flow on every frame, including automatic zoom.
  const camera = flow.viewport.value
  const x = camera.x + (spark.position.x + 58) * camera.zoom
  const y = camera.y + (spark.position.y + 58) * camera.zoom
  return sparkStyle(spark.origin, { x, y }, spark.opacity, spark.trail)
})

async function flyOrbitTopic(id: string, destination: XYPosition, returning: boolean) {
  const node = findNode(id)
  if (!node) return
  const drift = returning ? nodeOffset(id) : undefined
  const start = { x: node.position.x + (drift?.x ?? 0), y: node.position.y + (drift?.y ?? 0) }
  resetBreathingOffset(id)
  const duration = orbitFlightDuration
  const camera = flow.getViewport()
  const origin = { x: camera.x + (start.x + 58) * camera.zoom, y: camera.y + (start.y + 58) * camera.zoom }
  const moveRoot = (time: number) => {
    const launch = orbitLaunchFrame(time, returning)
    const t = launch.travel
    const end = returning ? orbitHome(id) ?? destination : destination
    const position = {
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    }
    orbitSpark.value = launch.spark > 0 ? { origin, position, opacity: launch.spark, trail: launch.trail } : undefined
    orbitFlightVisual.value = { [id]: launch }
    flow.updateNode(id, { position, draggable: false })
    setNewTopicPosition(id, position)
    return t
  }
  moveRoot(0)
  try {
    // One animation clock keeps the root, edges and children together even on slow frames.
    const branch = !returning || expanded.has(id)
      ? toggleGraphTopic(id, {
          duration, closeDuration: duration, keepCameraCenter: true,
          initialDelay: orbitNotesStart, rootTarget: destination, moveRoot,
        })
      : undefined
    if (branch) await branch
    else {
      // Empty groups have no branch tween to drive the flight.
      const space = returning ? undefined : makeMergeSpace(destination, new Set([id]), { width: 116, height: 116 })
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const began = performance.now()
        await new Promise<void>(resolve => {
          const frame = (now: number) => {
            const time = Math.min(orbitRevealEnd, Math.max(0, (now - began) / (duration * 1000)))
            // No notes to wait for on an empty branch.
            moveRoot(returning ? 1 - orbitRevealEnd + time : time)
            if (time < orbitRevealEnd) requestAnimationFrame(frame)
            else resolve()
          }
          requestAnimationFrame(frame)
        })
      } else moveRoot(1)
      await space
    }
  } finally {
    if (returning) openOrbitTopics.value.delete(id)
    flow.updateNode(id, { draggable: true })
    resetBreathingOffset(id)
    orbitSpark.value = undefined
    orbitFlightVisual.value = {}
  }
}
async function selectOrbitItem(id: string) {
  const topic = topics.find(item => item.id === id)
  if (!topic) {
    const note = [...topics.flatMap(item => item.notes), ...standaloneNotes].find(item => item.id === id)
    if (note) {
      const alreadyOpen = activeNote.value?.id === id
        && (isMobileWorkspace() ? mobilePanel.value === 'detail' : detailVisible.value)
      if (alreadyOpen) {
        detailVisible.value = false
        if (mobilePanel.value === 'detail') mobilePanel.value = 'graph'
        return
      }
      selectNote(note)
    }
    return
  }
  if (orbitFlightBusy.value || branchAnimating.value) return
  orbitFlightBusy.value = true
  try {
    cancelGather(); stopPhysics()
    const home = orbitHome(id)
    if (!home) return
    if (openOrbitTopics.value.has(id)) {
      await flyOrbitTopic(id, home, true)
      return
    }
    expanded.delete(id)
    preservePositionsOnNextRefresh()
    setNewTopicPosition(id, home)
    openOrbitTopics.value.add(id)
    selectedTopicId.value = id
    treeVisible.value = false
    await nextTick()
    if (!openOrbitTopics.value.has(id)) return
    flow.updateNode(id, { position: home })
    const direction = orbitSlots.value.indexOf(id) < orbitCapacity ? 1 : -1
    await flyOrbitTopic(id, { x: home.x + direction * 330 / flow.getViewport().zoom, y: home.y }, false)
    await nextTick()
    resumePhysicsAfterRelease()
  } finally { orbitFlightBusy.value = false }
}
function toggleTopic(id: string) {
  if (cleanupAnimationActive.value) return
  if (orbitFlightBusy.value) return
  if (openOrbitTopics.value.has(id)) return selectOrbitItem(id)
  return toggleGraphTopic(id)
}
const allShownTopicsExpanded = computed(() => shownTopics.value.length > 0 && shownTopics.value.every(topic => expanded.has(topic.id)))
const allShownTopicsCollapsed = computed(() => shownTopics.value.every(topic => !expanded.has(topic.id)))
const { dimensions, findNode, fitView, setCenter, viewport } = flow
const cameraMoving = ref(false)
function handleCameraMove({ event }: FlowEvents['move']) {
  // Programmatic camera moves (e.g. fitting an expanding group) have no source event.
  cameraMoving.value = Boolean('sourceEvent' in event ? event.sourceEvent : event)
}
function finishCameraMove() {
  cameraMoving.value = false
}
const zoomControlMin = graphZoomMin
const zoomControlMax = 1.62
const graphContentBounds = ref<{ left: number; top: number; right: number; bottom: number }>()
function refreshGraphContentBounds() {
  if (!loaded.value || !dimensions.value.width || !dimensions.value.height) return
  const boxes = nodes.value.map(nodeBox)
  if (!boxes.length) {
    graphContentBounds.value = undefined
    return
  }
  graphContentBounds.value = boxes.reduce((bounds, box) => ({
    left: Math.min(bounds.left, box.x), top: Math.min(bounds.top, box.y),
    right: Math.max(bounds.right, box.x + box.width), bottom: Math.max(bounds.bottom, box.y + box.height),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity })
}
watch([loaded, infiniteCanvas, () => dimensions.value.width, () => dimensions.value.height, () => nodes.value.length], refreshGraphContentBounds, { flush: 'post', immediate: true })
const graphExtent = computed<CoordinateExtent>(() => {
  const paddingX = Math.max(dimensions.value.width, 1) / zoomControlMin
  const paddingY = Math.max(dimensions.value.height, 1) / zoomControlMin
  const bounds = graphContentBounds.value ?? { left: 0, top: 0, right: 0, bottom: 0 }
  return [
    [bounds.left - paddingX, bounds.top - paddingY],
    [bounds.right + paddingX, bounds.bottom + paddingY],
  ]
})
const infiniteGraphExtent: CoordinateExtent = [
  [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
  [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
]
const scalePercent = computed(() => Math.round(Math.max(0, Math.min(1,
  (viewport.value.zoom - zoomControlMin) / (zoomControlMax - zoomControlMin),
)) * 100))
function setGraphScale(event: Event) {
  applyGraphScale(Number((event.target as HTMLInputElement).value))
}
function applyGraphScale(percent: number) {
  if (cleanupAnimationActive.value) return
  percent = Math.max(0, Math.min(100, percent))
  const zoom = zoomControlMin + (percent / 100) * (zoomControlMax - zoomControlMin)
  const camera = flow.getViewport()
  if (!camera.zoom || camera.zoom === zoom) return
  cancelGather()
  stopPhysics()
  const centerX = dimensions.value.width / 2
  const centerY = dimensions.value.height / 2
  if (!centerX || !centerY) return
  void flow.setViewport({
    x: centerX - ((centerX - camera.x) / camera.zoom) * zoom,
    y: centerY - ((centerY - camera.y) / camera.zoom) * zoom,
    zoom,
  })
}
function nudgeGraphScale(amount: number) {
  applyGraphScale(Math.max(0, Math.min(100, scalePercent.value + amount)))
}
const {
  center: blackHoleCenter, pull: blackHolePull, active: blackHoleActive,
  press: pressBlackHole, blockAuxClick, offset: blackHoleOffset,
} = useBlackHole(blackHoleEnabled, flow.screenToFlowCoordinate, () => {
  cancelGather()
  stopPhysics()
  void flow.setViewport(flow.getViewport())
}, () => {
  const center = blackHoleCenter.value?.world
  if (center) moveGraphCenterTo(center)
  archiveCompleted(completed, orbitProtectedIds.value)
})
watch([gathering, blackHoleActive], ([isGathering, isBlackHoleActive]) => {
  if (!isGathering && !isBlackHoleActive) refreshGraphContentBounds()
}, { flush: 'post' })
const { offset: breathingOffset, resetOffset: resetBreathingOffset, seedOffset: seedBreathingOffset, inheritPhase: inheritBreathingPhase, captureDrift } = useGraphBreathing(
  breathing, breathingStrength, computed(() => Boolean(gathering.value || blackHoleActive.value)),
  () => {
    const closingNotes = new Set(topics
      .filter(topic => transitioningTopics.has(topic.id) && !expanded.has(topic.id))
      .flatMap(topic => topic.notes.map(note => note.id)))
    return nodes.value.map(node => {
      const current = findNode(node.id) ?? node
      const reservedPosition = expansionReservations.value.get(node.id)
      const box = nodeBox(reservedPosition ? { ...current, position: reservedPosition } : current)
      const group = parentByNote.value.get(node.id)?.id ?? node.id
      return { ...box, group, breathing: !closingNotes.has(node.id) && !orbitFlightVisual.value[node.id] }
    })
  },
  cameraMoving,
)

function handleGraphPointer(event: PointerEvent) {
  if (event.target instanceof Element && event.target.closest('.graph-controls, .topic-details-action')) return
  if (cleanupRunning.value) { event.stopPropagation(); return }
  pendingTopicPointer = undefined
  pendingNotePointer = undefined
  const nodeTarget = event.target instanceof Element ? event.target.closest('.vue-flow__node') : null
  if (event.button === 0 && nodeTarget) recentNodePointer = { x: event.clientX, y: event.clientY, at: Date.now() }
  if (event.target instanceof Element && event.target.closest('.note-link-action')) return
  if (event.button === 0 && event.target instanceof Element) {
    const noteButton = event.target.closest('.note-node')
    const noteId = noteButton?.closest<HTMLElement>('.vue-flow__node')?.dataset.id
    const note = noteId ? nodes.value.find(node => node.id === noteId)?.data as DemoNote | undefined : undefined
    if (note) {
      pendingNotePointer = {
        note, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
        dismissDetail: activeNote.value?.id === note.id
          && (isMobileWorkspace() ? mobilePanel.value === 'detail' : detailVisible.value),
      }
    }
    const topicButton = event.target.closest<HTMLButtonElement>('.topic-node')
    if (topicButton?.dataset.topicId) {
      pendingTopicPointer = { id: topicButton.dataset.topicId, pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    }
  }
  cancelGather()
  if (event.target instanceof Element && event.target.closest('.graph-actions')) return
  if (event.target instanceof Element && event.target.closest('.vue-flow__pane')) selectedTopicId.value = ''
  pressBlackHole(event, event.currentTarget as HTMLElement)
  if (blackHoleActive.value) event.stopPropagation()
}

function graphPoint(clientX: number, clientY: number): XYPosition {
  const box = graphElement.value?.getBoundingClientRect()
  return box ? { x: clientX - box.left, y: clientY - box.top } : { x: clientX, y: clientY }
}

function findLinkTarget(clientX: number, clientY: number): { id: string; point: XYPosition } | undefined {
  const node = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.topic-node, .note-node-shell')
  const id = node?.dataset.topicId ?? node?.dataset.cleanupNodeId
  if (!id || id === noteLinkDrag.value?.noteId) return
  if (!visibleTopics.value.some(topic => topic.id === id)
    && !visibleStandaloneNotes.value.some(note => note.id === id)) return
  return { id, point: graphPoint(clientX, clientY) }
}

function startNoteLink(event: PointerEvent, note: DemoNote) {
  if (cleanupAnimationActive.value) return
  if (wormholeOpen.value || blackHoleActive.value || gathering.value || branchAnimating.value) return
  const button = event.currentTarget
  if (!(button instanceof HTMLButtonElement)) return
  event.preventDefault()
  event.stopPropagation()
  const box = button.getBoundingClientRect()
  const from = graphPoint(box.left + box.width / 2, box.top + box.height / 2)
  const sourceOffset = nodeOffset(note.id) ?? { x: 0, y: 0 }
  noteLinkDrag.value = { noteId: note.id, pointerId: event.pointerId, from, sourceOffset, point: from }
  button.setPointerCapture?.(event.pointerId)
}

function updateNoteLinkDrag(event: PointerEvent) {
  if (pendingNotePointer?.pointerId === event.pointerId
    && Math.hypot(event.clientX - pendingNotePointer.x, event.clientY - pendingNotePointer.y) > 24) {
    pendingNotePointer.moved = true
  }
  const drag = noteLinkDrag.value
  if (!drag || event.pointerId !== drag.pointerId) return
  const target = findLinkTarget(event.clientX, event.clientY)
  noteLinkDrag.value = {
    ...drag,
    point: target?.point ?? graphPoint(event.clientX, event.clientY),
    targetId: target?.id,
  }
}

function cancelNoteLinkDrag(event: PointerEvent) {
  finishCameraMove()
  if (pendingNotePointer?.pointerId === event.pointerId) pendingNotePointer = undefined
  if (noteLinkDrag.value?.pointerId === event.pointerId) noteLinkDrag.value = undefined
}

function handleGraphPointerUp(event: PointerEvent) {
  // Vue Flow can omit moveEnd when a drag returns to the exact starting position.
  finishCameraMove()
  const pressedNote = pendingNotePointer
  if (pressedNote?.pointerId === event.pointerId) pendingNotePointer = undefined
  if (cleanupRunning.value) return
  if (pressedNote?.pointerId === event.pointerId && event.button === 0 && !pressedNote.moved
    && !draggingId.value && !blackHoleActive.value
    && Math.hypot(event.clientX - pressedNote.x, event.clientY - pressedNote.y) <= 24
    && nodes.value.some(node => node.id === pressedNote.note.id)) {
    selectNote(pressedNote.note)
    if (pressedNote.dismissDetail) {
      detailVisible.value = false
      mobilePanel.value = 'graph'
    }
  }
  const linkDrag = noteLinkDrag.value
  if (linkDrag && event.pointerId === linkDrag.pointerId) {
    const target = findLinkTarget(event.clientX, event.clientY)
    const topic = visibleTopics.value.find(item => item.id === target?.id)
    const noteIndex = standaloneNotes.findIndex(item => item.id === linkDrag.noteId)
    noteLinkDrag.value = undefined
    if (!topic && target && noteIndex >= 0 && !wormholeOpen.value) {
      const source = standaloneNotes[noteIndex]
      const other = visibleStandaloneNotes.value.find(note => note.id === target.id)
      if (!other || source.id === other.id) return
      const groupTitle = nextGroupTitle(visibleTopics.value)
      const targetNode = flow.findNode(other.id)
      mergingMorphSize.value = {
        width: targetNode?.dimensions.width || 166,
        height: targetNode?.dimensions.height || 60,
      }
      mergingGroupTitle.value = groupTitle
      mergingTargetId.value = other.id
      const targetPosition = targetNode?.position
      if (targetPosition) makeMergeSpace(
        {
          x: targetPosition.x + (mergingMorphSize.value.width - 116) / 2,
          y: targetPosition.y + (mergingMorphSize.value.height - 116) / 2,
        },
        new Set([source.id, other.id]),
        { width: 116, height: 116 },
      )
      animateNoteMerge(source.id, other.id, async position => {
        // CSS morphing starts after Vue renders the class, later than the GSAP
        // clock. Wait for its actual final frame before replacing the card.
        await nextTick()
        const card = graphElement.value?.querySelector<HTMLElement>(`[data-cleanup-node-id="${CSS.escape(other.id)}"] .note-node`)
        const morphs = card?.getAnimations().filter(animation => (animation as CSSAnimation).animationName === 'note-to-topic') ?? []
        await Promise.allSettled(morphs.map(animation => animation.finished))
        const sourceIndex = standaloneNotes.findIndex(note => note.id === source.id)
        const targetIndex = standaloneNotes.findIndex(note => note.id === other.id)
        mergingTargetId.value = ''
        if (sourceIndex < 0 || targetIndex < 0) return
        const group: DemoTopic = { id: crypto.randomUUID(), title: groupTitle, notes: [other, source], text: '', links: [], images: [] }
        inheritBreathingPhase(group.id, other.id)
        const offset = nodeOffset(other.id)
        if (offset) seedBreathingOffset(group.id, offset)
        setNewTopicPosition(group.id, position)
        standaloneNotes.splice(Math.max(sourceIndex, targetIndex), 1)
        standaloneNotes.splice(Math.min(sourceIndex, targetIndex), 1)
        topics.push(group)
        selectedTopicId.value = group.id
        savePositions()
      }, id => {
        const offset = nodeOffset(id)
        return offset ? { x: offset.x, y: offset.y } : undefined
      })
      return
    }
    if (topic && noteIndex >= 0 && !wormholeOpen.value) {
      const note = standaloneNotes[noteIndex]
      animateNoteLink(note.id, topic.id, () => {
        const currentIndex = standaloneNotes.findIndex(item => item.id === note.id)
        if (currentIndex < 0) return
        standaloneNotes.splice(currentIndex, 1)
        topic.notes.push(note)
        selectedTopicId.value = topic.id
        savePositions()
        recentlyLinkedTopicId.value = topic.id
        if (linkFlashTimer) clearTimeout(linkFlashTimer)
        linkFlashTimer = setTimeout(() => {
          if (recentlyLinkedTopicId.value === topic.id) recentlyLinkedTopicId.value = ''
        }, 620)
      })
    }
    return
  }
  const pressed = pendingTopicPointer
  pendingTopicPointer = undefined
  if (!pressed || event.button !== 0 || event.pointerId !== pressed.pointerId || blackHoleActive.value) return
  if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 24) return
  if (!topics.some(topic => topic.id === pressed.id)) return
  const id = pressed.id
  selectedTopicId.value = id
  toggleTopic(id)
}

function toggleTopicFromKeyboard(id: string) {
  selectedTopicId.value = id
  toggleTopic(id)
}


async function setAllTopicsExpanded(open: boolean) {
  if (orbitFlightBusy.value || cleanupAnimationActive.value) return
  if (!open) {
    for (const id of [...openOrbitTopics.value]) await selectOrbitItem(id)
  }
  for (const topic of shownTopics.value) {
    if (expanded.has(topic.id) !== open) toggleTopic(topic.id)
  }
}

function openDeleteAllConfirmation(scope: 'board' | 'archive' = 'board') {
  if (!loaded.value || cleanupRunning.value || cleanupAnimationActive.value || wormholeOpen.value !== (scope === 'archive') || blackHoleActive.value || gathering.value || branchAnimating.value
    || (scope === 'archive' ? !archivedCount.value : !visibleTopics.value.length && !visibleStandaloneNotes.value.length)) return
  deleteScope.value = scope
  deleteAllDialog.value?.showModal()
}

async function confirmDeleteAll() {
  if (!deleteAllDialog.value?.open) return
  deleteAllDialog.value.close()
  if (isMobileWorkspace()) {
    mobilePanel.value = 'graph'
    await nextTick()
  }
  await sweepWorkspace(deleteScope.value === 'archive' ? 'purge-archive' : 'delete')
}

function deleteBoardItems(targets: DemoTopic[], standaloneTargets: DemoNote[]) {
  const topicIds = new Set(targets.map(topic => topic.id))
  const removedIds = new Set([...topicIds, ...targets.flatMap(topic => topic.notes.map(note => note.id)), ...standaloneTargets.map(note => note.id)])
  topics.splice(0, topics.length, ...topics.filter(topic => !topicIds.has(topic.id)))
  standaloneNotes.splice(0, standaloneNotes.length, ...standaloneNotes.filter(note => !removedIds.has(note.id)))
  removedIds.forEach(id => { completed.delete(id); expanded.delete(id) })
  treePreferences.value = {
    pinned: treePreferences.value.pinned.filter(id => !removedIds.has(id)),
    order: Object.fromEntries(Object.entries(treePreferences.value.order)
      .filter(([scope]) => !targets.some(topic => scope === `topic:${topic.id}`))
      .map(([scope, ids]) => [scope, ids.filter(id => !removedIds.has(id))])),
  }
  forgetNodePositions(removedIds)
  undoStack.length = 0
  redoStack.length = 0
  draft.value = undefined
  draftImages.value = []
  renamingTopicId.value = ''
}

function playArchiveComets(targets: { element: HTMLElement; drift?: () => XYPosition }[]) {
  const button = Array.from(document.querySelectorAll<HTMLElement>('.archive-corner-button, .wormhole-tab'))
    .find(item => item.getBoundingClientRect().width > 0)
  if (!button) return

  const zoom = viewport.value.zoom
  const flights = targets.flatMap(({ element, drift }) => {
    const card = element.querySelector<HTMLElement>('.note-node, .topic-node')
    if (!card) return []
    const box = card.getBoundingClientRect()
    if (!box.width || !box.height || box.right < 0 || box.bottom < 0 || box.left > innerWidth || box.top > innerHeight) return []
    const snapshot = transferSnapshot(card)
    const shell = document.createElement('div')
    shell.setAttribute('aria-hidden', 'true')
    shell.inert = true
    Object.assign(shell.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '25', transformOrigin: 'center',
      left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px',
    })
    snapshot.element.style.transform = `scale(${box.width / snapshot.width}, ${box.height / snapshot.height})`
    shell.append(snapshot.element)
    const spark = document.createElement('span')
    spark.className = 'orbit-teleport-spark'
    spark.setAttribute('aria-hidden', 'true')
    spark.style.setProperty('--teleport-accent', orbitTeleportAccent(card))

    return [{ shell, spark, box, drift, order: Math.random(), bend: Math.random() * 2 - 1 }]
  }).sort((a, b) => a.order - b.order)
  if (!flights.length) return

  const stagger = Math.min(115, 1150 / Math.max(1, flights.length - 1))
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  const smooth = (n: number) => n * n * (3 - 2 * n)
  const shrinkMs = orbitFlightDuration * 1000 * orbitTransferDuration * orbitTransferSplit
  const accent = orbitTeleportAccent(button)
  const offset = Math.random()
  function impact(rect: DOMRect, index: number) {
    // Space consecutive hits along the rounded shoulder and top, clear of the count badge.
    const r = rect.height / 2
    const arc = r * Math.PI / 2
    const fraction = (offset + index * .61803398875) % 1
    const distance = (arc + Math.max(0, rect.width - 2 * r)) * (.03 + .94 * fraction)
    const angle = Math.PI + Math.min(distance / r, Math.PI / 2)
    return {
      x: rect.left + r + r * Math.cos(angle) + Math.max(0, distance - arc),
      y: rect.top + r + r * Math.sin(angle),
      angle,
    }
  }

  function scatterStardust(hit: ReturnType<typeof impact>) {
    const burst = document.createElement('span')
    burst.setAttribute('aria-hidden', 'true')
    Object.assign(burst.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '27',
      left: hit.x + 'px', top: hit.y + 'px',
    })
    document.body.append(burst)
    const particles = []
    for (let i = -3; i <= 3; i++) {
      const mote = document.createElement('span')
      const angle = hit.angle + i * .42 + (Math.random() - .5) * .26
      const speed = 19 + Math.random() * 34
      Object.assign(mote.style, {
        position: 'absolute', top: '-1px', left: '-8px', width: '9px', height: '2.5px',
        transformOrigin: 'right center', borderRadius: '50%',
        background: `linear-gradient(90deg, transparent, ${accent}, white)`,
        boxShadow: `2px 0 5px ${accent}`,
      })
      burst.append(mote)
      const frames = Array.from({ length: 19 }, (_, step) => {
        const t = step / 18
        const d = speed * (1 - (1 - t) ** 3)
        const x = d * Math.cos(angle)
        const y = d * Math.sin(angle) + 22 * t * t
        return {
          transform: `translate(${x}px, ${y}px) rotate(${angle}rad) scale(${1 - t}, ${1 - t * .6})`,
          opacity: (1 - t) ** 2,
        }
      })
      particles.push(mote.animate(frames, { duration: 540, fill: 'forwards' }).finished)
    }
    void Promise.allSettled(particles).then(() => burst.remove())
  }

  const start = performance.now()
  return new Promise<void>(resolve => {
    function tick(now: number) {
      const rect = button!.getBoundingClientRect()
      let pending = false
      flights.forEach(({ shell, spark, box, drift, bend }, index) => {
        const elapsed = now - start - index * stagger
        if (elapsed >= shrinkMs + 660) {
          if (spark.isConnected) {
            spark.remove()
            if (rect.height) scatterStardust(impact(rect, index))
          }
          shell.remove()
          return
        }
        pending = true
        if (!shell.isConnected && elapsed < shrinkMs) document.body.append(shell)
        const delta = drift?.()
        const ox = (delta?.x ?? 0) * zoom
        const oy = (delta?.y ?? 0) * zoom
        if (elapsed < shrinkMs) shell.style.translate = `${ox}px ${oy}px`
        if (elapsed < 0) return
        if (!spark.isConnected) document.body.append(spark)
        const x = box.left + box.width / 2 + ox
        const y = box.top + box.height / 2 + oy
        if (elapsed < shrinkMs) {
          const frame = orbitTransferFrame(elapsed / shrinkMs * orbitTransferSplit)
          shell.style.transform = `scale(${frame.scale})`
          shell.style.opacity = String(frame.opacity)
          Object.assign(spark.style, sparkStyle({ x, y }, { x, y }, frame.spark, 0))
          return
        }
        shell.remove()
        if (!rect.height) return
        const end = impact(rect, index)
        const t = smooth((elapsed - shrinkMs) / 660)
        const dx = end.x - x
        const dy = end.y - y
        // Limit the vertical spread and taper it to zero at both ends.
        const radius = Math.min(100, innerHeight * .12, Math.hypot(dx, dy) * .18)
        const lift = Math.max(-Math.max(0, innerHeight - y) / 2, Math.min(Math.max(0, y) / 2, radius * (.32 + .68 * bend)))
        const point = { x: x + dx * t, y: y + dy * t - 4 * lift * t * (1 - t) }
        const tangent = { x: point.x - dx, y: point.y - dy + 4 * lift * (1 - 2 * t) }
        Object.assign(spark.style, sparkStyle(tangent, point, clamp((1 - t) * 180), Math.sin(Math.PI * t)))
      })
      if (pending) requestAnimationFrame(tick)
      else resolve()
    }
    tick(start)
  })
}


async function sweepWorkspace(mode: 'archive' | 'delete' | 'purge-archive') {
  if (!loaded.value || cleanupRunning.value || cleanupAnimationActive.value || wormholeOpen.value !== (mode === 'purge-archive') || blackHoleActive.value || gathering.value || branchAnimating.value) return
  const targets = [...(mode === 'purge-archive' ? archivedTopics.value : mode === 'delete' ? visibleTopics.value : clearableTopics.value)].filter(topic => !orbitProtectedRoots.value.has(topic.id))
  const standaloneTargets = [...(mode === 'purge-archive' ? archivedStandaloneNotes.value : mode === 'delete' ? visibleStandaloneNotes.value : clearableStandaloneNotes.value)].filter(note => !orbitProtectedIds.value.has(note.id))
  if (!targets.length && !standaloneTargets.length) return

  cleanupRunning.value = true
  cleanupAnimationActive.value = true
  cleanupMode.value = mode
  cancelGather()
  stopPhysics()
  noteLinkDrag.value = undefined
  pendingNotePointer = undefined
  cleanupDissolvingIds.value = new Set()

  let dust: ReturnType<typeof prepareCleanupDust>
  let decorations: ReturnType<typeof prepareCleanupDecorations> | undefined
  let dustPlayback: Promise<void> | undefined
  let deletion: ReturnType<typeof prepareDeletion> | undefined
  try {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!reduceMotion && (mode === 'archive' || mode === 'purge-archive')) {
      await collapseOpenGroups(targets, mode === 'archive' ? undefined : .24)
    }
    if (!reduceMotion) {
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const graph = graphElement.value
      const graphRect = graph?.getBoundingClientRect()
      if (graph && graphRect) {
        const elements = new Map(Array.from(graph.querySelectorAll<HTMLElement>('[data-cleanup-node-id]'))
          .map(element => [element.dataset.cleanupNodeId ?? '', element]))
        const members = [
          ...targets.flatMap(topic => mode === 'archive' ? [topic.id] : [topic.id, ...topic.notes.map(note => note.id)]),
          ...standaloneTargets.map(note => note.id),
        ]
        const dustTargets = members.flatMap(id => {
          const element = elements.get(id)
          if (!element) return []
          const origin = nodeOffset(id)
          const drift = mode === 'archive' ? captureDrift(id) : origin && (() => {
            const point = nodeOffset(id) ?? origin
            return { x: point.x - origin.x, y: point.y - origin.y }
          })
          return [{ id, element, drift }]
        })
        if (mode === 'archive') {
          dustPlayback = playArchiveComets(dustTargets)
        } else if (mode === 'purge-archive') {
          const roots = new Set([...targets.map(topic => topic.id), ...standaloneTargets.map(note => note.id)])
          deletion = prepareDeletion(dustTargets.filter(target => roots.has(target.id)), graph, deletionAnimation.value, viewport.value.zoom)
          deletionEffects.add(deletion)
          dustPlayback = deletion.play()
        } else {
          decorations = prepareCleanupDecorations(dustTargets)
          dust = prepareCleanupDust(dustTargets, graph, viewport.value.zoom)
        }

        if (dust) {
          const ids = dust.ids
          cleanupDissolvingIds.value = ids
          await nextTick()
          dustPlayback = dust.play(false)
        }
      }
    }

    if (mode !== 'archive') await dustPlayback
    preservePositionsOnNextRefresh()
    if (mode === 'delete' || mode === 'purge-archive') {
      deleteBoardItems(targets, standaloneTargets)
      if (mode === 'purge-archive') forgetArchivedItems(new Set([...targets.map(topic => topic.id), ...standaloneTargets.map(note => note.id)]))
    } else {
      archiveCompleted(completed, orbitProtectedIds.value)
    }
    const remainingNotes = [...shownTopics.value.flatMap(topic => topic.notes), ...shownStandaloneNotes.value]
    if (activeNote.value && !remainingNotes.includes(activeNote.value)) {
      activeNote.value = shownTopics.value[0]?.notes[0] ?? shownStandaloneNotes.value[0]
    }
    if (!shownTopics.value.some(topic => topic.id === selectedTopicId.value)) selectedTopicId.value = ''
    // Commit archive/delete state before the dissolve finishes so the counter
    // and the rest of the workspace can update while the effect keeps playing.
    cleanupRunning.value = false
    await dustPlayback
  } finally {
    // Let Vue Flow remove archived/deleted nodes before restoring their styles.
    await nextTick()
    dust?.dispose()
    deletion?.dispose()
    if (deletion) deletionEffects.delete(deletion)
    decorations?.dispose()
    cleanupDissolvingIds.value = new Set()
    cleanupRunning.value = false
    cleanupAnimationActive.value = false
  }
}

function startRenameTopic(topic: DemoTopic, surface: 'tree' | 'detail' | 'graph' = 'tree') {
  if (wormholeOpen.value) return
  renamingTopicId.value = topic.id
  topicRenameSurface.value = surface
  topicTitleDraft.value = topic.title
  void nextTick(() => {
    if (surface === 'graph') positionGraphRename()
    const selector = surface === 'tree' ? '.tree-topic-rename-input' : surface === 'graph' ? '.graph-rename-topic-input' : '.detail-topic-rename-input'
    const input = document.querySelector<HTMLInputElement>(selector)
    input?.focus()
    input?.select()
  })
}

function positionGraphRename() {
  if (!renamingTopicId.value || topicRenameSurface.value !== 'graph') return
  const graphBox = graphElement.value?.getBoundingClientRect()
  const topicBox = graphCardElement(renamingTopicId.value)?.getBoundingClientRect()
  if (!graphBox || !topicBox) return
  const formHeight = graphRenameForm.value?.offsetHeight ?? 100
  const visual = window.visualViewport
  const width = Math.min(290, (isMobileDraft() ? visual?.width ?? window.innerWidth : graphBox.width) - 24)
  if (isMobileDraft()) {
    const topLimit = Math.max(12, graphBox.top + 12)
    const bottomLimit = (visual ? visual.offsetTop + visual.height : window.innerHeight) - formHeight - 12
    let top = topicBox.top - formHeight - 12
    if (top < topLimit) top = topicBox.bottom + 12
    topicRenameScreen.value = {
      x: Math.max(12, ((visual?.width ?? window.innerWidth) - width) / 2),
      y: Math.max(topLimit, Math.min(top, bottomLimit)),
    }
    return
  }
  topicRenameScreen.value = {
    x: Math.max(12, Math.min(topicBox.right - graphBox.left + 12, graphBox.width - width - 12)),
    y: Math.max(12, Math.min(topicBox.top - graphBox.top + topicBox.height / 2 - formHeight / 2, graphBox.height - formHeight - 12)),
  }
}

function saveTopicRename(topic: DemoTopic) {
  if (renamingTopicId.value !== topic.id) return
  const title = topicTitleDraft.value.trim()
  if (title) topic.title = title
  renamingTopicId.value = ''
}

function cancelTopicRename() {
  renamingTopicId.value = ''
}

function handleGraphWheel(event: WheelEvent) {
  cancelGather()
  if (cleanupAnimationActive.value) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (blackHoleActive.value) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  const target = event.target
  if (target instanceof Element && target.closest('button, input, textarea, select, [contenteditable="true"], .nowheel')) return
  event.preventDefault()
  event.stopPropagation()
  const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? event.deltaY * 16
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? event.deltaY * (graphElement.value?.clientHeight || 800)
      : event.deltaY
  applyGraphScale(scalePercent.value - delta * 0.035)
}

function nodeOffset(id: string) {
  if (orbitFlightVisual.value[id]) return undefined
  let drift = breathingOffset(id)
  if (drift && !infiniteCanvas.value && !blackHoleActive.value) {
    const node = findNode(id)
    const camera = viewport.value
    if (node && camera.zoom) {
      const box = nodeBox(node)
      const [[left, top], [right, bottom]] = graphExtent.value
      const inset = graphEdgeInset / camera.zoom
      const bounded = clampGraphBox({ ...box, x: box.x + drift.x, y: box.y + drift.y }, {
        left: Math.min(box.x, left + inset), top: Math.min(box.y, top + inset),
        right: Math.max(box.x + box.width, right - inset), bottom: Math.max(box.y + box.height, bottom - inset),
      })
      drift = { x: bounded.x - box.x, y: bounded.y - box.y }
    }
  }
  if (!blackHoleActive.value) return drift ? { ...drift, absorption: 0, contact: 0 } : undefined
  const node = findNode(id)
  const index = nodes.value.findIndex(item => item.id === id)
  const topic = shownTopics.value.find(item => item.id === id || item.notes.some(note => note.id === id))
  const groupNode = topic && findNode(topic.id)
  const groupIndex = topic ? shownTopics.value.indexOf(topic) : -1
  const childIndex = topic && topic.id !== id ? topic.notes.findIndex(note => note.id === id) : -1
  const pull = node && index >= 0 && blackHoleOffset(
    nodeBox(node), index, nodes.value.length, viewport.value.zoom,
    groupNode ? nodeBox(groupNode) : undefined, groupIndex, shownTopics.value.length, childIndex,
  )
  if (!pull) return drift ? { ...drift, absorption: 0, contact: 0 } : undefined
  return {
    x: pull.x + (drift?.x ?? 0), y: pull.y + (drift?.y ?? 0),
    absorption: pull.absorption, contact: pull.contact,
  }
}

const noteLinkPreviewFrom = computed<XYPosition | undefined>(() => {
  const drag = noteLinkDrag.value
  if (!drag) return
  // Keep the original grab point anchored to the source node while its breathing
  // transform changes. This only affects the temporary link preview.
  const currentOffset = nodeOffset(drag.noteId) ?? { x: 0, y: 0 }
  const zoom = viewport.value.zoom || 1
  return {
    x: drag.from.x + (currentOffset.x - drag.sourceOffset.x) * zoom,
    y: drag.from.y + (currentOffset.y - drag.sourceOffset.y) * zoom,
  }
})

function nodeMotionStyle(id: string) {
  const flight = orbitFlightVisual.value[id]
  if (flight) return {
    transform: `scale(${flight.scale})`, transformOrigin: '58px 58px', opacity: flight.opacity,
    '--flight-glow': flight.glow,
  }
  const point = nodeOffset(id)
  if (!point) return
  if (!blackHoleActive.value) {
    // Keep outlines vector-rendered; the text has its own stable composited layer.
    return { transform: `translate(${point.x}px, ${point.y}px)` }
  }
  const pull = blackHolePull.value
  const absorption = point.absorption
  const stretch = Math.sin(Math.min(1, point.contact * 2) * Math.PI) * 0.055
  const scale = (1 - 0.25 * pull) * (1 - 0.86 * absorption)
  return {
    transform: `translate3d(${point.x}px, ${point.y}px, 0) scaleX(${scale * (1 + stretch)}) scaleY(${scale * (1 - stretch * 0.55)})`,
    opacity: 1 - Math.max(0, (absorption - 0.58) / 0.42),
  }
}

function mergingMorphStyle(id: string) {
  if (mergingTargetId.value !== id) return
  const { width, height } = mergingMorphSize.value
  const scaleX = 116 / width
  const scaleY = 116 / height
  return {
    '--merge-scale-x': String(scaleX), '--merge-scale-y': String(scaleY),
    '--merge-inverse-scale-x': String(1 / scaleX), '--merge-inverse-scale-y': String(1 / scaleY),
    '--merge-ring-radius-x': `${57 / scaleX}px`, '--merge-ring-radius-y': `${57 / scaleY}px`,
  }
}

const activeTopic = computed(() => shownTopics.value.find(topic => topic.notes.some(note => note.id === activeNote.value?.id)))
const selectedTopic = computed(() => shownTopics.value.find(topic => topic.id === selectedTopicId.value))
const noteIsComplete = (id: string) => wormholeOpen.value || completed.has(id)
function subtaskProgressLabel(note: DemoNote) {
  const subtasks = note.subtasks ?? []
  const done = subtasks.filter(subtask => subtask.done).length
  return `${done} из ${subtasks.length}`
}
const noteCount = (count: number) => `${count} ${count % 10 === 1 && count % 100 !== 11 ? 'заметка' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'заметки' : 'заметок'}`

function screenPoint(event?: MouseEvent): XYPosition {
  const box = graphElement.value?.getBoundingClientRect()
  if (!box) return { x: 200, y: 180 }
  return event ? { x: event.clientX - box.left, y: event.clientY - box.top }
    : { x: box.width / 2, y: box.height / 2 }
}

function isMobileWorkspace() {
  return window.matchMedia('(max-width: 1020px), (pointer: coarse)').matches
}

function isMobileDraft() {
  return isMobileWorkspace() || window.matchMedia('(pointer: coarse)').matches
}

function positionMobileDraft() {
  if (!draft.value || !draftForm.value) return
  const header = graphElement.value?.closest('.workspace')?.querySelector('.workspace-bar')
  const style = header ? getComputedStyle(header) : undefined
  const left = parseFloat(style?.paddingLeft ?? '12')
  const right = parseFloat(style?.paddingRight ?? '12')
  draftViewportWidth = document.documentElement.clientWidth
  draftForm.value.style.display = ''
  draftForm.value.style.removeProperty('--draft-available-height')
  const formHeight = draftForm.value.offsetHeight
  const visibleHeight = window.visualViewport?.height ?? window.innerHeight
  const portrait = window.innerHeight > draftViewportWidth
  const minTop = portrait && header ? header.getBoundingClientRect().bottom + 12
    : Math.max(8, parseFloat(style?.paddingTop ?? '8') + 4)
  draft.value.screen = {
    x: (left + draftViewportWidth - right) / 2,
    // Reserve the lower part for the keyboard before focusing. This places the
    // form near the centre of the remaining area without a second jump when
    // the keyboard animates in. Subsequent height changes only limit overflow.
    y: minTop + Math.max(0, (visibleHeight * 0.64 - minTop - formHeight) / 2),
  }
  draftForm.value.style.left = `${draft.value.screen.x}px`
  draftForm.value.style.top = `${draft.value.screen.y}px`
}

function updateDraftViewport() {
  if (!draft.value || !draftForm.value || !isMobileDraft()) return
  if (Math.abs(document.documentElement.clientWidth - draftViewportWidth) > 1) positionMobileDraft()
  const visual = window.visualViewport
  const bottom = visual ? visual.offsetTop + visual.height : window.innerHeight
  draftForm.value.style.setProperty('--draft-available-height', `${Math.max(80, bottom - draft.value.screen.y - 12)}px`)
}

function focusDraftTitle() {
  const input = draftInput.value
  if (!draft.value || !input || !draftForm.value) return
  // The form stays mounted so iOS focus is synchronous with the user's gesture.
  // Waiting for Vue's nextTick here can suppress the software keyboard.
  draftForm.value.style.display = ''
  if (input.value !== draft.value.title) input.value = draft.value.title
  input.focus({ preventScroll: true })
}

function updateDraftTitle(event: Event) {
  if (draft.value) draft.value.title = (event.target as HTMLInputElement).value
}

async function beginCreate(kind: 'topic' | 'note', topicId?: string, event?: MouseEvent) {
  if (wormholeOpen.value || cleanupRunning.value) return
  clearTimeout(reframeTimer)
  cancelGather()
  stopPhysics()
  // Stop a pending camera transition at its current position before editing.
  void flow.setViewport(flow.getViewport())
  mobilePanel.value = 'graph'
  const point = screenPoint(event)
  const graphBox = graphElement.value?.getBoundingClientRect()
  draft.value = { kind, topicId, title: '', screen: point, position: flow.screenToFlowCoordinate({ x: point.x + (graphBox?.left ?? 0), y: point.y + (graphBox?.top ?? 0) }) }
  if (isMobileDraft()) {
    positionMobileDraft()
    updateDraftViewport()
  } else {
    await nextTick()
    const form = draftForm.value
    if (form && draft.value) {
      const width = form.offsetWidth
      const height = form.offsetHeight
      const graphWidth = graphBox?.width ?? 440
      const graphHeight = graphBox?.height ?? 360
      draft.value.screen = {
        x: Math.max(width / 2 + 12, Math.min(point.x, graphWidth - width / 2 - 12)),
        y: Math.max(height / 2 + 12, Math.min(point.y, graphHeight - height / 2 - 12)),
      }
      form.style.left = `${draft.value.screen.x}px`
      form.style.top = `${draft.value.screen.y}px`
    }
  }
  focusDraftTitle()
}

function selectDraftKind(kind: 'topic' | 'note') {
  if (!draft.value) return
  draft.value.kind = kind
  if (kind === 'topic') draftImages.value = []
}

function handleDraftKindKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key.length === 1 && draft.value && draftInput.value) {
    event.preventDefault()
    event.stopPropagation()
    const input = draftInput.value
    draft.value.title = (draft.value.title + event.key).slice(0, input.maxLength)
    input.value = draft.value.title
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    return
  }
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const kind = event.key === 'Home' || event.key === 'ArrowLeft' ? 'note' : 'topic'
  setDraftKind(kind)
}

function handleDraftInputKeydown(event: KeyboardEvent) {
  if (!draft.value || draft.value.topicId || isMobileDraft() || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  setDraftKind(event.key === 'ArrowLeft' ? 'note' : 'topic')
}

function setDraftKind(kind: 'topic' | 'note') {
  if (!draft.value) return
  selectDraftKind(kind)
  focusDraftTitle()
}

function activateDraftKind(kind: 'topic' | 'note') {
  if (!draft.value) return
  selectDraftKind(kind)
  if (isMobileDraft() && draft.value.title.trim()) commitDraft()
  else focusDraftTitle()
}

function beginCreateNote(topicId?: string, event?: MouseEvent) {
  if (topicId) selectedTopicId.value = topicId
  void beginCreate('note', topicId, event)
}

function addNoteToOrbitGroup(topicId: string, event: MouseEvent) {
  if (!orbitSlots.value.includes(topicId)) return
  beginCreateNote(topicId, event)
}

function removeOrbitItem(topicId: string) {
  const topic = topics.find(item => item.id === topicId)
  if (topic) { removeTopic(topic); return }
  const note = [...topics.flatMap(item => item.notes), ...standaloneNotes].find(item => item.id === topicId)
  if (note) removeNote(note)
}

function convertStandaloneToTopic(note: DemoNote) {
  const index = standaloneNotes.findIndex(item => item.id === note.id)
  if (index < 0) return
  const nodePosition = findNode(note.id)?.position ?? { x: 300, y: 200 }
  // Keep the original note as the group's first child so its text and attachment remain accessible.
  const topic: DemoTopic = { id: crypto.randomUUID(), title: note.title, notes: [note], text: '', links: [], images: [] }
  standaloneNotes.splice(index, 1)
  topics.push(topic)
  expanded.add(topic.id)
  setNewTopicPosition(topic.id, { x: nodePosition.x + 25, y: nodePosition.y - 28 })
  selectedTopicId.value = topic.id
  selectNote(note)
}

function commitDraft() {
  const item = draft.value
  if (!item) return
  const title = item.title.trim()
  if (!title) { focusDraftTitle(); return }
  if (item.kind === 'topic') {
    const topic: DemoTopic = { id: crypto.randomUUID(), title, notes: [], text: '', links: [], images: [] }
    setNewTopicPosition(topic.id, { x: item.position.x - 58, y: item.position.y - 58 })
    topics.push(topic)
    savePositions()
    selectedTopicId.value = topic.id
    activeNote.value = undefined
  } else {
    const topic = topics.find(candidate => candidate.id === item.topicId)
    const note: DemoNote = {
      id: crypto.randomUUID(), title: title || new Date().toLocaleString('ru-RU'), text: '',
      ...(draftImages.value.length ? { images: [...draftImages.value] } : {}),
    }
    if (topic) {
      topic.notes.push(note)
      if (orbitSlots.value.includes(topic.id)) orbitGroupPulse.value = { id: topic.id, key: ++orbitGroupPulseKey }
      if (!orbitSlots.value.includes(topic.id) || openOrbitTopics.value.has(topic.id)) animateNewNote(topic.id, note.id)
    } else {
      standaloneNotes.push(note)
      setNewNotePosition(note.id, item.position)
    }
    draftImages.value = []
  }
  draft.value = undefined
  draftInput.value?.blur()
}

function cancelDraft() {
  if (!draft.value) return
  draft.value = undefined
  draftImages.value = []
  draftInput.value?.blur()
}

function handleDraftOutsidePointer(event: PointerEvent) {
  if (!draft.value || !(event.target instanceof Element)) return
  if (draftForm.value && event.composedPath().includes(draftForm.value)) return
  cancelDraft()
}

function applyDelete(entry: DeletedEntry) {
  if (entry.kind === 'topic') {
    const index = topics.findIndex(item => item.id === entry.topic.id)
    if (index < 0) return
    if (activeGroup.value?.id === entry.topic.id) {
      activeGroup.value = undefined
      imageOpen.value = false
      detailVisible.value = false
      if (mobilePanel.value === 'detail') mobilePanel.value = 'graph'
    }
    if (entry.topic.notes.some(note => note.id === activeNote.value?.id)) activeNote.value = undefined
    entry.topic.notes.forEach(note => completed.delete(note.id))
    topics.splice(index, 1)
    if (selectedTopicId.value === entry.topic.id) selectedTopicId.value = visibleTopics.value[0]?.id ?? ''
  } else if (entry.kind === 'note') {
    const topic = topics.find(item => item.id === entry.topicId)
    const index = topic?.notes.findIndex(item => item.id === entry.note.id) ?? -1
    if (!topic || index < 0) return
    topic.notes.splice(index, 1)
    completed.delete(entry.note.id)
    if (activeNote.value?.id === entry.note.id) activeNote.value = topic.notes[index] ?? topic.notes[index - 1]
  }
  if (entry.kind === 'standalone-note') {
    const index = standaloneNotes.findIndex(item => item.id === entry.note.id)
    if (index < 0) return
    standaloneNotes.splice(index, 1)
    completed.delete(entry.note.id)
    if (activeNote.value?.id === entry.note.id) activeNote.value = visibleStandaloneNotes.value[Math.min(index, visibleStandaloneNotes.value.length - 1)]
  }
}

async function collapseOpenGroups(groups: DemoTopic[], closeDuration?: number) {
  await Promise.all(groups.filter(topic => expanded.has(topic.id)).map(topic =>
    toggleGraphTopic(topic.id, { concurrent: true, fitCamera: false, closeDuration })))
  await nextTick()
}

const deletionEffects = new Set<ReturnType<typeof prepareDeletion>>()
onBeforeUnmount(() => deletionEffects.forEach(effect => effect.dispose()))

async function animateDelete(entry: DeletedEntry) {
  if (cleanupAnimationActive.value || cleanupRunning.value || branchAnimating.value || orbitFlightBusy.value) return
  cleanupAnimationActive.value = true
  cleanupRunning.value = true
  cancelGather()
  stopPhysics()
  noteLinkDrag.value = undefined
  pendingNotePointer = undefined
  pendingTopicPointer = undefined
  const id = entry.kind === 'topic' ? entry.topic.id : entry.note.id
  let effect: ReturnType<typeof prepareDeletion> | undefined
  let fadingLink = false
  try {
    if (isMobileWorkspace()) mobilePanel.value = 'graph'
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!reduced) {
      if (entry.kind === 'topic') await collapseOpenGroups([entry.topic], .24)
      else if (entry.kind === 'note') {
        unlinkingNoteIds.value = new Set(unlinkingNoteIds.value).add(id)
        fadingLink = true
        await nextTick()
        await new Promise(resolve => window.setTimeout(resolve, 480))
      }
      await nextTick()
      const source = graphCardElement(id)?.closest<HTMLElement>('[data-cleanup-node-id]') ?? orbitCardElement(id)
      if (source && graphElement.value) {
        effect = prepareDeletion([{ id, element: source }], graphElement.value, deletionAnimation.value)
        deletionEffects.add(effect)
      }
    }
    // Keep the original in its layout context until the effect finishes.
    await effect?.play()
    preservePositionsOnNextRefresh()
    applyDelete(entry)
    openOrbitTopics.value.delete(id)
    undoStack.push(entry)
    if (undoStack.length > 100) undoStack.shift()
    redoStack.length = 0
  } finally {
    await nextTick()
    effect?.dispose()
    if (effect) deletionEffects.delete(effect)
    if (fadingLink) unlinkingNoteIds.value = new Set([...unlinkingNoteIds.value].filter(noteId => noteId !== id))
    cleanupAnimationActive.value = false
    cleanupRunning.value = false
  }
}

function removeTopic(topic: DemoTopic) {
  if (cleanupAnimationActive.value || branchAnimating.value || orbitFlightBusy.value) return
  topic = topics.find(item => item.id === topic.id) ?? topic
  const contents = topic.notes.length ? ' вместе со всеми заметками' : ''
  if (!window.confirm(`Удалить группу «${topic.title}»${contents}?`)) return
  const index = topics.findIndex(item => item.id === topic.id)
  if (index < 0) return
  const entry: DeletedEntry = {
    kind: 'topic', topic, index, completedIds: topic.notes.filter(note => completed.has(note.id)).map(note => note.id),
    activeNoteId: activeNote.value?.id, selectedTopicId: selectedTopicId.value,
  }
  void animateDelete(entry)
}

function removeNote(note: DemoNote) {
  if (cleanupAnimationActive.value || branchAnimating.value || orbitFlightBusy.value) return
  const topic = topics.find(item => item.notes.some(candidate => candidate.id === note.id))
  const looseIndex = standaloneNotes.findIndex(candidate => candidate.id === note.id)
  if (!note || (!topic && looseIndex < 0) || !window.confirm(`Удалить заметку «${note.title}»?`)) return
  if (!topic) {
    const entry: DeletedEntry = {
      kind: 'standalone-note', note, index: looseIndex, wasCompleted: completed.has(note.id),
      activeNoteId: activeNote.value?.id, selectedTopicId: selectedTopicId.value,
    }
    void animateDelete(entry)
    return
  }
  const index = topic.notes.findIndex(item => item.id === note.id)
  if (index < 0) return
  const entry: DeletedEntry = {
    kind: 'note', topicId: topic.id, note, index, wasCompleted: completed.has(note.id),
    activeNoteId: activeNote.value?.id, selectedTopicId: selectedTopicId.value,
  }
  void animateDelete(entry)
}

let pressedUnlinkNoteId = ''
function confirmUnlink(noteId: string, event: MouseEvent) {
  const armed = pressedUnlinkNoteId === noteId
  pressedUnlinkNoteId = ''
  const parent = parentByNote.value.get(noteId)
  if (parent && (event.detail === 0 || armed)) void unlinkNote(parent.id, noteId)
}

async function unlinkNote(topicId: string, noteId: string) {
  if (wormholeOpen.value || branchAnimating.value || unlinkingNoteIds.value.has(noteId)) return
  const topic = topics.find(item => item.id === topicId)
  const index = topic?.notes.findIndex(note => note.id === noteId) ?? -1
  if (!topic || index < 0) return
  const note = topic.notes[index]
  const position = findNode(noteId)?.position ?? { x: 300, y: 200 }
  unlinkingNoteIds.value = new Set(unlinkingNoteIds.value).add(noteId)
  await new Promise(resolve => setTimeout(resolve, 480))
  preservePositionsOnNextRefresh()
  edges.value = edges.value.filter(edge => edge.source !== topicId || edge.target !== noteId)
  const currentIndex = topic.notes.findIndex(item => item.id === noteId)
  if (currentIndex >= 0) {
    topic.notes.splice(currentIndex, 1)
    if (!standaloneNotes.some(item => item.id === noteId)
      && !topics.some(item => item.notes.some(child => child.id === noteId))) standaloneNotes.push(note)
  }
  await nextTick()
  setNewNotePosition(noteId, position)
  const nextUnlinking = new Set(unlinkingNoteIds.value)
  nextUnlinking.delete(noteId)
  unlinkingNoteIds.value = nextUnlinking
}

function removeActiveNote() {
  if (activeNote.value) removeNote(activeNote.value)
}

function undoDelete() {
  if (cleanupAnimationActive.value) return
  const entry = undoStack.pop()
  if (!entry) return
  if (entry.kind === 'topic') {
    topics.splice(Math.min(entry.index, topics.length), 0, entry.topic)
    entry.completedIds.forEach(id => completed.add(id))
    activeNote.value = entry.activeNoteId ? entry.topic.notes.find(note => note.id === entry.activeNoteId) ?? activeNote.value : activeNote.value
  } else if (entry.kind === 'note') {
    const topic = topics.find(item => item.id === entry.topicId)
    if (!topic) { undoStack.push(entry); return }
    topic.notes.splice(Math.min(entry.index, topic.notes.length), 0, entry.note)
    if (entry.wasCompleted) completed.add(entry.note.id)
    activeNote.value = entry.activeNoteId === entry.note.id ? entry.note : activeNote.value
  } else {
    standaloneNotes.splice(Math.min(entry.index, standaloneNotes.length), 0, entry.note)
    if (entry.wasCompleted) completed.add(entry.note.id)
    activeNote.value = entry.activeNoteId === entry.note.id ? entry.note : activeNote.value
  }
  selectedTopicId.value = entry.selectedTopicId
  if (activeNote.value) selectNote(activeNote.value)
  redoStack.push(entry)
}

function redoDelete() {
  if (cleanupAnimationActive.value) return
  const entry = redoStack.pop()
  if (!entry) return
  applyDelete(entry)
  undoStack.push(entry)
}

function handleGraphDoubleClick(event: MouseEvent) {
  if (cleanupRunning.value || !(event.target instanceof Element)) return
  if (branchAnimating.value) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  const firstClickWasOnSameNode = recentNodePointer
    && Date.now() - recentNodePointer.at <= 500
    && Math.hypot(event.clientX - recentNodePointer.x, event.clientY - recentNodePointer.y) <= 24
  if (event.target.closest('.vue-flow__node') || firstClickWasOnSameNode) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (!event.target.closest('.vue-flow__pane')) return
  event.preventDefault()
  void beginCreate('note', undefined, event)
}

function handleKeyboard(event: KeyboardEvent) {
  // Escape cancels creation even when focus has moved from the title field to
  // the kind buttons or another part of the workspace.
  if (event.key === 'Escape' && draft.value) {
    event.preventDefault()
    event.stopPropagation()
    cancelDraft()
    return
  }
  if (event.altKey || event.repeat || wormholeOpen.value || cleanupRunning.value || deleteAllDialog.value?.open) return
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyV') {
    pasteShortcutExpiresAt = Date.now() + 1000
    return
  }
  const target = event.target
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, button, a, [role="button"], [role="menuitem"], [role="dialog"], .workspace-tree, .workspace-detail'))) return
  if (event.key === 'Enter') { event.preventDefault(); beginCreateNote(); return }
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
    const action = event.shiftKey ? redoDelete : undoDelete
    const stack = event.shiftKey ? redoStack : undoStack
    if (!stack.length) return
    event.preventDefault()
    action()
    return
  }
  if (event.ctrlKey || event.metaKey) return
  if (event.code === 'KeyG') { event.preventDefault(); void beginCreate('topic') }
  if (event.code === 'KeyN') { event.preventDefault(); beginCreateNote() }
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('image'))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function handlePaste(event: ClipboardEvent) {
  const inDetail = event.target instanceof Element && !!event.target.closest('.workspace-detail')
  if (wormholeOpen.value || cleanupRunning.value || (!inDetail && Date.now() > pasteShortcutExpiresAt)) return
  pasteShortcutExpiresAt = 0
  const creatingNote = draft.value?.kind === 'note' ? draft.value : undefined
  const files = Array.from(event.clipboardData?.items ?? [])
    .filter(item => item.type.startsWith('image/'))
    .flatMap(item => { const file = item.getAsFile(); return file ? [file] : [] })
  if (!files.length) return
  const topic = activeGroup.value
  if (topic && (isMobileWorkspace() ? mobilePanel.value === 'detail' : detailVisible.value)) {
    event.preventDefault()
    topic.images ??= []
    try { topic.images.push(...await Promise.all(files.map(readImage))) } catch { /* Leave existing images untouched on read failure. */ }
    return
  }
  const note = activeNote.value
  if (note && !draft.value && inDetail) {
    event.preventDefault()
    await attachNoteImages(note, files)
    return
  }
  if (inDetail) return
  if (draft.value?.kind === 'topic') { event.preventDefault(); return }
  const noteTopic = creatingNote?.topicId ? topics.find(item => item.id === creatingNote.topicId) : selectedTopic.value
  event.preventDefault()
  try {
    const images = await Promise.all(files.map(readImage))
    if (!noteTopic) {
      draftImages.value.push(...images)
      if (!creatingNote) await beginCreate('note', undefined)
      return
    }
    const note: DemoNote = {
      id: crypto.randomUUID(),
      title: creatingNote?.title.trim() || new Date().toLocaleString('ru-RU'),
      text: '', images,
    }
    draft.value = undefined
    noteTopic.notes.push(note)
    if (!expanded.has(noteTopic.id)) toggleTopic(noteTopic.id)
  } catch { /* The clipboard remains untouched if the image cannot be read. */ }
}

window.addEventListener('keydown', handleKeyboard, true)
window.addEventListener('pointerdown', handleDraftOutsidePointer, true)
window.addEventListener('paste', handlePaste)
onMounted(() => {
  window.addEventListener('resize', updateDraftViewport)
  window.visualViewport?.addEventListener('resize', updateDraftViewport)
  window.addEventListener('resize', positionGraphRename)
  window.visualViewport?.addEventListener('resize', positionGraphRename)
  window.addEventListener('blur', finishCameraMove)
  window.addEventListener('pointermove', updateNoteLinkDrag, true)
  window.addEventListener('pointerup', handleGraphPointerUp, true)
  window.addEventListener('pointercancel', cancelNoteLinkDrag, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateDraftViewport)
  window.visualViewport?.removeEventListener('resize', updateDraftViewport)
  window.removeEventListener('resize', positionGraphRename)
  window.visualViewport?.removeEventListener('resize', positionGraphRename)
  window.removeEventListener('blur', finishCameraMove)
  window.removeEventListener('keydown', handleKeyboard, true)
  window.removeEventListener('pointerdown', handleDraftOutsidePointer, true)
  window.removeEventListener('paste', handlePaste)
  window.removeEventListener('pointermove', updateNoteLinkDrag, true)
  window.removeEventListener('pointerup', handleGraphPointerUp, true)
  window.removeEventListener('pointercancel', cancelNoteLinkDrag, true)
  archiveRestoreTimers.forEach(timer => window.clearTimeout(timer))
  archiveRestoreTimers.clear()
  pendingNotePointer = undefined
  noteLinkDrag.value = undefined
  if (linkFlashTimer) clearTimeout(linkFlashTimer)
})

async function toggleWormhole() {
  if (cleanupAnimationActive.value) return
  if (blackHoleActive.value || cleanupRunning.value) return
  savedViews[wormholeOpen.value ? 'wormhole' : 'main'] = flow.getViewport()
  const opening = !wormholeOpen.value
  wormholeOpen.value = opening
  activeGroup.value = undefined
  activeNote.value = shownTopics.value[0]?.notes[0] ?? shownStandaloneNotes.value[0]
  imageOpen.value = false
  mobilePanel.value = 'graph'
  await nextTick()
  if (opening !== wormholeOpen.value) return
  const saved = savedViews[opening ? 'wormhole' : 'main']
  if (saved) {
    void flow.setViewport(saved)
    return
  }
  const boxes = nodes.value.map(node => {
    const box = nodeBox(findNode(node.id) ?? node)
    return { ...box, start: box, end: box }
  })
  const { width, height } = getGraphUsableSize() ?? dimensions.value
  if (boxes.length && width && height) void flow.setViewport(frameGather(boxes, 'end', width, height, 1.1))
}

function selectNote(note: DemoNote, expandParent = true, event?: MouseEvent) {
  const keepDetailClosed = event ? detailDismissedClicks.has(event) : false
  activeGroup.value = undefined
  imageIndex.value = 0
  imageOpen.value = false
  activeNote.value = note
  selectedTopicId.value = ''
  if (expandParent && activeTopic.value) expanded.add(activeTopic.value.id)
  if (!keepDetailClosed) {
    detailVisible.value = true
    mobilePanel.value = 'detail'
  }
}

function openGroupDetails(topic: DemoTopic) {
  if (!shownTopics.value.some(item => item.id === topic.id)) return
  topic.text ??= ''
  topic.links ??= []
  topic.images ??= []
  activeGroup.value = topic
  imageIndex.value = 0
  imageOpen.value = false
  selectedTopicId.value = topic.id
  detailVisible.value = true
  mobilePanel.value = 'detail'
}

function openGalleryImage(index: number) {
  if (index < 0 || index >= imageGallery.value.length) return
  imageIndex.value = index
  imageOpen.value = true
}

function moveGalleryImage(direction: -1 | 1) {
  const count = imageGallery.value.length
  if (count < 2) return
  imageIndex.value = (imageIndex.value + direction + count) % count
}

async function attachNoteImages(note: DemoNote, files: File[]) {
  try {
    const images = await Promise.all(files.map(readImage))
    if (!note.images?.length && note.image) note.images = [note.image]
    else note.images ??= []
    delete note.image
    note.images.push(...images)
  } catch {
    window.alert('Не удалось прочитать изображение. Выберите другой файл.')
  }
}

async function addDetailImages(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const files = Array.from(input.files ?? []).filter(file => file.type.startsWith('image/'))
  input.value = ''
  const topic = activeGroup.value
  if (wormholeOpen.value || !files.length) return
  const note = activeNote.value
  if (!topic) {
    if (note) await attachNoteImages(note, files)
    return
  }
  try {
    topic.images ??= []
    topic.images.push(...await Promise.all(files.map(readImage)))
  } catch { /* Keep already saved group images if a selected file cannot be read. */ }
}

function removeDetailImage(index: number) {
  if (wormholeOpen.value) return
  if (!activeGroup.value && activeNote.value) {
    const images = activeNote.value.images?.length ? activeNote.value.images : activeNote.value.image ? [activeNote.value.image] : []
    images.splice(index, 1)
    delete activeNote.value.image
    if (images.length) activeNote.value.images = images
    else delete activeNote.value.images
    if (imageIndex.value >= images.length) imageIndex.value = Math.max(0, images.length - 1)
    if (!images.length) imageOpen.value = false
    return
  }
  const images = activeGroup.value?.images
  if (wormholeOpen.value || !images) return
  images.splice(index, 1)
  if (imageIndex.value >= images.length) imageIndex.value = Math.max(0, images.length - 1)
  if (!images.length) imageOpen.value = false
}

function handleNoteClick(note: DemoNote, event: MouseEvent) {
  // Pointer gestures are committed on pointerup even when hover changes the click target.
  // Keyboard and assistive activation still use the native button click.
  if (event.detail === 0 && canClickNode(note.id)) selectNote(note, true, event)
}

function cameraTransition(duration: number): TransitionOptions {
  return {
    duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration,
    interpolate: 'smooth',
    ease: progress => progress * progress * (3 - 2 * progress),
  }
}

function graphFitPadding() {
  const available = getGraphUsableSize()
  const covered = available ? dimensions.value.height - available.height : 0
  return { top: '12%' as const, left: orbitActive.value && orbitLeft.value ? '350px' as const : '12%' as const, right: orbitActive.value && orbitRight.value ? '350px' as const : '12%' as const, bottom: `${Math.max(0, covered) + 16}px` as `${number}px` }
}

// The background fills the canvas, including behind the floating toolbar.
// Reframe after rotation/host resizing so the previous portrait camera cannot
// leave nodes outside the much shorter landscape canvas.
let reframeTimer: ReturnType<typeof setTimeout> | undefined
function reframeAfterResize() {
  if (!loaded.value || !dimensions.value.width || !dimensions.value.height) return
  if (draft.value || document.activeElement?.matches('input, textarea, [contenteditable="true"]')) return
  if (blackHoleActive.value || cleanupRunning.value || branchAnimating.value || gathering.value) {
    reframeTimer = setTimeout(reframeAfterResize, 180)
    return
  }
  stopPhysics()
  void fitView({ padding: graphFitPadding(), minZoom: zoomControlMin, maxZoom: 1.1, duration: 0 })
}
watch([() => dimensions.value.width, () => dimensions.value.height, loaded], ([width, , ready], [previousWidth, , previouslyReady]) => {
  clearTimeout(reframeTimer)
  // Keyboard and browser bars change height only. Keep the user's camera on
  // both opening and closing; reframe for initial load or a width/rotation change.
  if (ready === previouslyReady && Math.abs(width - previousWidth) < 1) return
  if (draft.value || document.activeElement?.matches('input, textarea, [contenteditable="true"]')) return
  reframeTimer = setTimeout(reframeAfterResize, 180)
}, { flush: 'post' })
onBeforeUnmount(() => clearTimeout(reframeTimer))

async function selectNoteFromTree(note: DemoNote, event: MouseEvent) {
  if (cleanupAnimationActive.value) return
  cancelGather()
  selectNote(note, true, event)
  if (isMobileWorkspace()) {
    detailVisible.value = false
    mobilePanel.value = treePinned.value ? 'tree' : 'graph'
  }
  await nextTick()
  const node = findNode(note.id)
  const target = noteTarget(note.id) ?? node?.position
  if (!target) return

  const x = target.x + (node?.dimensions.width || 166) / 2
  const y = target.y + (node?.dimensions.height || 60) / 2
  const view = viewport.value
  const { width, height } = getGraphUsableSize() ?? dimensions.value
  const distance = Math.hypot(x * view.zoom + view.x - width / 2, y * view.zoom + view.y - height / 2)
  const duration = Math.min(1000, 460 + distance * 0.55)
  void setCenter(x, y, { ...cameraTransition(duration), zoom: Math.max(view.zoom, 0.82) })
}

function toggleNoteComplete(id: string) {
  if (wormholeOpen.value) return
  if (completed.has(id)) completed.delete(id)
  else completed.add(id)
}

function restoreArchivedItem(id: string) {
  if (!wormholeOpen.value || restoringArchivedIds.value.has(id)) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    restoreArchivedItems(new Set([id]))
    return
  }
  const topic = archivedTopics.value.find(item => item.id === id)
  const restoringIds = new Set([id, ...(topic?.notes.map(note => note.id) ?? [])])
  const restoringNoteIds = new Set(topic?.notes.map(note => note.id) ?? [])
  restoringArchivedIds.value = new Set([...restoringArchivedIds.value, ...restoringIds])
  unlinkingNoteIds.value = new Set([...unlinkingNoteIds.value, ...restoringNoteIds])
  const timer = window.setTimeout(() => {
    archiveRestoreTimers.delete(id)
    restoreArchivedItems(new Set([id]))
    restoringArchivedIds.value = new Set([...restoringArchivedIds.value].filter(itemId => !restoringIds.has(itemId)))
    unlinkingNoteIds.value = new Set([...unlinkingNoteIds.value].filter(noteId => !restoringNoteIds.has(noteId)))
  }, archiveRestoreDuration)
  archiveRestoreTimers.set(id, timer)
}

function toggleComplete() {
  if (activeNote.value) toggleNoteComplete(activeNote.value.id)
}

function togglePanel(panel: 'tree') {
  treeVisible.value = true
  mobilePanel.value = mobilePanel.value === panel ? 'graph' : panel
}

function closeTreeFromSwipe() {
  mobilePanel.value = 'graph'
}

function closeDetailFromSwipe() {
  mobilePanel.value = 'graph'
  detailVisible.value = false
}

function togglePanelPin() {
  treePinned.value = !treePinned.value
  if (!treePinned.value) return
  treeVisible.value = true
  if (isMobileWorkspace()) mobilePanel.value = 'tree'
}

function handleWorkspaceGridPointer(event: PointerEvent) {
  if (!(event.target instanceof Element)) return
  const target = event.target
  if (target.closest('.graph-controls, .appearance-drawer')) return
  detailDismissedOnPointer = false
  if (target.closest('.topic-details-action')) return
  // Orbit note selection commits on pointerup; do not dismiss its drawer on pointerdown.
  if (target.closest('.orbit-note')) return
  if (target.closest('.note-node')) {
    if (isMobileWorkspace()) {
      if (mobilePanel.value === 'tree' && !treePinned.value) mobilePanel.value = 'graph'
    } else if (treeVisible.value && !treePinned.value) treeVisible.value = false
    return
  }
  const clickedDifferentNote = target.closest('.tree-note:not([aria-pressed="true"])')
  if (isMobileWorkspace()) {
    if (mobilePanel.value === 'tree' && !treePinned.value && !target.closest('.workspace-tree')) {
      mobilePanel.value = 'graph'
    } else if (mobilePanel.value === 'detail' && !target.closest('.workspace-detail') && !clickedDifferentNote) {
      mobilePanel.value = 'graph'
      detailDismissedOnPointer = Boolean(target.closest('.note-node, .tree-note'))
    }
    return
  }
  if (treeVisible.value && !treePinned.value && !target.closest('.workspace-tree')) treeVisible.value = false
  if (detailVisible.value && !target.closest('.workspace-detail')) {
    if (clickedDifferentNote) return
    detailVisible.value = false
    detailDismissedOnPointer = Boolean(target.closest('.note-node, .tree-note'))
  }
}

function handleWorkspaceGridClickCapture(event: MouseEvent) {
  if (detailDismissedOnPointer && event.target instanceof Element && event.target.closest('.note-node, .tree-note')) {
    detailDismissedClicks.add(event)
  }
  detailDismissedOnPointer = false
}

function toggleDesktop(panel: 'tree') {
  treeVisible.value = !treeVisible.value
}

</script>

<template>
  <div class="workspace" :class="{ 'cleanup-running': cleanupRunning }" :data-mobile-panel="mobilePanel" :data-tree-open="treeVisible" :data-detail-open="detailVisible" :data-palette="palette" :data-wormhole="wormholeOpen" :data-tooltips-enabled="tooltipsEnabled">
    <Transition name="draft-dimming">
      <div v-if="draft" class="graph-create-dimming-overlay" aria-hidden="true"></div>
    </Transition>
    <div class="workspace-bar">
      <div class="workspace-brand">
        <svg class="brand-orbit" viewBox="0 0 40 32" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="20" cy="16" r="11" />
          <ellipse cx="20" cy="16" rx="19" ry="6" transform="rotate(-30 20 16)" />
        </svg>
        <span class="brand-name">Orbitree</span><span v-if="wormholeOpen" class="workspace-demo">Архив</span>
      </div>
      <div class="workspace-tools">
      <div class="workspace-actions mobile-actions">
        <NoteHint class="archive-mobile-hint" :disabled="!tooltipsEnabled"
          :text="wormholeOpen ? 'Вернуться к графу' : 'Сюда попадают завершённые заметки и группы — их можно восстановить в любой момент.'">
          <button type="button" class="wormhole-tab" :aria-pressed="wormholeOpen"
            :disabled="blackHoleActive || (!wormholeOpen && archivedCount === 0)" @click="toggleWormhole">
            <span>{{ wormholeOpen ? 'К графу' : 'Архив' }}</span>
            <span v-if="!wormholeOpen && archivedCount" class="wormhole-tab-count">{{ archivedCount }}</span>
          </button>
        </NoteHint>
        <button class="mobile-panel-trigger" :aria-pressed="mobilePanel === 'tree'" @click="togglePanel('tree')">Дерево</button>
      </div>
      <AppearanceDrawer :target="workspaceGrid" :error="error"
        :tooltips-enabled="tooltipsEnabled" @tooltips-enabled="setTooltipsEnabled"
        :orbit-enabled="orbitEnabled" :orbit-available="orbitDesktop" @orbit-enabled="changeOrbitEnabled"
        :orbit-left="orbitLeft" :orbit-right="orbitRight" :orbit-left-progress="orbitLeftProgress" :orbit-right-progress="orbitRightProgress"
        :orbit-busy="orbitDisabling || orbitFlightBusy" @orbit-side="changeOrbitSide"
        :palette="palette" @palette="setPalette"
        :background="background" @background="setBackground" :graph-background="shownBackground"
        :chain-animation="chainAnimation" @chain-animation="setChainAnimation"
        :edge-speed="edgeSpeed" @edge-speed="setEdgeSpeed" :edge-animation-duration="edgeAnimationDuration"
        :link-animation="linkAnimation" @link-animation="setLinkAnimation"
        :deletion-animation="deletionAnimation" @deletion-animation="setDeletionAnimation"
        :priority-animation="priorityAnimation" @priority-animation="setPriorityAnimation"
        :link-speed="linkSpeed" @link-speed="setLinkSpeed" :color-key="palette"
        :infinite-canvas="infiniteCanvas" @infinite-canvas="setInfiniteCanvas"
        :breathing="breathing" @breathing="setBreathing"
        :breathing-strength="breathingStrength" @breathing-strength="setBreathingStrength"
        :magnetic-field="magneticField" @magnetic-field="setMagneticField" />
      </div>
    </div>

    <div ref="workspaceGrid" class="workspace-grid" @pointerdown.capture="handleWorkspaceGridPointer" @click.capture="handleWorkspaceGridClickCapture">
      <nav class="desktop-corner-actions" aria-label="Навигация по рабочей области">
        <button class="desktop-corner-button tree-corner-button" :aria-pressed="treeVisible" @click="toggleDesktop('tree')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="18" cy="12" r="2"/><circle cx="6" cy="19" r="2"/><path d="M8 5h3a3 3 0 0 1 3 3v1a3 3 0 0 0 3 3M8 19h3a3 3 0 0 0 3-3v-1a3 3 0 0 1 3-3"/></svg>
          <span>Дерево</span>
        </button>
        <NoteHint class="desktop-archive-hint" :disabled="!tooltipsEnabled"
          :text="wormholeOpen ? 'Вернуться к графу' : 'Сюда попадают завершённые заметки и группы — их можно восстановить в любой момент.'">
          <button type="button" class="desktop-corner-button archive-corner-button" :aria-pressed="wormholeOpen"
            :disabled="blackHoleActive || (!wormholeOpen && archivedCount === 0)" @click="toggleWormhole">
            <svg v-if="!wormholeOpen" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v4H3zM5 9v10h14V9M9 13h6"/></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>
            <span>{{ wormholeOpen ? 'К графу' : 'Архив' }}</span>
            <span v-if="!wormholeOpen && archivedCount" class="wormhole-tab-count">{{ archivedCount }}</span>
          </button>
        </NoteHint>
      </nav>
      <DrawerPanel :open="isMobileWorkspace() ? mobilePanel === 'tree' : treeVisible" side="left" class="workspace-tree" @swipe-close="closeTreeFromSwipe">
        <div class="workspace-tree-content">
        <div class="tree-panel-heading">
          <div class="panel-title">{{ wormholeOpen ? 'Завершённые группы' : 'Группы и заметки' }}</div>
          <div class="tree-panel-actions" role="group" aria-label="Управление деревом">
            <button type="button" v-app-tooltip="'Свернуть все группы'" aria-label="Свернуть все группы"
              :disabled="branchAnimating || orbitFlightBusy || (allShownTopicsCollapsed && !openOrbitTopics.size)" @click="setAllTopicsExpanded(false)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
            </button>
            <button type="button" v-app-tooltip="'Открыть все группы'" aria-label="Открыть все группы"
              :disabled="branchAnimating || orbitFlightBusy || allShownTopicsExpanded" @click="setAllTopicsExpanded(true)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 14 5-5 5 5" /></svg>
            </button>
            <button type="button" class="tree-panel-pin" :aria-pressed="treePinned"
              :aria-label="treePinned ? 'Открепить дерево' : 'Закрепить дерево'"
              v-app-tooltip="treePinned ? 'Открепить дерево' : 'Закрепить дерево'" @click.stop="togglePanelPin">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v6l2 2v2H6v-2l2-2V3Z" /><path d="M12 13v8" /></svg>
            </button>
          </div>
        </div>
        <WorkspaceBackup :snapshot="snapshot" :restore="restore" :disabled="!loaded || cleanupRunning || orbitFlightBusy || gathering" />
        <div v-if="saveError" class="workspace-save-error" role="status">{{ saveError }}</div>
        <div v-if="wormholeOpen && !storedLocally" class="panel-title" role="status">Архив доступен только в текущем сеансе.</div>
        <div v-for="topic in treeTopics" :key="topic.id" class="tree-group">
          <div class="tree-topic-row" :class="treeOrder.rowClass(topic.id)" :data-topic-id="topic.id"
            :draggable="!wormholeOpen && renamingTopicId !== topic.id"
            @dragstart.stop="treeOrder.startDrag($event, 'topics', topic.id)" @dragend="treeOrder.endDrag"
            @dragover.stop="treeOrder.dragOver($event, 'topics', topic.id)"
            @drop.stop="treeOrder.drop($event, shownTopics, 'topics', topic.id)">
            <input v-if="renamingTopicId === topic.id && topicRenameSurface === 'tree'" v-model="topicTitleDraft" class="tree-topic-rename-input"
              :aria-label="`Название группы ${topic.title}`" maxlength="180" @keydown.enter.stop.prevent="saveTopicRename(topic)"
              @keydown.esc.stop.prevent="cancelTopicRename" @blur="saveTopicRename(topic)">
            <button v-else class="tree-topic" :aria-expanded="expanded.has(topic.id)" @click="selectedTopicId = topic.id; toggleTopic(topic.id)">
              <span class="tree-chevron" :class="{ open: expanded.has(topic.id) }">›</span>
              <span class="tree-topic-label">{{ topic.title }}</span>
              <span class="tree-topic-meta">
                <span class="tree-completion-slot">
                  <span v-if="completedTopics.has(topic.id)" class="tree-completion" aria-label="Тема завершена">✓</span>
                </span>
              </span>
            </button>
            <TreePin v-if="!wormholeOpen && renamingTopicId !== topic.id" :pinned="treeOrder.isPinned(topic.id)"
              :title="`группу ${topic.title}`" @toggle="treeOrder.togglePin(topic.id)" />
            <button v-if="!wormholeOpen && !(renamingTopicId === topic.id && topicRenameSurface === 'tree')" type="button" class="tree-rename-topic"
              :aria-label="`Редактировать группу ${topic.title}`" v-app-tooltip="'Редактировать группу'" @click.stop="openGroupDetails(topic)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 4 4 4M4 20l4.5-1 11-11a2.12 2.12 0 0 0-3-3l-11 11L4 20Z" /></svg>
            </button>
            <button v-if="!wormholeOpen" type="button" class="tree-delete-topic"
              :aria-label="`Удалить группу ${topic.title}`" v-app-tooltip="'Удалить группу'"
              @pointerdown.stop @mousedown.stop @click.stop="removeTopic(topic)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
            </button>
            <span class="tree-count">{{ topic.notes.length }}</span>
          </div>
          <div class="tree-branch" :class="{ open: expanded.has(topic.id) }" :inert="!expanded.has(topic.id)">
            <div class="tree-branch-inner">
              <TreeNoteRow v-for="note in treeNotes.get(topic.id) ?? []" :key="note.id" :note="note"
                :active="activeNote?.id === note.id" :completed="noteIsComplete(note.id)" :readonly="wormholeOpen"
                :pinned="treeOrder.isPinned(note.id)" :class="treeOrder.rowClass(note.id)"
                @select="selectNoteFromTree(note, $event)" @pin="treeOrder.togglePin(note.id)" @rename="note.title = $event" @remove="removeNote(note)"
                @dragstart.stop="treeOrder.startDrag($event, `topic:${topic.id}`, note.id)" @dragend="treeOrder.endDrag"
                @dragover.stop="treeOrder.dragOver($event, `topic:${topic.id}`, note.id)"
                @drop.stop="treeOrder.drop($event, topic.notes, `topic:${topic.id}`, note.id)" />
            </div>
          </div>
        </div>
        <section v-if="shownStandaloneNotes.length" class="tree-standalone" aria-label="Одиночные заметки">
          <div class="tree-separator" role="separator" aria-orientation="horizontal"></div>
          <div class="tree-standalone-heading">
            <span>Одиночные заметки</span>
            <span class="tree-count">{{ shownStandaloneNotes.length }}</span>
          </div>
          <TreeNoteRow v-for="note in treeStandaloneNotes" :key="note.id" :note="note"
            :active="activeNote?.id === note.id" :completed="noteIsComplete(note.id)" :pinned="treeOrder.isPinned(note.id)" :readonly="wormholeOpen"
            :class="treeOrder.rowClass(note.id)" @select="selectNoteFromTree(note, $event)" @pin="treeOrder.togglePin(note.id)"
            @rename="note.title = $event" @remove="removeNote(note)"
            @dragstart.stop="treeOrder.startDrag($event, 'standalone', note.id)" @dragend="treeOrder.endDrag"
            @dragover.stop="treeOrder.dragOver($event, 'standalone', note.id)"
            @drop.stop="treeOrder.drop($event, shownStandaloneNotes, 'standalone', note.id)" />
        </section>
        </div>
        <div class="tree-panel-footer">
          <button v-if="!wormholeOpen && (shownTopics.length || shownStandaloneNotes.length)" class="fit-button delete-all-button" type="button"
            :disabled="!loaded || cleanupAnimationActive || cleanupRunning || branchAnimating || blackHoleActive || gathering" @click="openDeleteAllConfirmation('board')"
            aria-label="Удалить все заметки и группы с доски">
            {{ cleanupAnimationActive && cleanupMode === 'delete' ? 'Удаляем…' : 'Удалить всё' }}
          </button>
        </div>
      </DrawerPanel>

      <div ref="graphElement" class="workspace-graph" :data-background="shownBackground" :data-palette="palette"
        :class="{ 'graph-camera-moving': cameraMoving, 'graph-node-dragging': draggingId, 'graph-is-dragging': cameraMoving || draggingId || gathering || blackHoleActive || cleanupRunning,
          'graph-black-hole': blackHoleActive, 'cleanup-active': cleanupRunning }"
        @pointerdown.capture="handleGraphPointer"
        @wheel.capture="handleGraphWheel" @auxclick.capture="blockAuxClick" @dblclick="handleGraphDoubleClick">
        <VueFlow id="orbitree-workspace" v-model:nodes="nodes"
          :min-zoom="zoomControlMin" :max-zoom="zoomControlMax" :zoom-on-scroll="false"
          :pan-on-drag="!cleanupAnimationActive" :pan-on-scroll="!cleanupAnimationActive"
          :zoom-on-pinch="!cleanupAnimationActive" :auto-pan-on-node-drag="infiniteCanvas && !cleanupAnimationActive"
          :translate-extent="infiniteCanvas ? infiniteGraphExtent : graphExtent"
          :node-extent="infiniteCanvas ? infiniteGraphExtent : graphExtent"
          :nodes-connectable="false" :elements-selectable="false"
          :delete-key-code="null" :node-drag-threshold="4" :zoom-on-double-click="false" fit-view-on-init
          @move="handleCameraMove" @move-end="finishCameraMove"
          @node-drag-start="startOrbitGraphDrag" @node-drag="moveOrbitGraphDrag" @node-drag-stop="endOrbitGraphDrag">
          <GraphBackground :background="shownBackground" :grid-color="gridColor" />
          <CanvasEdges :edges="edges" :node-offset="nodeOffset" :animation="chainAnimation" :duration="edgeAnimationDuration" :camera-moving="cameraMoving"
            :unlinking="fadingEdgeNoteIds" :palette="palette" :background="shownBackground" />
          <template #node-topic="{ data }">
            <Handle type="source" :position="Position.Right" class="graph-handle" />
            <div class="topic-node-shell" :class="{ 'orbit-in-flight': orbitFlightVisual[data.id], 'cleanup-dissolving': cleanupDissolvingIds.has(data.id), 'archive-restoring': restoringArchivedIds.has(data.id) }" :data-cleanup-node-id="data.id" :style="nodeMotionStyle(data.id)">
              <button class="topic-node" :class="{ 'topic-completed': completedTopics.has(data.id), 'topic-selected': selectedTopicId === data.id, 'link-drop-target': noteLinkDrag?.targetId === data.id, 'linked-flash': recentlyLinkedTopicId === data.id }"
                :data-topic-id="data.id" :aria-expanded="expanded.has(data.id)" @click.stop.prevent @dblclick.stop.prevent
                @keydown.enter.prevent.stop="toggleTopicFromKeyboard(data.id)" @keydown.space.prevent.stop="toggleTopicFromKeyboard(data.id)">
                <SmoothRing :diameter="116" :thickness="2" />
                <ImportancePulse v-if="!wormholeOpen && groupImportance.get(data.id)" :level="groupImportance.get(data.id)" />
                <span class="node-sheen" aria-hidden="true"></span>
                <span class="topic-text">
                  <span class="topic-label" :style="topicTitleStyle(data.title)">{{ data.title }}</span>
                  <small>{{ noteCount(data.notes.length) }}</small>
                </span>
                <template v-if="completedTopics.has(data.id)">
                  <svg class="topic-completion-ring" viewBox="0 0 132 132" aria-hidden="true">
                    <circle cx="66" cy="66" r="62" pathLength="100" transform="rotate(-90 66 66)" vector-effect="non-scaling-stroke" />
                  </svg>
                </template>
                <Transition name="topic-check">
                  <span v-if="completedTopics.has(data.id)" class="topic-completion-badge" aria-label="Тема завершена"><SmoothRing /><CompletionMark /></span>
                </Transition>
                <span v-if="recentlyLinkedTopicId === data.id" class="topic-link-success-ring" aria-hidden="true"><SmoothRing :diameter="130" :thickness="2" /></span>
              </button>
              <div class="topic-node-actions">
                <button v-if="wormholeOpen" type="button" class="node-delete-action archive-restore-action nodrag nopan"
                  :aria-label="`Вернуть группу ${data.title} на стол`" v-app-tooltip="'Вернуть группу на стол'"
                  @pointerdown.stop @mousedown.stop @click.stop.prevent="restoreArchivedItem(data.id)">
                  <SmoothRing :diameter="28" />
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13v6h16v-6M12 16V4m-5 5 5-5 5 5"/></svg>
                </button>
                <button v-if="!wormholeOpen" type="button" class="node-delete-action topic-details-action nodrag nopan"
                  :aria-label="`Редактировать группу ${data.title}`" v-app-tooltip="'Редактировать группу'"
                  @pointerdown.stop @mousedown.stop @click.stop.prevent="openGroupDetails(data)">
                  <SmoothRing :diameter="28" />
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5Z" /></svg>
                </button>
                <button v-if="!wormholeOpen" type="button" class="node-delete-action topic-delete-action nodrag nopan"
                  :aria-label="`Удалить группу ${data.title}`" v-app-tooltip="'Удалить группу'"
                  @pointerdown.stop @mousedown.stop @click.stop="removeTopic(data)">
                <SmoothRing :diameter="28" />
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
                </button>
                <button v-if="!wormholeOpen" class="topic-add-note nodrag nopan" type="button" :aria-label="`Добавить заметку в ${data.title}`"
                  @pointerdown.stop @mousedown.stop @click.stop="beginCreateNote(data.id, $event)">
                <SmoothRing :diameter="30" />
                  <span class="node-add-icon" aria-hidden="true"></span>
                </button>
              </div>
            </div>
          </template>
          <template #node-note="{ data }">
            <Handle type="target" :position="Position.Left" class="graph-handle" />
            <div class="note-node-shell" :class="{ 'link-source-active': noteLinkDrag?.noteId === data.id, 'link-drop-target': noteLinkDrag?.targetId === data.id, 'merging-into-topic': mergingTargetId === data.id, 'cleanup-dissolving': cleanupDissolvingIds.has(data.id), 'archive-restoring': restoringArchivedIds.has(data.id) }" :data-merge-title="`${mergingGroupTitle}\n2 заметки`" :data-cleanup-node-id="data.id" :style="[nodeMotionStyle(data.id), mergingMorphStyle(data.id)]">
              <button class="note-node" :class="{ attachment: data.images?.length || data.image, selected: activeNote?.id === data.id, completed: noteIsComplete(data.id) }"
                :aria-pressed="activeNote?.id === data.id" @click="handleNoteClick(data, $event)" @dblclick.stop.prevent>
                <svg v-if="mergingTargetId === data.id" class="merge-morph-ring" :viewBox="`0 0 ${mergingMorphSize.width} ${mergingMorphSize.height}`" preserveAspectRatio="none" aria-hidden="true">
                  <rect :x="mergingMorphRingRect.x" :y="mergingMorphRingRect.y" :width="mergingMorphRingRect.width" :height="mergingMorphRingRect.height" rx="29" ry="29" vector-effect="non-scaling-stroke" />
                </svg>
                <span class="node-sheen" aria-hidden="true"></span>
                <ImportancePulse v-if="!wormholeOpen && data.importance" :level="data.importance" />
                <span class="note-text" :class="{ 'has-note-image': data.images?.length || data.image, 'has-note-list': data.subtasks?.length }">
                  <span class="note-symbol note-image-symbol" :class="{ 'is-visible': data.images?.length || data.image }" aria-hidden="true">
                    <svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1.8" /><circle cx="5" cy="6" r="1.1" /><path d="m2.5 11 3.2-3 2.2 2 2-1.6 3.6 3.1" /></svg>
                  </span>
                  <span class="note-symbol note-list-symbol" :class="{ 'is-visible': data.subtasks?.length }" aria-hidden="true">
                    <svg viewBox="0 0 16 16"><path d="m1.5 4 1.2 1.2 2-2.2M7 4h7M1.5 8l1.2 1.2 2-2.2M7 8h7M1.5 12l1.2 1.2 2-2.2M7 12h7" /></svg>
                  </span>
                  <span class="node-label">{{ data.title }}</span>
                </span>
                <span v-if="mergingTargetId === data.id" class="merge-topic-content" aria-hidden="true">
                  <span class="topic-text">
                    <span class="topic-label" :style="topicTitleStyle(mergingGroupTitle)">{{ mergingGroupTitle }}</span>
                    <small>{{ noteCount(2) }}</small>
                  </span>
                </span>
                <span class="node-tooltip" role="tooltip"><strong>{{ data.title }}</strong><span>{{ data.text }}</span></span>
                <span v-if="data.subtasks?.length" class="note-content-tooltip" role="tooltip">
                  Подзадачи · {{ subtaskProgressLabel(data) }}
                </span>
              </button>
              <button v-if="!wormholeOpen" type="button" class="note-completion-action nodrag nopan"
                :aria-label="completed.has(data.id) ? 'Вернуть заметку в работу' : 'Завершить заметку'"
                :aria-pressed="completed.has(data.id)" @pointerdown.stop @mousedown.stop @click.stop="toggleNoteComplete(data.id)">
                <SmoothRing :diameter="28" />
                <CompletionMark />
              </button>
              <span v-else class="note-completion-badge" aria-label="Заметка завершена"><SmoothRing /><CompletionMark /></span>
              <button v-if="wormholeOpen && standaloneIds.has(data.id)" type="button" class="node-delete-action archive-restore-action note-archive-restore-action nodrag nopan"
                :aria-label="`Вернуть заметку ${data.title} на стол`" v-app-tooltip="'Вернуть заметку на стол'"
                @pointerdown.stop @mousedown.stop @click.stop.prevent="restoreArchivedItem(data.id)">
                <SmoothRing :diameter="28" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13v6h16v-6M12 16V4m-5 5 5-5 5 5"/></svg>
              </button>
              <button v-if="!wormholeOpen && parentByNote.has(data.id)" type="button"
                class="note-link-action note-unlink-action nodrag nopan" :aria-label="`Отсоединить заметку ${data.title} от группы`"
                v-app-tooltip="'Отсоединить от группы'" @pointerdown.stop.prevent="pressedUnlinkNoteId = data.id" @mousedown.stop.prevent
                @pointercancel="pressedUnlinkNoteId = ''"
                @click.stop.prevent="confirmUnlink(data.id, $event)">
                <SmoothRing :diameter="26" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.72M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.72-1.72" /><path d="m5 5 14 14" /></svg>
              </button>
              <button v-else-if="!wormholeOpen && standaloneIds.has(data.id)" type="button"
                class="note-link-action nodrag nopan" :aria-label="`Связать заметку ${data.title} с группой или заметкой`"
                v-app-tooltip="'Зажмите и перетащите к группе или заметке'" @pointerdown.stop.prevent="startNoteLink($event, data)" @click.stop.prevent>
                <SmoothRing :diameter="26" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.72M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.72-1.72" /></svg>
              </button>
              <button v-if="!wormholeOpen" type="button" class="node-delete-action note-delete-action nodrag nopan"
                :aria-label="`Удалить заметку ${data.title}`" v-app-tooltip="'Удалить заметку'"
                @pointerdown.stop @mousedown.stop @click.stop="removeNote(data)">
                <SmoothRing :diameter="28" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
              </button>
              <button v-if="!wormholeOpen && standaloneIds.has(data.id)" type="button"
                class="topic-add-note standalone-add-note nodrag nopan" :aria-label="`Превратить заметку ${data.title} в группу`"
                v-app-tooltip="'Превратить заметку в группу'" @pointerdown.stop @mousedown.stop
                @click.stop="convertStandaloneToTopic(data)">
                <SmoothRing :diameter="30" />
                <span class="node-add-icon" aria-hidden="true"></span>
              </button>
            </div>
          </template>
        </VueFlow>
        <span v-if="orbitActive && orbitSparkStyle" class="orbit-teleport-spark orbit-launch-spark" :style="orbitSparkStyle" aria-hidden="true" />
        <OrbitDock v-if="orbitActive" ref="orbitDock" :left="orbitLeft" :right="orbitRight" :items="orbitItems" :graph-dragging="Boolean(draggingId)" :graph-drag-id="draggingId" :breathing="breathing" :open-topic-ids="openOrbitTopics" :flight-visuals="orbitFlightVisual" :transfer-busy="orbitFlightBusy" :swap-ids="orbitSwapIds" :add-pulse="orbitGroupPulse"
          @formation="updateOrbitFormation"
          @select="selectOrbitItem" @drop="dropFromOrbit" @add-note="addNoteToOrbitGroup" @remove="removeOrbitItem" />
        <LinkAnimation v-if="noteLinkDrag" class="note-link-preview-layer" :from="noteLinkPreviewFrom" :to="noteLinkDrag.point"
          :animation="linkAnimation" :speed="linkSpeed" :targeted="Boolean(noteLinkDrag.targetId)" :color-key="palette" />
        <div v-if="blackHoleCenter" class="black-hole-layer">
          <BlackHole :center="blackHoleCenter.screen" :strength="blackHolePull" />
        </div>
        <div v-if="!shownTopics.length && !shownStandaloneNotes.length && !blackHoleActive && !cleanupAnimationActive" class="graph-empty">
          {{ wormholeOpen ? 'Здесь появятся завершённые группы и заметки' : 'Дважды нажмите на холст, чтобы создать заметку или группу' }}
        </div>
        <form ref="draftForm" v-show="draft" class="graph-create-draft" :style="draft ? { left: `${draft.screen.x}px`, top: `${draft.screen.y}px` } : undefined"
          @pointerdown.stop @mousedown.stop @dblclick.stop
          @submit.prevent="commitDraft">
          <input ref="draftInput" :value="draft?.title ?? ''" @input="updateDraftTitle" @keydown="handleDraftInputKeydown" maxlength="180" required enterkeyhint="done" placeholder="Название" aria-label="Название">
          <div v-if="draft?.kind === 'note' && draftImages.length" class="draft-image-preview">
            <div class="draft-image-thumbnails">
              <img v-for="(image, index) in draftImages" :key="index" :src="image" :alt="`Предпросмотр скриншота ${index + 1}`">
            </div>
            <span>{{ draftImages.length === 1 ? 'Скриншот добавлен.' : `Добавлено скриншотов: ${draftImages.length}.` }} Введите название</span>
          </div>
          <div v-if="!draft?.topicId" class="draft-kind-switch" role="group" aria-label="Что создать" @keydown="handleDraftKindKeydown">
            <button type="button" class="draft-kind-option" :class="{ active: draft?.kind === 'note' }"
              :aria-pressed="draft?.kind === 'note'" @pointerdown.prevent @mousedown.prevent @click="activateDraftKind('note')">Создать заметку</button>
            <button type="button" class="draft-kind-option" :class="{ active: draft?.kind === 'topic' }"
              :aria-pressed="draft?.kind === 'topic'" @pointerdown.prevent @mousedown.prevent @click="activateDraftKind('topic')">Создать группу</button>
          </div>
          <span class="draft-help">
            <span class="draft-help-row">{{ draft?.kind === 'note' ? (draftImages.length ? 'Enter — создать заметку · Esc — отменить' : 'Enter — создать · Ctrl+V — вставить скриншот · Esc — отменить') : 'Enter — создать группу · Esc — отменить' }}</span>
            <span v-if="!draft?.topicId && !isMobileDraft()" class="draft-help-row">←/→ выбрать тип</span>
          </span>
        </form>
        <form v-if="renamingTopicId && topicRenameSurface === 'graph'" ref="graphRenameForm" class="graph-rename-topic" :style="{ left: `${topicRenameScreen.x}px`, top: `${topicRenameScreen.y}px` }"
          @pointerdown.stop @mousedown.stop @dblclick.stop @submit.prevent="saveTopicRename(topics.find(topic => topic.id === renamingTopicId)!)">
          <input v-model="topicTitleDraft" class="graph-rename-topic-input" :aria-label="`Новое название группы ${topics.find(topic => topic.id === renamingTopicId)?.title ?? ''}`"
            maxlength="180" required @keydown.enter.stop.prevent="saveTopicRename(topics.find(topic => topic.id === renamingTopicId)!)"
            @keydown.esc.stop.prevent="cancelTopicRename" @blur="saveTopicRename(topics.find(topic => topic.id === renamingTopicId)!)" placeholder="Название группы">
          <button type="submit" class="draft-kind-option active graph-rename-submit" :disabled="!topicTitleDraft.trim()"
            @pointerdown.prevent @mousedown.prevent>Переименовать группу</button>
          <span>Enter — сохранить · Esc — отменить</span>
        </form>
        <div ref="graphControls" class="graph-controls">
          <div class="graph-zoom-control">
            <button class="graph-zoom-step" type="button" :disabled="cleanupAnimationActive" aria-label="Уменьшить масштаб" @click="nudgeGraphScale(-5)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg>
            </button>
            <input type="range" min="0" max="100" step="1" :value="scalePercent" :disabled="cleanupAnimationActive"
              aria-label="Масштаб графа" @input="setGraphScale">
            <button class="graph-zoom-step" type="button" :disabled="cleanupAnimationActive" aria-label="Увеличить масштаб" @click="nudgeGraphScale(5)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
            </button>
          </div>
          <div class="graph-actions">
            <NoteHint v-if="shownTopics.length || shownStandaloneNotes.length" class="gather-hint" :disabled="wormholeOpen || !tooltipsEnabled" text="Собирает группы и заметки с учётом их приоритета и очерёдности.">
              <button class="fit-button gather-button" :disabled="gathering || branchAnimating" @click="gatherTopics" aria-label="Собрать темы">
                {{ gathering ? 'Собираем…' : 'Собрать' }}
              </button>
            </NoteHint>
            <div v-if="!wormholeOpen" class="create-menu-wrap">
              <button class="fit-button create-trigger" type="button" aria-label="Создать" @click="beginCreateNote()">
                <SmoothRing :diameter="48" :thickness="2" />
                +
              </button>
            </div>
            <div v-if="!wormholeOpen && (shownTopics.length || shownStandaloneNotes.length)" class="cleanup-action"
              :tabindex="tooltipsEnabled && !clearableTopics.length && !clearableStandaloneNotes.length ? 0 : undefined"
              :aria-describedby="tooltipsEnabled && !clearableTopics.length && !clearableStandaloneNotes.length ? 'cleanup-tooltip' : undefined">
              <button class="fit-button cleanup-button" :disabled="!loaded || cleanupAnimationActive || cleanupRunning || branchAnimating || blackHoleActive || gathering || (!clearableTopics.length && !clearableStandaloneNotes.length)"
                @click="sweepWorkspace('archive')" aria-label="Очистить: отправить завершённые группы в архив">
                {{ cleanupAnimationActive && cleanupMode === 'archive' ? 'В архив…' : 'Очистить' }}
              </button>
              <span v-if="tooltipsEnabled && !clearableTopics.length && !clearableStandaloneNotes.length" id="cleanup-tooltip" class="cleanup-tooltip" role="tooltip">
                <span>Очищаются группы, в которых завершены все заметки,</span>
                <span>и завершённые заметки без группы.</span>
                <span>Все очищенные элементы попадают в архив.</span>
              </span>
            </div>
            <button v-if="wormholeOpen && archivedCount" class="fit-button cleanup-button archive-cleanup-button" type="button"
              :disabled="!loaded || cleanupAnimationActive || cleanupRunning || branchAnimating || blackHoleActive || gathering || !archivedCount"
              @click="openDeleteAllConfirmation('archive')" aria-label="Очистить архив безвозвратно">
              {{ cleanupAnimationActive && cleanupMode === 'purge-archive' ? 'Распад…' : 'Очистить' }}
            </button>
          </div>
        </div>
      </div>

      <DrawerPanel :open="Boolean(activeGroup || activeNote) && (isMobileWorkspace() ? mobilePanel === 'detail' : detailVisible)" side="right" class="workspace-detail" @swipe-close="closeDetailFromSwipe">
        <div v-if="activeGroup || activeNote" class="detail-panel-content" :class="{ 'group-details': activeGroup }">
          <template v-if="activeGroup">
            <h3 class="detail-heading">Группа</h3>
            <div v-if="renamingTopicId === activeGroup.id && topicRenameSurface === 'detail'" class="panel-title detail-topic-field">
              <input v-model="topicTitleDraft" class="detail-topic-rename-input" :aria-label="`Название группы ${activeGroup.title}`"
                maxlength="180" @keydown.enter.stop.prevent="saveTopicRename(activeGroup)"
                @keydown.esc.stop.prevent="cancelTopicRename" @blur="saveTopicRename(activeGroup)">
            </div>
            <button v-else-if="!wormholeOpen" type="button" class="panel-title detail-topic-title"
              :aria-label="`Переименовать группу ${activeGroup.title}`" v-app-tooltip="'Нажмите, чтобы переименовать группу'"
              @click="startRenameTopic(activeGroup, 'detail')">
              <span>{{ activeGroup.title }}</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg>
            </button>
            <div v-else class="panel-title detail-topic-placeholder">{{ activeGroup.title }}</div>
            <ImportancePicker v-if="!wormholeOpen && editedGroup" v-model="editedGroup.importance" />
            <AutoGrowTextarea v-if="!wormholeOpen" v-model="activeGroupText" :note-id="activeGroup.id" class="detail-text detail-editor"
              placeholder="Информация о группе" aria-label="Информация о группе" />
            <div v-else-if="activeGroup.text" class="detail-text">{{ activeGroup.text }}</div>
            <NoteLinks :key="`group-links-${activeGroup.id}`" v-model="activeGroupLinks" :readonly="wormholeOpen" :tooltips-enabled="tooltipsEnabled"
              owner-label="группе" :active="isMobileWorkspace() ? mobilePanel === 'detail' : detailVisible" />

          </template>
          <template v-else-if="activeNote">
            <h3 class="detail-heading">Заметка</h3>
            <div v-if="activeTopic && renamingTopicId === activeTopic.id && topicRenameSurface === 'detail'" class="panel-title detail-topic-field">
              <input v-model="topicTitleDraft" class="detail-topic-rename-input" :aria-label="`Название группы ${activeTopic.title}`"
                maxlength="180" @keydown.enter.stop.prevent="saveTopicRename(activeTopic)"
                @keydown.esc.stop.prevent="cancelTopicRename" @blur="saveTopicRename(activeTopic)">
            </div>
            <button v-else-if="activeTopic && !wormholeOpen" type="button" class="panel-title detail-topic-title"
              :aria-label="`Переименовать группу ${activeTopic.title}`" v-app-tooltip="'Нажмите, чтобы переименовать группу'"
              @click="startRenameTopic(activeTopic, 'detail')">
              <span>{{ activeTopic.title }}</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg>
            </button>
            <div v-else class="panel-title detail-topic-placeholder">{{ activeTopic?.title ?? 'Без группы' }}</div>
            <input v-if="!wormholeOpen" v-model="activeNote.title" placeholder="Название заметки" class="detail-title detail-input" maxlength="180" aria-label="Название заметки">
            <div v-else class="detail-title">{{ activeNote.title }}</div>
            <ImportancePicker v-if="!wormholeOpen" v-model="activeNote.importance" />
            <AutoGrowTextarea v-if="!wormholeOpen" v-model="activeNote.text" :note-id="activeNote.id" class="detail-text detail-editor" placeholder="Текст заметки" aria-label="Текст заметки" />
            <div v-else class="detail-text">{{ activeNote.text }}</div>
            <NoteSubtasks :key="activeNote.id" v-model="activeNote.subtasks" :readonly="wormholeOpen" />
            <NoteLinks :key="`links-${activeNote.id}`" v-model="activeNote.links" :readonly="wormholeOpen" :tooltips-enabled="tooltipsEnabled"
              :active="isMobileWorkspace() ? mobilePanel === 'detail' : detailVisible" />
          </template>
            <section v-if="imageGallery.length || !wormholeOpen" class="topic-image-section" aria-label="Скриншоты">
              <h3 class="detail-heading">Скриншоты <small v-if="imageGallery.length">{{ imageGallery.length }}</small></h3>
              <div v-if="imageGallery.length" class="topic-image-list">
                <div v-for="(image, index) in imageGallery" :key="`${(activeGroup || activeNote)?.id}-image-${index}`" class="topic-image-item">
                  <button type="button" class="topic-image-preview" :aria-label="`Открыть скриншот ${index + 1} из ${imageGallery.length}`"
                    @click="openGalleryImage(index)">
                    <img :src="image" :alt="`Скриншот ${index + 1}`">
                  </button>
                  <button v-if="!wormholeOpen" type="button" class="topic-image-remove" :aria-label="`Удалить скриншот ${index + 1}`"
                    @click="removeDetailImage(index)">×</button>
                </div>
              </div>
              <template v-if="!wormholeOpen && (activeGroup || activeNote)">
              <input ref="detailImageInput" class="topic-image-input" type="file" accept="image/*" multiple
                aria-label="Выбрать скриншот" @change="addDetailImages">
              <button type="button" class="topic-image-add" @click="detailImageInput?.click()">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><circle cx="9" cy="10" r="1.5"/><path d="m5 18 5-5 3 3 4-5 4 5"/></svg>
                <span>Добавить скриншот</span>
              </button>
              <p class="topic-image-hint">Или вставьте из буфера обмена</p>
              </template>
            </section>
        </div>
          <div v-if="activeNote && !activeGroup && !wormholeOpen" class="detail-panel-footer">
            <button class="complete-button" @click="toggleComplete">{{ completed.has(activeNote.id) ? 'Вернуть в работу' : 'Завершить' }}</button>
            <button class="detail-remove" type="button" @click="removeActiveNote">Удалить заметку</button>
          </div>
      </DrawerPanel>
    </div>

    <dialog ref="deleteAllDialog" class="delete-all-dialog" role="alertdialog" aria-labelledby="delete-all-title" aria-describedby="delete-all-description">
      <h2 id="delete-all-title">{{ deleteScope === 'archive' ? 'Очистить архив?' : 'Удалить все заметки?' }}</h2>
      <p v-if="deleteScope === 'archive'" id="delete-all-description">Действительно ли вы хотите очистить архив? Все заметки и группы в нём удалятся безвозвратно. Текущая доска останется.</p>
      <p v-else id="delete-all-description">Действительно ли вы хотите удалить все заметки и группы с текущей доски? Они удалятся безвозвратно и не попадут в архив. Сохранённый архив останется.</p>
      <div class="delete-all-dialog-actions">
        <button type="button" autofocus @click="deleteAllDialog?.close()">Отмена</button>
        <button type="button" class="delete-all-confirm" @click="confirmDeleteAll">{{ deleteScope === 'archive' ? 'Да, очистить архив' : 'Да, удалить всё' }}</button>
      </div>
    </dialog>
    <div v-if="imageOpen && currentGalleryImage" class="image-overlay" role="dialog" aria-modal="true" aria-label="Просмотр скриншотов"
      tabindex="-1" @click.self="imageOpen = false" @keydown.esc="imageOpen = false" @keydown.left.prevent="moveGalleryImage(-1)" @keydown.right.prevent="moveGalleryImage(1)">
      <button type="button" autofocus aria-label="Закрыть скриншот" @click="imageOpen = false">Закрыть</button>
      <button v-if="imageGallery.length > 1" type="button" class="image-gallery-nav image-gallery-prev" aria-label="Предыдущий скриншот" @click="moveGalleryImage(-1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <img :src="currentGalleryImage" :alt="activeGroup ? `Скриншот группы ${activeGroup.title}` : 'Скриншот заметки'">
      <span v-if="imageGallery.length > 1" class="image-gallery-count">{{ imageIndex + 1 }} / {{ imageGallery.length }}</span>
      <button v-if="imageGallery.length > 1" type="button" class="image-gallery-nav image-gallery-next" aria-label="Следующий скриншот" @click="moveGalleryImage(1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </button>
    </div>
  </div>
</template>
