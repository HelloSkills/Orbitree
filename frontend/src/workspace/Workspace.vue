<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { Handle, Position, VueFlow, useVueFlow, type Edge, type Node, type TransitionOptions, type XYPosition } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { topics, type DemoNote } from './demo'
import AppearanceSettings from './AppearanceSettings.vue'
import { useAppearance } from './useAppearance'
import '@vue-flow/core/dist/style.css'
import './workspace.css'

defineProps<{ userName?: string }>()
const { theme, background, imageUrl, error, busy, setTheme, setBackground, upload } = useAppearance()
const gridColor = computed(() => {
  if (background.value === 'mist' || (background.value === 'plain' && theme.value === 'light')) return '#66718b65'
  return '#e7e1ff45'
})

const expanded = reactive(new Set(['cards']))
const completed = reactive(new Set<string>())
const positions = reactive(new Map<string, XYPosition>())
const activeNote = ref<DemoNote>(topics[0].notes[0])
const treeVisible = ref(true)
const detailVisible = ref(true)
const mobilePanel = ref<'graph' | 'tree' | 'detail'>('graph')
const imageOpen = ref(false)
const nodes = ref<Node[]>([])
const edges = ref<Edge[]>([])
const { dimensions, findNode, fitView, setCenter, viewport } = useVueFlow('orbitree-workspace')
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
const offsets = [{ x: -204, y: -130 }, { x: 139, y: -134 }, { x: -90, y: 142 }]

watch(expanded, () => {
  const nextNodes: Node[] = []
  const nextEdges: Edge[] = []
  topics.forEach((topic, index) => {
    const origin = positions.get(topic.id) ?? { x: 300 + index * 354, y: 200 + index * 65 }
    nextNodes.push({ id: topic.id, type: 'topic', position: origin, data: topic })
    if (!expanded.has(topic.id)) return
    topic.notes.forEach((note, noteIndex) => {
      const offset = offsets[noteIndex]
      nextNodes.push({
        id: note.id, type: 'note', data: note,
        position: positions.get(note.id) ?? { x: origin.x + offset.x, y: origin.y + offset.y },
      })
      nextEdges.push({ id: topic.id + '-' + note.id, source: topic.id, target: note.id, type: 'smoothstep' })
    })
  })
  nodes.value = nextNodes
  edges.value = nextEdges
}, { immediate: true })

function toggleTopic(id: string) {
  if (expanded.has(id)) expanded.delete(id)
  else expanded.add(id)
}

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
  void fitView({ padding: 0.2, maxZoom: 1.1, ...cameraTransition(820) })
}

async function selectNoteFromTree(note: DemoNote) {
  selectNote(note)
  await nextTick()
  const node = findNode(note.id)
  if (!node) return

  const x = node.position.x + (node.dimensions.width || 166) / 2
  const y = node.position.y + (node.dimensions.height || 60) / 2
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

function savePosition({ node }: { node: Node }) {
  positions.set(node.id, { ...node.position })
}
</script>

<template>
  <div class="workspace" :data-mobile-panel="mobilePanel" :data-theme="theme">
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
      <AppearanceSettings :theme="theme" :background="background" :image-url="imageUrl" :error="error" :busy="busy"
        @theme="setTheme" @background="setBackground" @upload="upload" />
      </div>
    </div>

    <div class="workspace-grid">
      <div v-show="treeVisible" class="workspace-tree">
        <div class="panel-title">Мои заметки</div>
        <div v-for="topic in topics" :key="topic.id" class="tree-group">
          <button class="tree-topic" :aria-expanded="expanded.has(topic.id)" @click="toggleTopic(topic.id)">
            <span class="tree-chevron" :class="{ open: expanded.has(topic.id) }">›</span>
            {{ topic.title }} <span class="tree-count">{{ topic.notes.length }}</span>
          </button>
          <div class="tree-branch" :class="{ open: expanded.has(topic.id) }" :inert="!expanded.has(topic.id)">
            <div class="tree-branch-inner">
              <button v-for="note in topic.notes" :key="note.id" class="tree-note" :aria-pressed="activeNote.id === note.id" @click="selectNoteFromTree(note)">
                <span class="note-symbol">{{ completed.has(note.id) ? '✓' : note.image ? '▧' : '·' }}</span>
                <span>{{ note.title }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="workspace-graph" :data-background="background" :style="graphBackgroundStyle">
        <VueFlow id="orbitree-workspace" v-model:nodes="nodes" v-model:edges="edges"
          :min-zoom="0.2" :max-zoom="2.5" :nodes-connectable="false" :elements-selectable="false"
          :delete-key-code="null" fit-view-on-init @node-drag-stop="savePosition">
          <Background v-if="background !== 'space'" :gap="24" :pattern-color="gridColor" />
          <template #node-topic="{ data }">
            <Handle type="source" :position="Position.Right" class="graph-handle" />
            <button class="topic-node" :aria-expanded="expanded.has(data.id)" @click="toggleTopic(data.id)">
              <span>{{ data.title }}</span>
              <small>{{ data.notes.length }} заметки</small>
            </button>
          </template>
          <template #node-note="{ data }">
            <Handle type="target" :position="Position.Left" class="graph-handle" />
            <button class="note-node" :class="{ attachment: data.image, selected: activeNote.id === data.id, completed: completed.has(data.id) }"
              :aria-pressed="activeNote.id === data.id" @click="selectNote(data)">
              <span v-if="data.image || completed.has(data.id)" class="note-symbol">{{ completed.has(data.id) ? '✓' : '▧' }}</span>
              <span class="node-label">{{ data.title }}</span>
              <span class="node-tooltip" role="tooltip"><strong>{{ data.title }}</strong><span>{{ data.text }}</span></span>
            </button>
          </template>
        </VueFlow>
        <button class="fit-button" @click="showWholeGraph">Весь граф</button>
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
