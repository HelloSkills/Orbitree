<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { Handle, Position, VueFlow, type TransitionOptions } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { topics, type DemoNote } from './demo'
import AppearanceSettings from './AppearanceSettings.vue'
import ArcEdge from './ArcEdge.vue'
import BlackHole from './BlackHole.vue'
import { useAppearance } from './useAppearance'
import { useGraphBreathing } from './useGraphBreathing'
import { useBlackHole } from './useBlackHole'
import { nodeBox } from './graphCollision'
import { useWorkspaceGraph } from './useWorkspaceGraph'
import '@vue-flow/core/dist/style.css'
import './workspace.css'

defineProps<{ userName?: string }>()
const {
  theme, palette, background, imageUrl, error, busy, animatedEdges, edgeSpeed, breathing, breathingStrength,
  magneticField, setTheme, setPalette, setBackground, setAnimatedEdges, setEdgeSpeed,
  setBreathing, setBreathingStrength, setMagneticField, blackHoleEnabled, setBlackHoleEnabled, upload,
} = useAppearance()
const edgeDashStyle = computed(() => {
  const slowDuration = 6
  const fastDuration = 0.82 / 1.18
  const progress = (edgeSpeed.value - 1) / 99
  return { '--edge-dash-duration': `${slowDuration * (fastDuration / slowDuration) ** progress}s` }
})
const gridColor = computed(() => {
  if (background.value === 'plain' && theme.value === 'light') return '#66718b65'
  return '#e7e1ff45'
})

const completed = reactive(new Set<string>())
const completedTopics = computed(() => new Set(
  topics.filter(topic => topic.notes.length > 0 && topic.notes.every(note => completed.has(note.id))).map(topic => topic.id),
))
const activeNote = ref<DemoNote>(topics[0].notes[0])
const treeVisible = ref(true)
const detailVisible = ref(true)
const mobilePanel = ref<'graph' | 'tree' | 'detail'>('graph')
const imageOpen = ref(false)
const {
  flow, nodes, edges, expanded, draggingId, gathering, gatherTopics, cancelGather, stopPhysics,
  toggleTopic, noteTarget, startDrag, dragNode, endDrag, canClickNode,
} = useWorkspaceGraph(magneticField)
const { dimensions, findNode, fitView, setCenter, viewport } = flow
const {
  center: blackHoleCenter, pull: blackHolePull, absorption: blackHoleAbsorption, active: blackHoleActive,
  press: pressBlackHole, blockAuxClick, offset: blackHoleOffset,
} = useBlackHole(blackHoleEnabled, flow.screenToFlowCoordinate, () => {
  cancelGather()
  stopPhysics()
  void flow.setViewport(flow.getViewport())

})
const { offset: breathingOffset } = useGraphBreathing(
  breathing, breathingStrength, computed(() => Boolean(draggingId.value || gathering.value || blackHoleActive.value)),
  () => nodes.value.map(node => nodeBox(findNode(node.id) ?? node)),
)

function handleGraphPointer(event: PointerEvent) {
  cancelGather()
  if (event.target instanceof Element && event.target.closest('.graph-actions')) return
  pressBlackHole(event, event.currentTarget as HTMLElement)
  if (blackHoleActive.value) event.stopPropagation()
}

function handleGraphWheel(event: WheelEvent) {
  cancelGather()
  if (!blackHoleActive.value) return
  event.preventDefault()
  event.stopPropagation()
}

function nodeOffset(id: string) {
  const drift = breathingOffset(id)
  if (!blackHoleActive.value) return drift
  const node = findNode(id)
  const index = nodes.value.findIndex(item => item.id === id)
  const pull = node && index >= 0 && blackHoleOffset(nodeBox(node), index, nodes.value.length, viewport.value.zoom)
  if (!pull) return drift
  return { x: pull.x + (drift?.x ?? 0), y: pull.y + (drift?.y ?? 0) }
}

function nodeMotionStyle(id: string) {
  const point = nodeOffset(id)
  if (!point) return
  const pull = blackHolePull.value
  const absorption = blackHoleAbsorption.value
  return {
    transform: `translate3d(${point.x}px, ${point.y}px, 0) scale(${(1 - 0.25 * pull) * (1 - 0.86 * absorption)})`,
    opacity: 1 - Math.max(0, (absorption - 0.58) / 0.42),
  }
}

const graphBackgroundStyle = computed(() => {
  if (background.value === 'custom' && imageUrl.value) {
    return { '--custom-background': `url(${imageUrl.value})` }
  }
  if (background.value === 'space') {
    const { x, y, zoom } = viewport.value
    return {
      '--space-x': `${x}px`,
      '--space-y': `${y}px`,
      '--space-width': `${1600 * zoom}px`,
      '--space-height': `${960 * zoom}px`,
      '--nebula-x': `${x - 2600 * zoom}px`,
      '--nebula-y': `${y - 2000 * zoom}px`,
      '--nebula-width': `${6400 * zoom}px`,
      '--nebula-height': `${4600 * zoom}px`,
    }
  }
})

