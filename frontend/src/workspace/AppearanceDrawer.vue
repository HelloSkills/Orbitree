<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import LinkAnimation from './LinkAnimation.vue'
import DeletionPreview from './DeletionPreview.vue'
import { deletionAnimations, type DeletionKind } from './gravityCollapse'
import NoteHint from './NoteHint.vue'
import { linkAnimations, type LinkAnimationKind } from './linkAnimation'
import { standardEdgeStrokes } from './standardEdgeStrokes'
import { useAppearanceTabSwipe } from './useAppearanceTabSwipe'
import { useDrawerSwipeClose } from './useDrawerSwipeClose'
import { backgrounds, chainAnimations, palettes, priorityAnimations, type PriorityAnimation, type AppearanceBackground, type AppearancePalette, type ChainAnimation } from './useAppearance'
import ImportancePulse from './ImportancePulse.vue'

defineProps<{
  target: HTMLDivElement | null
  palette: AppearancePalette
  background: AppearanceBackground
  graphBackground: AppearanceBackground
  infiniteCanvas: boolean
  orbitAvailable: boolean
  orbitEnabled: boolean
  orbitLeft: boolean
  orbitRight: boolean
  orbitLeftProgress?: number
  orbitRightProgress?: number
  orbitBusy: boolean
  breathing: boolean
  breathingStrength: number
  magneticField: boolean
  tooltipsEnabled: boolean
  chainAnimation: ChainAnimation
  edgeSpeed: number
  edgeAnimationDuration: number
  linkAnimation: LinkAnimationKind
  deletionAnimation: DeletionKind
  priorityAnimation: PriorityAnimation
  linkSpeed: number
  colorKey: string
  error: string
}>()
const emit = defineEmits<{
  palette: [AppearancePalette]
  background: [AppearanceBackground]
  infiniteCanvas: [boolean]
  orbitEnabled: [boolean]
  orbitSide: [side: 'left' | 'right', enabled: boolean]
  breathing: [boolean]
  breathingStrength: [number]
  magneticField: [boolean]
  tooltipsEnabled: [boolean]
  chainAnimation: [ChainAnimation]
  edgeSpeed: [number]
  linkAnimation: [LinkAnimationKind]
  deletionAnimation: [DeletionKind]
  priorityAnimation: [PriorityAnimation]
  linkSpeed: [number]
}>()

const tabs = [
  { id: 'look', label: 'Внешний вид' },
  { id: 'physics', label: 'Анимация' },
  { id: 'features', label: 'Возможности' },
]

const open = ref(false)
const activeTab = ref(0)
const panelTransition = ref<string>()
const container = ref<HTMLDivElement>()
const trigger = ref<HTMLButtonElement>()
const drawer = ref<HTMLDivElement>()
const dismissSwipe = useDrawerSwipeClose(drawer, 'right', close, () => open.value && activeTab.value === 0)
let outsidePointer: { id: number; x: number; y: number; dragged: boolean } | undefined
let dragClickGuard: { x: number; y: number; time: number } | undefined
let dragClickGuardTimer = 0
const {
  swipe, reset: resetSwipe, transform: swipeTransform, settleDuration: swipeSettleDuration,
  preventSwipeClick, listeners: swipeListeners,
} = useAppearanceTabSwipe(activeTab, tabs.length, () => {
  panelTransition.value = undefined
}, index => {
  activeTab.value = index
  if (drawer.value?.querySelector('[role="tablist"]')?.contains(document.activeElement)) void focusActiveTab()
})
const tabPosition = computed(() => activeTab.value - (swipe.value ? swipe.value.offset / swipe.value.width : 0))
function orbitSideStyle(enabled: boolean, progress: number | undefined) {
  const amount = Math.max(0, Math.min(1, progress ?? (enabled ? 1 : 0)))
  return { '--orbit-progress': amount.toFixed(3), '--orbit-fill': `${(amount * 100).toFixed(2)}%` }
}
function orbitPreviewStyle(leftEnabled: boolean, leftProgress: number | undefined, rightEnabled: boolean, rightProgress: number | undefined) {
  const left = Math.max(0, Math.min(1, leftProgress ?? (leftEnabled ? 1 : 0)))
  const right = Math.max(0, Math.min(1, rightProgress ?? (rightEnabled ? 1 : 0)))
  return { '--left-orbit-progress': left.toFixed(3), '--right-orbit-progress': right.toFixed(3) }
}

async function focusActiveTab() {
  await nextTick()
  drawer.value?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
}

function toggle() {
  if (!open.value) dismissSwipe.reset()
  open.value = !open.value
  if (open.value) void focusActiveTab()
  else resetSwipe()
}

function close() {
  if (!open.value) return
  open.value = false
  resetSwipe()
  trigger.value?.focus()
}

function closeOutside(event: MouseEvent) {
  if (!open.value) return
  if (event.detail > 0 && dragClickGuard
    && event.timeStamp - dragClickGuard.time < 300
    && Math.hypot(event.clientX - dragClickGuard.x, event.clientY - dragClickGuard.y) < 6) {
    dragClickGuard = undefined
    window.clearTimeout(dragClickGuardTimer)
    return
  }
  dragClickGuard = undefined
  window.clearTimeout(dragClickGuardTimer)
  const path = event.composedPath()
  if ((container.value && path.includes(container.value)) || (drawer.value && path.includes(drawer.value))) return
  open.value = false
  resetSwipe()
}

function trackOutsidePointerDown(event: PointerEvent) {
  if (!open.value || !event.isPrimary || event.button !== 0) return
  outsidePointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false }
}

function trackOutsidePointerMove(event: PointerEvent) {
  if (outsidePointer?.id !== event.pointerId) return
  if (Math.hypot(event.clientX - outsidePointer.x, event.clientY - outsidePointer.y) >= 8) outsidePointer.dragged = true
}

function trackOutsidePointerUp(event: PointerEvent) {
  if (outsidePointer?.id !== event.pointerId) return
  if (outsidePointer.dragged) {
    const guard = dragClickGuard = { x: event.clientX, y: event.clientY, time: event.timeStamp }
    window.clearTimeout(dragClickGuardTimer)
    dragClickGuardTimer = window.setTimeout(() => {
      if (dragClickGuard === guard) dragClickGuard = undefined
    }, 300)
  }
  outsidePointer = undefined
}

function clearOutsidePointer(event: PointerEvent) {
  if (outsidePointer?.id === event.pointerId) outsidePointer = undefined
}

function selectTab(index: number) {
  resetSwipe()
  if (index === activeTab.value) return
  panelTransition.value = index > activeTab.value ? 'appearance-panel-forward' : 'appearance-panel-backward'
  activeTab.value = index
}

function handleTabKeydown(event: KeyboardEvent) {
  switch (event.key) {
    case 'ArrowLeft':
      selectTab((activeTab.value + tabs.length - 1) % tabs.length)
      break
    case 'ArrowRight':
      selectTab((activeTab.value + 1) % tabs.length)
      break
    case 'Home':
      selectTab(0)
      break
    case 'End':
      selectTab(tabs.length - 1)
      break
    default:
      return
  }
  event.preventDefault()
  void focusActiveTab()
}

onMounted(() => {
  document.addEventListener('pointerdown', trackOutsidePointerDown, true)
  document.addEventListener('pointermove', trackOutsidePointerMove, true)
  document.addEventListener('pointerup', trackOutsidePointerUp, true)
  document.addEventListener('pointercancel', clearOutsidePointer, true)
  document.addEventListener('click', closeOutside, true)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', trackOutsidePointerDown, true)
  document.removeEventListener('pointermove', trackOutsidePointerMove, true)
  document.removeEventListener('pointerup', trackOutsidePointerUp, true)
  document.removeEventListener('pointercancel', clearOutsidePointer, true)
  document.removeEventListener('click', closeOutside, true)
  window.clearTimeout(dragClickGuardTimer)
})
</script>