const activeTopic = computed(() => topics.find(topic => topic.notes.some(note => note.id === activeNote.value.id)))
function selectNote(note: DemoNote) {
  activeNote.value = note
  if (activeTopic.value) expanded.add(activeTopic.value.id)
  detailVisible.value = true
  mobilePanel.value = 'detail'
}

function cameraTransition(duration: number): TransitionOptions {
  return {
    duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration,
    interpolate: 'smooth',
    ease: progress => progress * progress * (3 - 2 * progress),
  }
}

function showWholeGraph() {
  cancelGather()
  void fitView({ padding: 0.2, maxZoom: 1.1, ...cameraTransition(820) })
}

async function selectNoteFromTree(note: DemoNote) {
  cancelGather()
  selectNote(note)
  await nextTick()
  const node = findNode(note.id)
  const target = noteTarget(note.id) ?? node?.position
  if (!target) return

  const x = target.x + (node?.dimensions.width || 166) / 2
  const y = target.y + (node?.dimensions.height || 60) / 2
  const view = viewport.value
  const { width, height } = dimensions.value
  const distance = Math.hypot(x * view.zoom + view.x - width / 2, y * view.zoom + view.y - height / 2)
  const duration = Math.min(1000, 460 + distance * 0.55)
  void setCenter(x, y, { ...cameraTransition(duration), zoom: Math.max(view.zoom, 0.82) })
}

function toggleComplete() {
  const id = activeNote.value.id
  if (completed.has(id)) completed.delete(id)
  else completed.add(id)
}

function togglePanel(panel: 'tree' | 'detail') {
  if (panel === 'tree') treeVisible.value = mobilePanel.value !== panel || !treeVisible.value
  else detailVisible.value = mobilePanel.value !== panel || !detailVisible.value
  mobilePanel.value = mobilePanel.value === panel ? 'graph' : panel
}

function toggleDesktop(panel: 'tree' | 'detail') {
  if (panel === 'tree') treeVisible.value = !treeVisible.value
  else detailVisible.value = !detailVisible.value
}

</script>