<template>
  <div ref="container" class="appearance" @keydown.esc.stop="close">
    <button ref="trigger" class="appearance-trigger" type="button" :aria-expanded="open" aria-controls="orbitree-appearance-drawer" @click="toggle">
      <span aria-hidden="true">◐</span> <span class="appearance-label">Оформление</span>
      <span class="appearance-short">Оформление</span>
    </button>
    <Teleport v-if="target" :to="target">
      <div class="appearance-drawer-viewport">
        <Transition name="appearance-drawer-slide" @after-leave="dismissSwipe.reset">
          <div v-if="open" id="orbitree-appearance-drawer" ref="drawer"
            class="appearance-drawer" :class="{ 'appearance-swipe-dismissing': dismissSwipe.dismissing }"
            :style="dismissSwipe.style()" @keydown.esc.stop="close"
            @pointerdown.capture="dismissSwipe.listeners.pointerdown" @pointermove.capture="dismissSwipe.listeners.pointermove"
            @pointerup.capture="dismissSwipe.listeners.pointerup" @pointercancel.capture="dismissSwipe.listeners.pointercancel"
            @lostpointercapture.capture="dismissSwipe.listeners.lostpointercapture" @click.capture="dismissSwipe.preventSwipeClick">
            <div class="appearance-tabs" :class="{ 'appearance-tabs-dragging': swipe && swipe.destination === undefined }"
              :style="{ '--appearance-swipe-duration': swipe ? `${swipeSettleDuration}ms` : '240ms' }"
              role="tablist" aria-label="Оформление" @keydown="handleTabKeydown"
              @click.capture="preventSwipeClick" v-on="swipeListeners">
              <span class="appearance-tab-indicator" :style="{ '--orbitree-tab': tabPosition }" aria-hidden="true"></span>
              <button v-for="(tab, index) in tabs" :id="`appearance-tab-${tab.id}`" :key="tab.id" type="button"
                class="appearance-tab" role="tab" :aria-selected="activeTab === index" :tabindex="activeTab === index ? 0 : -1"
                :aria-controls="`appearance-panel-${tab.id}`" :aria-label="tab.label" v-app-tooltip="tab.label" @click="selectTab(index)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"
                  stroke-linejoin="round" aria-hidden="true">
                  <template v-if="tab.id === 'look'">
                    <path d="M12 3a9 9 0 1 0 0 18h1.1a1.6 1.6 0 0 0 1.1-2.7 1.6 1.6 0 0 1 1.1-2.7H17a4 4 0 0 0 4-4v-.1A9 9 0 0 0 12 3Z" />
                    <path d="M7.5 11h.01M10 7.5h.01M14.4 7.5h.01M17.5 10.6h.01" stroke-width="2.7" />
                  </template>
                  <template v-else-if="tab.id === 'features'">
                    <ellipse cx="12" cy="12" rx="9" ry="3.8" />
                    <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)" />
                    <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-60 12 12)" />
                    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
                  </template>
                  <template v-else>
                    <path d="M4 11h16v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7Zm0 0L3 7l15-4 1 4L4 11Z" />
                    <path d="m7 6 3 3m2-4.3 3 3" />
                  </template>
                </svg>
                <span class="appearance-tab-label" aria-hidden="true">
                  <span class="appearance-tab-label-track"><span class="appearance-tab-label-text">{{ tab.label }}</span></span>
                </span>
              </button>
            </div>
            <div class="appearance-panels" :class="{ 'appearance-panels-dragging': swipe && swipe.destination === undefined }"
              @click.capture="preventSwipeClick" v-on="swipeListeners">
              <Transition v-for="(tab, index) in tabs" :key="tab.id" :name="panelTransition" :css="panelTransition !== undefined">
                <div v-show="activeTab === index || swipe?.index === index" :id="`appearance-panel-${tab.id}`" class="appearance-panel"
                  :class="{ 'appearance-panel-settling': swipe?.destination !== undefined }"
                  :style="{ transform: swipeTransform(index), '--appearance-swipe-duration': `${swipeSettleDuration}ms` }"
                  role="tabpanel" :aria-labelledby="`appearance-tab-${tab.id}`" :inert="activeTab !== index || Boolean(swipe)">
                  <div v-if="tab.id === 'look'" class="appearance-look">
                    <section>
                      <h3>Тема приложения</h3>
                      <div class="appearance-palettes">
                        <button v-for="item in palettes" :key="item.id" type="button" :aria-pressed="palette === item.id" @click="emit('palette', item.id)">
                          <span class="palette-swatch" :data-palette="item.id" aria-hidden="true"></span>
                          <span>{{ item.label }}</span>
                        </button>
                      </div>
                    </section>
                    <section>
                      <h3>Фон холста</h3>
                      <div class="appearance-options">
                        <button v-for="item in backgrounds" :key="item.id" type="button" :aria-pressed="background === item.id" @click="emit('background', item.id)">
                          <span class="background-swatch" :data-background="item.id" aria-hidden="true"></span>
                          <span>{{ item.label }}</span>
                        </button>
                      </div>
                    </section>
                  </div>
                  <div v-else-if="tab.id === 'physics'" class="appearance-physics">
                    <section>
                      <h3>Анимация приоритета</h3>
                      <div class="chain-animation-options priority-options" role="group" aria-label="Анимация приоритета">
                        <button v-for="item in priorityAnimations" :key="item.id" type="button"
                          :aria-pressed="priorityAnimation === item.id" @click="emit('priorityAnimation', item.id)">
                          <span>{{ item.label }}</span>
                          <span class="priority-sample" aria-hidden="true">
                            <ImportancePulse v-if="open && activeTab === index" :level="2" :variant="item.id" />
                          </span>
                        </button>
                      </div>
                    </section>
                    <section>
                      <h3>Связи графа</h3>
                      <label class="appearance-speed">
                        <span>Скорость <span>{{ edgeSpeed }}%</span></span>
                        <input type="range" min="1" max="100" step="1" :value="edgeSpeed" :aria-valuetext="`${edgeSpeed}%`"
                          @input="emit('edgeSpeed', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
                      </label>
                      <div class="chain-animation-options" role="group" aria-label="Стиль связей"
                        :style="{ '--chain-preview-duration': `${edgeAnimationDuration}s` }">
                        <button v-for="item in chainAnimations" :key="item.id" type="button" :aria-pressed="chainAnimation === item.id"
                          @click="emit('chainAnimation', item.id)">
                          <span>{{ item.label }}</span>
                          <svg v-if="item.id === 'standard'" class="standard-chain-preview" :data-palette="palette"
                            :data-background="graphBackground" viewBox="0 0 160 28" preserveAspectRatio="none" aria-hidden="true">
                            <g fill="none" stroke-linecap="round">
                              <path v-for="layer in standardEdgeStrokes" :key="layer.width" d="M 4 14 H 156"
                                :stroke="'var(--standard-preview-track)'"
                                :stroke-width="layer.width" :stroke-opacity="layer.opacity" vector-effect="non-scaling-stroke" />
                            </g>
                          </svg>
                          <span v-else class="chain-animation-preview" :data-animation="item.id" aria-hidden="true"><i></i></span>
                        </button>
                      </div>
                    </section>
                    <section>
                      <h3>Анимация связок</h3>
                      <label class="appearance-speed">
                        <span>Скорость связок <span>{{ linkSpeed }}%</span></span>
                        <input type="range" min="1" max="100" step="1" :value="linkSpeed" :aria-valuetext="`${linkSpeed}%`"
                          @input="emit('linkSpeed', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
                      </label>
                      <div class="chain-animation-options link-animation-options" role="group" aria-label="Анимация перетаскиваемой связки">
                        <button v-for="item in linkAnimations" :key="item.id" type="button" :aria-pressed="linkAnimation === item.id"
                          @click="emit('linkAnimation', item.id)">
                          <span>{{ item.label }}</span>
                          <span class="link-animation-miniature">
                            <LinkAnimation :animation="item.id" :speed="linkSpeed" :active="open && activeTab === index" miniature :color-key="colorKey" />
                          </span>
                        </button>
                      </div>
                    </section>
                    <section>
                      <h3>Анимация удаления</h3>
                      <div class="chain-animation-options deletion-options" role="group" aria-label="Анимация удаления групп и заметок">
                        <button v-for="item in deletionAnimations" :key="item.id" type="button"
                          :aria-pressed="deletionAnimation === item.id" @click="emit('deletionAnimation', item.id)">
                          <span>{{ item.label }}</span>
                          <DeletionPreview :kind="item.id" :active="open && activeTab === index && !swipe" :color-key="colorKey" />
                        </button>
                      </div>
                    </section>
                  </div>
                  <div v-else-if="tab.id === 'features'" class="appearance-features">
                    <div>
                      <NoteHint class="feature-hint tooltip-setting-hint" always text="Отображает подсказки по всему приложению">
                      <label class="appearance-toggle">
                        <input type="checkbox" role="switch" :checked="tooltipsEnabled" @change="emit('tooltipsEnabled', ($event.currentTarget as HTMLInputElement).checked)">
                        <span class="appearance-switch-track" aria-hidden="true"></span>
                        <span>Подсказки</span>
                      </label>
                      </NoteHint>
                    </div>
                    <div>
                      <NoteHint class="feature-hint" :disabled="!tooltipsEnabled" text="Придаёт небольшое движение в пространстве группам и заметкам">
                      <label class="appearance-toggle">
                        <input type="checkbox" role="switch" :checked="breathing" @change="emit('breathing', ($event.currentTarget as HTMLInputElement).checked)">
                        <span class="appearance-switch-track" aria-hidden="true"></span>
                        <span>Дыхание графа</span>
                      </label>
                      </NoteHint>
                      <Transition name="dropdownOpacity">
                        <div v-show="breathing" :inert="!breathing" class="dropdown-opacity appearance-speed-dropdown appearance-speed-dropdown-below">
                          <label class="appearance-speed">
                            <span>Размах <span>{{ breathingStrength }}%</span></span>
                            <input type="range" min="0" max="100" step="1" :value="breathingStrength" :aria-valuetext="`${breathingStrength}%`"
                              @input="emit('breathingStrength', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
                          </label>
                        </div>
                      </Transition>
                    </div>
                    <div>
                      <NoteHint class="feature-hint" :disabled="!tooltipsEnabled" text="Создаёт вокруг групп и заметок магнитное поле, которое мягко отталкивает соседние объекты.">
                      <label class="appearance-toggle">
                        <input type="checkbox" role="switch" :checked="magneticField" @change="emit('magneticField', ($event.currentTarget as HTMLInputElement).checked)">
                        <span class="appearance-switch-track" aria-hidden="true"></span>
                        <span>Магнитное поле</span>
                      </label>
                      </NoteHint>
                    </div>
                    <div>
                      <NoteHint class="feature-hint" :disabled="!tooltipsEnabled" text="Холст становится бесконечным не имея границ">
                      <label class="appearance-toggle">
                        <input type="checkbox" role="switch" :checked="infiniteCanvas" @change="emit('infiniteCanvas', ($event.currentTarget as HTMLInputElement).checked)">
                        <span class="appearance-switch-track" aria-hidden="true"></span>
                        <span>Бесконечный холст</span>
                      </label>
                      </NoteHint>
                    </div>
                    <div v-if="orbitAvailable">
                      <NoteHint class="feature-hint" :disabled="!tooltipsEnabled" text="Орбита помогает закреплять группы и заметки">
                      <label class="appearance-toggle orbit-setting">
                        <input type="checkbox" role="switch" :checked="orbitEnabled" :disabled="orbitBusy" @change="emit('orbitEnabled', ($event.currentTarget as HTMLInputElement).checked)">
                        <span class="appearance-switch-track" aria-hidden="true"></span>
                        <span>Орбита для закрепления групп и заметок</span>
                      </label>
                      </NoteHint>
                      <Transition name="dropdownOpacity">
                        <div v-if="orbitEnabled" class="orbit-side-options">
                          <div class="orbit-side-preview" :style="orbitPreviewStyle(orbitLeft, orbitLeftProgress, orbitRight, orbitRightProgress)"
                            role="img" aria-label="Дуги левой и правой орбиты с точками закрепления по краям холста">
                            <svg viewBox="0 0 600 200" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                              <path class="orbit-preview-path orbit-preview-left" d="M50 20 C76 64 76 136 50 180" />
                              <path class="orbit-preview-path orbit-preview-right" d="M550 20 C524 64 524 136 550 180" />
                              <g class="orbit-preview-anchors orbit-preview-left">
                                <circle cx="57" cy="34" r="4.5"/><circle cx="66" cy="66" r="4.5"/><circle cx="69.5" cy="100" r="4.5"/><circle cx="66" cy="134" r="4.5"/><circle cx="57" cy="166" r="4.5"/>
                              </g>
                              <g class="orbit-preview-anchors orbit-preview-right">
                                <circle cx="543" cy="34" r="4.5"/><circle cx="534" cy="66" r="4.5"/><circle cx="530.5" cy="100" r="4.5"/><circle cx="534" cy="134" r="4.5"/><circle cx="543" cy="166" r="4.5"/>
                              </g>
                              <circle class="orbit-preview-group" cx="300" cy="100" r="34" />
                              <text class="orbit-preview-label" x="300" y="104" text-anchor="middle">Группа</text>
                            </svg>
                          </div>
                          <div class="orbit-side-buttons">
                            <button type="button" class="orbit-side-button" :style="orbitSideStyle(orbitLeft, orbitLeftProgress)" :aria-pressed="orbitLeft"
                              :disabled="orbitBusy || (orbitLeft && !orbitRight)" @click="emit('orbitSide', 'left', !orbitLeft)">
                              <span>Левая орбита</span>
                            </button>
                            <button type="button" class="orbit-side-button" :style="orbitSideStyle(orbitRight, orbitRightProgress)" :aria-pressed="orbitRight"
                              :disabled="orbitBusy || (orbitRight && !orbitLeft)" @click="emit('orbitSide', 'right', !orbitRight)">
                              <span>Правая орбита</span>
                            </button>
                          </div>
                        </div>
                      </Transition>
                    </div>
                  </div>
                </div>
              </Transition>
            </div>
            <div v-if="error" class="appearance-error" role="status">{{ error }}</div>
          </div>
        </Transition>
      </div>
    </Teleport>
  </div>
</template>

<style>
@property --orbitree-tab {
  syntax: '<number>';
  inherits: false;
  initial-value: 0;
}
</style>

<style scoped>
.appearance-drawer-viewport {
  position: absolute;
  z-index: 25;
  inset: 0;
  pointer-events: none;
}

.appearance-drawer {
  --drawer-offscreen: translateX(100%);
  --drawer-safe-left: 0px;
  --drawer-safe-right: var(--app-safe-right, 0px);
  position: absolute;
  inset-block: 0;
  right: 0;
  width: min(400px, 100%);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  pointer-events: auto;
  -webkit-user-select: none;
  user-select: none;
  border-left: 2px solid var(--border);
  background: var(--surface);
  box-shadow: 0 10px 28px #0005;
}

.appearance-tabs {
  position: relative;
  display: flex;
  flex: none;
  margin: 14px calc(16px + var(--drawer-safe-right)) 8px calc(16px + var(--drawer-safe-left));
  padding: 4px;
  border: 2px solid var(--border);
  border-radius: 999px;
  isolation: isolate;
  touch-action: pan-y;
}

.appearance-tab-indicator {
  position: absolute;
  inset: 4px auto 4px 4px;
  width: calc((100% - 8px) / 3);
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 18%, var(--active));
  transform: translateX(calc(var(--orbitree-tab) * 100%));
  pointer-events: none;
  z-index: -1;
}