<template>
  <div class="workspace" :data-mobile-panel="mobilePanel" :data-theme="theme" :data-palette="palette">
    <div class="workspace-bar">
      <div class="workspace-brand"><span class="brand-mark">◉</span> Orbitree <span class="workspace-demo">{{ userName || 'Макет' }}</span></div>
      <div class="workspace-tools">
      <div class="workspace-actions desktop-actions">
        <button :aria-pressed="treeVisible" @click="toggleDesktop('tree')">Дерево</button>
        <button :aria-pressed="detailVisible" @click="toggleDesktop('detail')">Заметка</button>
      </div>
      <div class="workspace-actions mobile-actions">
        <button :aria-pressed="mobilePanel === 'tree'" @click="togglePanel('tree')">Дерево</button>
        <button :aria-pressed="mobilePanel === 'detail'" @click="togglePanel('detail')">Заметка</button>
      </div>
      <AppearanceSettings :theme="theme" :palette="palette" :background="background" :image-url="imageUrl" :error="error" :busy="busy"
        :animated-edges="animatedEdges" :edge-speed="edgeSpeed" :breathing="breathing" :breathing-strength="breathingStrength"
        :magnetic-field="magneticField" @magnetic-field="setMagneticField"
        :black-hole-enabled="blackHoleEnabled" @black-hole-enabled="setBlackHoleEnabled"
        @theme="setTheme" @palette="setPalette" @background="setBackground" @upload="upload"
        @animated-edges="setAnimatedEdges" @edge-speed="setEdgeSpeed" @breathing="setBreathing" @breathing-strength="setBreathingStrength" />
      </div>
    </div>

    <div class="workspace-grid">
      <div v-show="treeVisible" class="workspace-tree">
        <div class="panel-title">Мои заметки</div>
        <div v-for="topic in topics" :key="topic.id" class="tree-group">
          <button class="tree-topic" :aria-expanded="expanded.has(topic.id)" @click="toggleTopic(topic.id)">
            <span class="tree-chevron" :class="{ open: expanded.has(topic.id) }">›</span>
            {{ topic.title }}
            <span class="tree-count">{{ topic.notes.length }}</span>
            <span v-if="completedTopics.has(topic.id)" class="tree-completion" aria-label="Тема завершена">✓</span>
          </button>
          <div class="tree-branch" :class="{ open: expanded.has(topic.id) }" :inert="!expanded.has(topic.id)">
            <div class="tree-branch-inner">
              <button v-for="note in topic.notes" :key="note.id" class="tree-note" :aria-pressed="activeNote.id === note.id" @click="selectNoteFromTree(note)">
                <span class="note-symbol" :class="{ 'is-completed': completed.has(note.id) }">{{ completed.has(note.id) ? '✓' : note.image ? '▧' : '·' }}</span>
                <span>{{ note.title }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="workspace-graph" :data-background="background" :style="[graphBackgroundStyle, edgeDashStyle]"
        :class="{ 'graph-is-dragging': draggingId || gathering || blackHoleActive, 'graph-animated-edges': animatedEdges, 'graph-black-hole': blackHoleActive }"
        @pointerdown.capture="handleGraphPointer" @wheel.capture="handleGraphWheel" @auxclick.capture="blockAuxClick">
        <VueFlow id="orbitree-workspace" v-model:nodes="nodes" v-model:edges="edges"
          :min-zoom="0.2" :max-zoom="2.5" :nodes-connectable="false" :elements-selectable="false"
          :delete-key-code="null" :node-drag-threshold="4" fit-view-on-init
          @node-drag-start="startDrag" @node-drag="dragNode" @node-drag-stop="endDrag">
          <Background v-if="background !== 'space'" :gap="24" :pattern-color="gridColor" />
          <template #edge-arc="edge">
            <ArcEdge v-bind="edge" :source-offset="nodeOffset(edge.source)" :target-offset="nodeOffset(edge.target)" />
          </template>
          <template #node-topic="{ data }">
            <Handle type="source" :position="Position.Right" class="graph-handle" />
            <button class="topic-node" :class="{ 'topic-completed': completedTopics.has(data.id) }" :style="nodeMotionStyle(data.id)"
              :aria-expanded="expanded.has(data.id)" @click="canClickNode() && toggleTopic(data.id)">
              <span class="topic-text">
                <span class="topic-label">{{ data.title }}</span>
                <small>{{ data.notes.length }} заметки</small>
              </span>
              <template v-if="completedTopics.has(data.id)">
                <svg class="topic-completion-ring" viewBox="0 0 132 132" aria-hidden="true">
                  <circle cx="66" cy="66" r="62" pathLength="100" transform="rotate(-90 66 66)" />
                </svg>
                <span class="topic-completion-badge" aria-label="Тема завершена">✓</span>
              </template>
            </button>
          </template>
          <template #node-note="{ data }">
            <Handle type="target" :position="Position.Left" class="graph-handle" />
            <button class="note-node" :class="{ attachment: data.image, selected: activeNote.id === data.id, completed: completed.has(data.id) }" :style="nodeMotionStyle(data.id)"
              :aria-pressed="activeNote.id === data.id" @click="canClickNode() && selectNote(data)">
              <span class="note-text">
                <span v-if="data.image || completed.has(data.id)" class="note-symbol">{{ completed.has(data.id) ? '✓' : '▧' }}</span>
                <span class="node-label">{{ data.title }}</span>
              </span>
              <span class="node-tooltip" role="tooltip"><strong>{{ data.title }}</strong><span>{{ data.text }}</span></span>
            </button>
          </template>
        </VueFlow>
        <div v-if="blackHoleCenter" class="black-hole-layer">
          <BlackHole :center="blackHoleCenter.screen" :strength="blackHolePull" />
        </div>
        <div class="graph-actions">
          <button class="fit-button" @click="showWholeGraph">Весь граф</button>
          <button class="fit-button gather-button" :disabled="gathering" @click="gatherTopics" aria-label="Собрать темы">
            {{ gathering ? 'Собираем…' : 'Собрать' }}
          </button>
        </div>
      </div>

      <div v-show="detailVisible" class="workspace-detail">
        <div class="panel-title">{{ activeTopic?.title }}</div>
        <div class="detail-title">{{ activeNote.title }}</div>
        <div class="detail-text">{{ activeNote.text }}</div>
        <button v-if="activeNote.image" class="image-preview" aria-label="Увеличить скриншот" @click="imageOpen = true">
          <img :src="activeNote.image" alt="Демонстрационный скриншот заметки">
        </button>
        <button class="complete-button" @click="toggleComplete">{{ completed.has(activeNote.id) ? 'Вернуть в работу' : 'Завершить' }}</button>
      </div>
    </div>

    <div v-if="imageOpen && activeNote.image" class="image-overlay" @click.self="imageOpen = false" @keydown.esc="imageOpen = false">
      <button type="button" autofocus aria-label="Закрыть скриншот" @click="imageOpen = false">Закрыть</button>
      <img :src="activeNote.image" alt="Демонстрационный скриншот заметки">
    </div>
  </div>
</template>