@media (prefers-reduced-motion: no-preference) {
  .appearance-tabs:not(.appearance-tabs-dragging) .appearance-tab-indicator {
    transition: --orbitree-tab var(--appearance-swipe-duration) cubic-bezier(.22,.75,.25,1);
  }

  @supports (width: calc(1px * sin(1rad))) {
    .appearance-tab-indicator {
      /* Stretch halfway between tabs and recover at each tab center. */
      --wave: sin(calc(var(--orbitree-tab) * 180deg));
      --stretch: calc(var(--wave) * var(--wave));
      transform: translateX(calc(var(--orbitree-tab) * 100%))
        scale(calc(1 + .18 * var(--stretch)), calc(1 - .02 * var(--stretch)));
    }
  }
}

.appearance-panels {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.appearance-panel {
  position: absolute;
  inset: 0;
  padding-inline: var(--drawer-safe-left) var(--drawer-safe-right);
  padding-block-end: var(--app-safe-bottom, 0px);
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  background: var(--surface);
}

.appearance-panel:not([inert]) {
  z-index: 1;
}

.appearance-panels-dragging .appearance-panel {
  transition: none;
}

@media (prefers-reduced-motion: no-preference) {
  .appearance-panel-settling {
    transition: transform var(--appearance-swipe-duration) cubic-bezier(.22, .75, .25, 1);
  }

  .appearance-panel-forward-enter-active,
  .appearance-panel-forward-leave-active,
  .appearance-panel-backward-enter-active,
  .appearance-panel-backward-leave-active {
    transition: transform 240ms cubic-bezier(.22, .75, .25, 1);
  }

  .appearance-panel-forward-enter-from,
  .appearance-panel-backward-leave-to {
    transform: translateX(100%);
  }

  .appearance-panel-forward-leave-to,
  .appearance-panel-backward-enter-from {
    transform: translateX(-100%);
  }
}

.appearance-tab {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 48px;
  overflow: clip;
  padding: 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  transition: color 160ms ease;
}

.appearance-tab:last-child {
  border-inline-end: 0;
}

.appearance-tab svg {
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
}

.appearance-tab-label {
  display: none;
  grid-template-columns: 0fr;
  min-width: 0;
  pointer-events: none;
  transition: grid-template-columns 160ms ease-in-out;
}

.appearance-tab-label-track {
  min-width: 0;
}

.appearance-tab-label-text {
  display: block;
  width: max-content;
  padding-inline-start: 6px;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 140ms ease-out;
}

.appearance-tab:hover {
  background: transparent;
  color: var(--text);
}

.appearance-tab[aria-selected="true"] {
  color: color-mix(in srgb, var(--accent) 32%, var(--text));
}

.appearance-tab[aria-selected="true"] .appearance-tab-label {
  grid-template-columns: 1fr;
}

.appearance-tab[aria-selected="true"] .appearance-tab-label-text {
  opacity: 1;
  transition-timing-function: ease-in;
}

.appearance-tab:focus-visible {
  box-shadow: inset 0 0 0 2px var(--accent);
  outline-offset: -3px;
}

.appearance-drawer input:focus-visible { outline: none; box-shadow: none; }
.workspace .appearance-drawer button:focus-visible { outline: none; }

@media (max-width: 600px) {
  .appearance-drawer-viewport {
    overflow: clip;
  }

  .appearance-drawer {
    --drawer-offscreen: translateX(100%);
    --drawer-safe-left: var(--app-safe-left, 0px);
    width: 100%;
    border-left: 0;
    touch-action: pan-y pinch-zoom;
  }

  .appearance-swipe-dismissing.appearance-drawer-slide-leave-to {
    transform: translateX(100%);
  }

  .appearance-panels,
  .appearance-panel {
    touch-action: pan-y pinch-zoom;
  }

  .appearance-panel input[type="range"] {
    touch-action: none;
  }
}

@media (max-width: 450px) {
  .appearance-tab-label {
    display: none;
  }
}

.appearance-look,
.appearance-features,
.appearance-physics {
  display: grid;
  gap: 9px;
  padding: 16px;
}

.appearance-look h3,
.appearance-physics h3 {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  line-height: 18px;
}

.appearance-physics {
  gap: 0;
  padding-block-start: 8px;
}

.appearance-look > section,
.appearance-physics > section {
  display: grid;
  gap: 9px;
}

.appearance-look > section + section,
.appearance-physics > section + section {
  border-block-start: 2px solid var(--border);
  padding-block-start: 20px;
}

.appearance-look {
  gap: 0;
  padding-block-start: 8px;
}

.appearance-look > section {
  gap: 16px;
}

.appearance-look > section + section {
  margin-block-start: 16px;
  padding-block-start: 16px;
}

.appearance-physics > section {
  gap: 16px;
}

.appearance-physics > section + section {
  margin-block-start: 16px;
  padding-block-start: 16px;
}

.appearance-features {
  gap: 0;
  padding-block-start: 8px;
}

.appearance-look .appearance-palettes button {
  justify-content: flex-start;
  gap: 9px;
  text-align: start;
}

.appearance-look .appearance-options button {
  justify-items: center;
  text-align: center;
}

:is(.appearance-look, .appearance-physics) button[aria-pressed] {
  transition: background-color 140ms ease, border-color 140ms ease;
}

@media (hover: hover) {
  :is(.appearance-look, .appearance-physics) button[aria-pressed="false"]:hover {
    background-color: color-mix(in srgb, var(--active) 50%, var(--surface));
    border-color: color-mix(in srgb, var(--accent) 28%, var(--border));
  }
}

.link-animation-options button,
.deletion-options button {
  min-width: 0;
  overflow-wrap: anywhere;
}

.appearance-physics .priority-options,
.appearance-physics .deletion-options {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.appearance-physics .priority-options button {
  justify-items: center;
  min-width: 0;
  padding-inline: 2px;
  overflow: hidden;
  font-size: 13px;
}
.priority-sample {
  display: block;
  position: relative;
  width: 40px;
  height: 20px;
  box-sizing: border-box;
  border: 2px solid var(--border);
  border-radius: 999px;
  margin: 6px auto;
  background: var(--note-fill, var(--surface));
}
.link-animation-miniature,
.deletion-preview {
  height: 28px;
}

.link-animation-miniature {
  display: block;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  border-radius: 999px;
}

.appearance-physics .chain-animation-preview {
  width: 100%;
}

.standard-chain-preview {
  --standard-preview-track: var(--accent);
  display: block;
  width: 100%;
  height: 28px;
}

.appearance-physics .chain-animation-preview[data-animation="dashed"]::before {
  --chain-dash-step: 11px;
  left: 0;
  right: 0;
  background: repeating-linear-gradient(90deg, var(--accent) 0 5px, transparent 5px var(--chain-dash-step));
  background-size: var(--chain-dash-step) 100%;
  background-position: 0 0;
}

.appearance-physics .chain-animation-preview[data-animation="dashed"] i {
  display: none;
}

.appearance-physics .chain-animation-preview[data-animation="pulse"]::before {
  background: var(--edge);
  filter: none;
}

.appearance-physics .chain-animation-preview[data-animation="pulse"] i {
  inset: 13px auto auto 0;
  width: 50%;
  height: 2px;
  border-radius: 999px;
  opacity: .9;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--secondary) 55%, transparent) 34%, var(--secondary) 45%, color-mix(in srgb, var(--accent) 78%, white 22%) 53%, var(--accent) 62%, color-mix(in srgb, var(--secondary) 55%, transparent) 72%, transparent);
  box-shadow: none;
}

@media (prefers-reduced-motion: no-preference) {
  .appearance-physics .chain-animation-preview[data-animation="dashed"]::before {
    animation: chain-preview-dashes var(--chain-preview-duration) linear infinite;
  }

  .appearance-physics .chain-animation-preview[data-animation="pulse"] i {
    animation: chain-preview-pulse var(--chain-preview-duration) linear infinite;
  }
}

@keyframes chain-preview-dashes {
  to { background-position: var(--chain-dash-step) 0; }
}

@keyframes chain-preview-pulse {
  0% { transform: translateX(-110%); opacity: 0; }
  12%, 88% { opacity: 1; }
  100% { transform: translateX(270%); opacity: 0; }
}

.appearance-drawer > .appearance-error {
  padding-inline: 16px;
}

.appearance-speed-dropdown {
  --dropdown-opacity-height: 48px;
  line-height: 18px;
}

.appearance-speed-dropdown input {
  height: 16px;
}

.appearance-speed-dropdown-below {
  padding-block-start: 9px;
}

.appearance-features > div + div {
  border-block-start: 2px solid var(--border);
  margin-block-start: 16px;
  padding-block-start: 16px;
}

.feature-hint { display: flex; width: 100%; justify-self: stretch; }
.orbit-side-options { display: flex; flex-direction: column; gap: 10px; padding: 14px 0 4px; }
.orbit-side-preview { width: 100%; aspect-ratio: 2.8 / 1; min-height: 132px; max-height: 210px; overflow: hidden; border: 2px solid var(--border); border-radius: 16px; background: color-mix(in srgb, var(--canvas) 82%, var(--surface)); }
.orbit-side-preview svg { display: block; width: 100%; height: 100%; }
.orbit-preview-path { fill: none; stroke: var(--accent); stroke-width: 1.4; transition: none; }
.orbit-preview-left { opacity: calc(var(--left-orbit-progress) * .62); }
.orbit-preview-right { opacity: calc(var(--right-orbit-progress) * .62); }
.orbit-preview-anchors { fill: var(--canvas); stroke: var(--accent); stroke-width: 1.2; }
.orbit-preview-anchors.orbit-preview-left { opacity: calc(var(--left-orbit-progress) * .68); }
.orbit-preview-anchors.orbit-preview-right { opacity: calc(var(--right-orbit-progress) * .68); }
.orbit-preview-group { fill: color-mix(in srgb, var(--topic) 78%, var(--surface)); stroke: var(--topic-open-border); stroke-width: 2; }
.orbit-preview-label { fill: var(--text); font-family: inherit; font-size: 14px; }
.orbit-side-buttons { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.orbit-side-button { --orbit-fill: 0%; display: flex; min-width: 0; min-height: 46px; align-items: center; justify-content: center; padding: 8px; border: 2px solid color-mix(in srgb, var(--accent) var(--orbit-fill), var(--border)); border-radius: 999px; background: color-mix(in srgb, var(--active) var(--orbit-fill), var(--surface)); color: color-mix(in srgb, var(--text) var(--orbit-fill), var(--muted)); font-size: 13px; line-height: 16px; }
.orbit-side-button:disabled { cursor: default; }
@media (hover: hover) { .orbit-side-button:not(:disabled):hover { filter: brightness(1.08); } }
.feature-hint .appearance-toggle { width: 100%; }

.appearance-features .appearance-toggle {
  position: relative;
  grid-template-columns: 34px minmax(0, 1fr);
  gap: 12px;
  padding-inline: 0;
  cursor: pointer;
}

.appearance-toggle input[role="switch"] {
  position: absolute;
  inset-inline-start: 0;
  width: 34px;
  height: 18px;
  opacity: 0;
  cursor: inherit;
}

.appearance-switch-track {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  height: 18px;
  padding: 2px;
  border: 0;
  border-radius: 100px;
  background: color-mix(in srgb, var(--muted) 24%, var(--surface));
  transition: background-color 140ms ease;
}

.appearance-switch-track::before {
  content: '';
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--muted);
  transition: background-color 140ms ease, transform 140ms ease;
}

.appearance-toggle input:checked + .appearance-switch-track {
  background: color-mix(in srgb, var(--accent) 45%, var(--surface));
}

.appearance-toggle input:checked + .appearance-switch-track::before {
  background: var(--accent);
  transform: translateX(16px);
}


.appearance-drawer-slide-enter-active,
.appearance-drawer-slide-leave-active {
  transition: transform 280ms cubic-bezier(.22, .75, .25, 1);
}

.appearance-drawer-slide-leave-active {
  pointer-events: none;
}

.appearance-drawer-slide-enter-from,
.appearance-drawer-slide-leave-to {
  transform: var(--drawer-offscreen);
}
</style>
