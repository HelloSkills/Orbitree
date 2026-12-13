<script setup lang="ts">
import { topicTitleStyle } from './groupTitleStyle'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { orbitAnchors, orbitPath, orbitPointAt, orbitHitDistance, type OrbitFootprint, type OrbitItem } from './orbit'
import CompletionMark from './CompletionMark.vue'
import ImportancePulse from './ImportancePulse.vue'
import SmoothRing from './SmoothRing.vue'
import OrbitDust from './OrbitDust.vue'

const props = defineProps<{ side?: 'left' | 'right'; incomingDragId?: string; slotOffset?: number; items: (OrbitItem | null)[]; graphDragging: boolean; graphDragId?: string; breathing: boolean; openTopicIds: ReadonlySet<string>; flightVisuals?: Record<string, { dockOpacity: number }>; transferBusy?: boolean; swapIds?: string[]; addPulse?: { id: string; key: number } | null }>()
const emit = defineEmits<{
  select: [id: string]
  drop: [id: string, slot: number | null, point: { x: number; y: number } | OrbitFootprint]
  addNote: [id: string, event: MouseEvent]
  remove: [id: string]
  dragMove: [id: string, point: OrbitFootprint]
  dragEnd: []
  formation: [side: 'left' | 'right', progress: number]
}>()
const scroller = ref<HTMLElement>()
const rail = ref<HTMLElement>()
const dust = ref<InstanceType<typeof OrbitDust>>()
const dustFormation = ref(1)
const anchors = ref<HTMLElement[]>([])
const hover = ref<number | null>(null)
const dragPoint = ref<{ x: number; y: number } | null>(null)
const drag = ref<{ id: string; pointer: number; startX: number; startY: number; x: number; y: number; moved: boolean; offsetX: number; offsetY: number; width: number; height: number; background: string; borderColor: string; color: string; font: string; success: string; badgeBackground: string; ringColor: string }>()
const active = computed(() => Boolean(drag.value?.moved || props.incomingDragId) || (props.graphDragging && (props.items.some(item => !item) || props.openTopicIds.has(props.graphDragId ?? ''))))
const ghost = computed(() => props.items.find(item => item?.id === drag.value?.id))
watch(() => props.transferBusy, (busy, wasBusy) => {
  if (wasBusy && !busy && drag.value?.moved) { drag.value = undefined; clearHover() }
})
const attraction = computed(() => {
  const slot = hover.value
  // Show attraction from the canvas or the opposite orbit, never for a
  // reorder within this orbit.
  const movingId = props.incomingDragId ?? (props.graphDragging ? props.graphDragId : undefined)
  const pointer = dragPoint.value
  if (slot === null || !movingId || !pointer || props.items[slot]?.id === movingId) return null
  const graphNode = Array.from(document.querySelectorAll<HTMLElement>('.vue-flow__node[data-id]'))
    .find(element => element.dataset.id === movingId)
  const sourceCard = Array.from(document.querySelectorAll<HTMLElement>('[data-orbit-drag-id]')).find(element => element.dataset.orbitDragId === movingId)
    ?? graphNode?.querySelector<HTMLElement>('.topic-node, .note-node')
    ?? Array.from(document.querySelectorAll<HTMLElement>('[data-orbit-id]')).find(element => element.dataset.orbitId === movingId)
  const sourceBounds = sourceCard?.getBoundingClientRect()
  const targetBounds = anchors.value[slot]?.getBoundingClientRect()
  if (!sourceBounds || !targetBounds) return null
  const isTopic = sourceCard?.matches('.topic-node, .orbit-topic')
  const onOrbit = sourceCard?.matches('.orbit-card')
  const outlineRadius = isTopic ? sourceBounds.width / 2
    : sourceBounds.width * (onOrbit ? 92 / 146 : 116 / 166) / 2
  return {
    sourceX: sourceBounds.left + sourceBounds.width / 2,
    sourceY: sourceBounds.top + sourceBounds.height / 2,
    targetX: targetBounds.left + targetBounds.width / 2,
    targetY: targetBounds.top + targetBounds.height / 2,
    radius: sourceBounds.width / 2,
    radiusY: sourceBounds.height / 2,
    outlineRadius,
    color: getComputedStyle(rail.value ?? sourceCard ?? document.documentElement).getPropertyValue('--accent').trim() || '#b59aff',
  }
})
function getAnchorCenter(index: number) {
  const bounds = anchors.value[index]?.querySelector('.orbit-card')?.getBoundingClientRect()
  return bounds ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 } : undefined
}
function getAnchorSize(index: number) {
  return anchors.value[index]?.querySelector('.orbit-card')?.getBoundingClientRect().width
}

function hitTest(card: OrbitFootprint, graphItemId?: string) {
  const { x, y, width, height } = card
  const bounds = scroller.value?.getBoundingClientRect()
  if (!bounds || x + width / 2 + 48 < bounds.left || x - width / 2 - 48 > bounds.right || y + height / 2 < bounds.top || y - height / 2 > bounds.bottom) {
    hover.value = null
    dragPoint.value = null
    return null
  }
  if (y > bounds.bottom - 35) scroller.value!.scrollTop += 12
  else if (y < bounds.top + 35) scroller.value!.scrollTop -= 12
  let nearest: number | null = null
  let distance = Infinity
  anchors.value.forEach((element, index) => {
    if (!element) return
    const box = element.getBoundingClientRect()
    const cy = box.top + box.height / 2
    if (cy < bounds.top || cy > bounds.bottom) return
    const next = orbitHitDistance(card, box.left + box.width / 2, cy)
    if (next < distance) { distance = next; nearest = index }
  })
  if (nearest !== null && graphItemId && props.items[nearest] && props.items[nearest]?.id !== graphItemId) nearest = null
  hover.value = nearest
  dragPoint.value = nearest === null ? null : { x, y }
  return nearest
}
function clearHover() { hover.value = null; dragPoint.value = null }
function finishDrag(id: string) {
  if (drag.value?.id === id) drag.value = undefined
  clearHover()
}
function getOrbitPoint(index: number) {
  const bounds = rail.value?.getBoundingClientRect()
  if (!bounds) return
  const point = orbitPointAt(index)
  return { x: bounds.left + (props.side === 'right' ? 210 - point.x : point.x) * bounds.width / 210, y: bounds.top + point.y * bounds.height / 700 }
}
function releaseFrame(progress: number, time: number) { dust.value?.releaseFrame(progress, time) }
function assemble() { return dust.value?.assemble() }
function updateFormation(progress: number) {
  dustFormation.value = progress
  emit('formation', props.side ?? 'left', progress)
}
defineExpose({ hitTest, clearHover, finishDrag, getAnchorCenter, getAnchorSize, getOrbitPoint, releaseFrame, assemble })

function start(event: PointerEvent, item: OrbitItem) {
  if (props.transferBusy) return
  if (event.button !== 0 || (event.target as Element).closest('.orbit-action, .orbit-release')) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const card = event.currentTarget as HTMLElement
  const bounds = card.getBoundingClientRect()
  const appearance = getComputedStyle(card)
  drag.value = {
    id: item.id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
    x: event.clientX, y: event.clientY, moved: false,
    offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top,
    width: bounds.width, height: bounds.height, background: appearance.backgroundColor,
    borderColor: appearance.borderColor, color: appearance.color, font: appearance.font,
    success: appearance.getPropertyValue('--success').trim(),
    ringColor: getComputedStyle(card.querySelector('.smooth-ring circle') ?? card).stroke,
    badgeBackground: getComputedStyle(card.querySelector('.orbit-completion-badge') ?? card).backgroundColor,
  }
}
function draggedCard(event: PointerEvent) {
  const { offsetX, offsetY, width, height } = drag.value!
  return { x: event.clientX - offsetX + width / 2, y: event.clientY - offsetY + height / 2, width, height }
}
function move(event: PointerEvent) {
  if (!drag.value || event.pointerId !== drag.value.pointer) return
  drag.value.x = event.clientX; drag.value.y = event.clientY
  drag.value.moved ||= Math.hypot(event.clientX - drag.value.startX, event.clientY - drag.value.startY) > 6
  if (drag.value.moved) {
    emit('dragMove', drag.value.id, draggedCard(event))
  }
}
function finish(event: PointerEvent) {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) return
  if (current.moved) {
    emit('drop', current.id, null, draggedCard(event))
    emit('dragEnd')
    void nextTick(() => {
      if (!props.transferBusy) { drag.value = undefined; clearHover() }
    })
    return
  }
  emit('select', current.id)
  drag.value = undefined; clearHover()
  emit('dragEnd')
}
function cancel() { drag.value = undefined; clearHover(); emit('dragEnd') }
function release(item: OrbitItem, event: MouseEvent) {
  const bounds = scroller.value!.getBoundingClientRect()
  const card = (event.currentTarget as HTMLElement).closest('.orbit-card')!.getBoundingClientRect()
  emit('drop', item.id, null, { x: props.side === 'right' ? bounds.left - 140 : bounds.right + 140, y: card.top + card.height / 2 })
}
onBeforeUnmount(cancel)
</script>

<template>
  <aside class="orbit-dock" :class="{ 'orbit-dock-right': side === 'right', 'orbit-active': active, 'orbit-breathing': breathing, 'orbit-graph-drag': graphDragging, 'orbit-actions-disabled': transferBusy }" :aria-label="side === 'right' ? 'Правая орбита: пять закрепов' : 'Левая орбита: пять закрепов'">
    <div ref="scroller" class="orbit-scroll">
      <div ref="rail" class="orbit-rail">
        <div class="orbit-structure" :style="{ opacity: dustFormation }">
        <svg class="orbit-curve" viewBox="0 0 210 700" aria-hidden="true">
          <path class="orbit-halo" :d="orbitPath" />
          <path class="orbit-line" :d="orbitPath" />
        </svg>
        <div class="orbit-rocks" :style="{ '--orbit-path': `path('${orbitPath}')` }" aria-hidden="true">
          <i v-for="index in 22" :key="index" :style="{ '--rock-offset': `${(index % 5 - 2) * 7}px`, '--rock-size': `${2 + index % 4}px`, animationDelay: `${-index * 1.7}s`, animationDuration: `${18 + index % 7 * 3}s` }" />
        </div>
        <div v-for="(point, index) in orbitAnchors" :key="index" :ref="element => { if (element) anchors[index] = element as HTMLElement }"
          class="orbit-anchor" :data-orbit-slot="index + (slotOffset ?? 0)" :class="{ 'orbit-hover': active && hover === index, 'orbit-swap-target': drag?.moved && hover === index && items[index] && drag.id !== items[index]?.id, 'orbit-filled': items[index], 'orbit-source': drag?.moved && drag.id === items[index]?.id, 'orbit-focus-anchor': openTopicIds.has(items[index]?.id ?? '') }"
          :style="{ left: `${side === 'right' ? 210 - point.x : point.x}px`, top: `${point.y}px` }">
          <template v-if="items[index]">
            <div class="orbit-card" :class="[`orbit-${items[index]!.kind}`, { 'orbit-transfer-hidden': swapIds?.includes(items[index]!.id), 'orbit-completed': items[index]!.completed, 'orbit-chain-active': openTopicIds.has(items[index]!.id) }]"
              :style="{ opacity: flightVisuals?.[items[index]!.id]?.dockOpacity ?? (openTopicIds.has(items[index]!.id) ? 0.16 : undefined), transition: 'border-color 200ms, box-shadow 180ms ease-out' }"
              role="button" tabindex="0" :aria-label="`Закреп: ${items[index]!.title}.${items[index]!.completed ? ' Завершено.' : ''}${items[index]!.hasImage ? ' Есть скриншот.' : ''}${items[index]!.subtaskCount ? ` Подзадачи: ${items[index]!.completedSubtaskCount ?? 0} из ${items[index]!.subtaskCount}.` : ''} Перетащите для перестановки или возврата на поле`"
              :aria-expanded="items[index]!.kind === 'topic' ? openTopicIds.has(items[index]!.id) : undefined"
              :data-orbit-id="items[index]!.id" @pointerdown="start($event, items[index]!)" @pointermove="move" @pointerup="finish" @pointercancel="cancel"
              @keydown.enter.self.prevent="emit('select', items[index]!.id)" @keydown.space.self.prevent="emit('select', items[index]!.id)"
              @keydown.up.self.prevent="emit('drop', items[index]!.id, index - 1, { x: 0, y: 0 })" @keydown.down.self.prevent="emit('drop', items[index]!.id, index + 1, { x: 0, y: 0 })">
              <SmoothRing v-if="items[index]!.kind === 'topic'" :diameter="92" :thickness="2" />
              <ImportancePulse v-if="items[index]!.importance" :level="items[index]!.importance" />
              <span v-if="items[index]!.kind === 'topic' && addPulse?.id === items[index]!.id" :key="addPulse.key" class="orbit-add-ripple" aria-hidden="true">
                <SmoothRing :diameter="106" :thickness="2" />
              </span>
              <span v-if="items[index]!.kind === 'topic'" class="topic-text orbit-topic-text">
                <span class="topic-label" :style="topicTitleStyle(items[index]!.title)">{{ items[index]!.title }}</span>
                <small>{{ items[index]!.count }} заметок</small>
              </span>
              <span v-else class="orbit-note-content" :class="{ 'has-image': items[index]!.hasImage, 'has-list': items[index]!.subtaskCount }">
                <span class="orbit-content-icon" :class="{ 'is-visible': items[index]!.hasImage }" aria-hidden="true">
                  <svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1.8" /><circle cx="5" cy="6" r="1.1" /><path d="m2.5 11 3.2-3 2.2 2 2-1.6 3.6 3.1" /></svg>
                </span>
                <span class="orbit-content-icon" :class="{ 'is-visible': items[index]!.subtaskCount }" aria-hidden="true">
                  <svg viewBox="0 0 16 16"><path d="m1.5 4 1.2 1.2 2-2.2M7 4h7M1.5 8l1.2 1.2 2-2.2M7 8h7M1.5 12l1.2 1.2 2-2.2M7 12h7" /></svg>
                </span>
                <span class="orbit-card-title">{{ items[index]!.title }}</span>
                <span v-if="items[index]!.subtaskCount" class="orbit-content-tooltip" role="tooltip">
                  Подзадачи · {{ items[index]!.completedSubtaskCount ?? 0 }} из {{ items[index]!.subtaskCount }}
                </span>
              </span>
              <span v-if="items[index]!.completed" class="orbit-completion-badge" aria-hidden="true"><SmoothRing /><CompletionMark /></span>
              <button v-if="items[index]!.kind === 'topic'" type="button" class="topic-add-note orbit-action orbit-add-note" :aria-label="`Добавить заметку в ${items[index]!.title}`"
                v-app-tooltip="'Добавить заметку'" @pointerdown.stop @mousedown.stop @click.stop="emit('addNote', items[index]!.id, $event)">
                <SmoothRing :diameter="30" /><span class="node-add-icon" aria-hidden="true"></span>
              </button>
              <button type="button" class="node-delete-action orbit-action" :class="items[index]!.kind === 'topic' ? 'topic-delete-action orbit-delete-topic' : 'note-delete-action orbit-delete-note'"
                :aria-label="items[index]!.kind === 'topic' ? `Удалить группу ${items[index]!.title}` : `Удалить заметку ${items[index]!.title}`"
                v-app-tooltip="items[index]!.kind === 'topic' ? 'Удалить группу' : 'Удалить заметку'" @pointerdown.stop @mousedown.stop @click.stop="emit('remove', items[index]!.id)">
                <SmoothRing :diameter="28" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
              </button>
              <button type="button" class="node-delete-action orbit-release" :aria-label="`Вернуть ${items[index]!.title} на поле`" v-app-tooltip="'Вернуть на поле'" @pointerdown.stop @click.stop="release(items[index]!, $event)">
                <SmoothRing :diameter="28" />
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6" /></svg>
              </button>
            </div>
          </template>
          <span v-else class="orbit-empty" :aria-label="`Свободное место ${index + 1}`"><SmoothRing :diameter="16" /></span>
        </div>
        </div>
        <OrbitDust ref="dust" :attraction="attraction" @formation="updateFormation" />
      </div>
    </div>
    <Teleport to="body">
      <div v-if="drag?.moved && ghost" class="orbit-card orbit-drag-ghost" :class="`orbit-${ghost.kind}`" :data-orbit-drag-id="ghost.id" aria-hidden="true"
        :style="{ left: `${drag.x - drag.offsetX}px`, top: `${drag.y - drag.offsetY}px`, width: `${drag.width}px`, height: `${drag.height}px`, background: drag.background, borderColor: drag.borderColor, color: drag.color, font: drag.font, '--ring-color': drag.ringColor }">
        <SmoothRing v-if="ghost.kind === 'topic'" :diameter="92" :thickness="2" />
        <ImportancePulse v-if="ghost.importance" :level="ghost.importance" />
        <span v-if="ghost.kind === 'topic'" class="topic-text orbit-topic-text">
          <span class="topic-label" :style="topicTitleStyle(ghost.title)">{{ ghost.title }}</span>
          <small>{{ ghost.count }} заметок</small>
        </span>
        <span v-else class="orbit-note-content" :class="{ 'has-image': ghost.hasImage, 'has-list': ghost.subtaskCount }">
          <span class="orbit-content-icon" :class="{ 'is-visible': ghost.hasImage }" aria-hidden="true">
            <svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1.8" /><circle cx="5" cy="6" r="1.1" /><path d="m2.5 11 3.2-3 2.2 2 2-1.6 3.6 3.1" /></svg>
          </span>
          <span class="orbit-content-icon" :class="{ 'is-visible': ghost.subtaskCount }" aria-hidden="true">
            <svg viewBox="0 0 16 16"><path d="m1.5 4 1.2 1.2 2-2.2M7 4h7M1.5 8l1.2 1.2 2-2.2M7 8h7M1.5 12l1.2 1.2 2-2.2M7 12h7" /></svg>
          </span>
          <span class="orbit-card-title">{{ ghost.title }}</span>
        </span>
        <span v-if="ghost.completed" class="orbit-completion-badge" :style="{ color: drag.success, background: drag.badgeBackground }"><SmoothRing /><CompletionMark /></span>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.orbit-dock { position: absolute; z-index: 8; inset: 0 auto 0 16px; width: 210px; max-width: 24%; pointer-events: none; }
.orbit-dock-right { left: auto; right: 16px; }
.orbit-dock-right .orbit-curve, .orbit-dock-right .orbit-rocks, .orbit-dock-right :deep(.orbit-dust) { transform: scaleX(-1); }
.orbit-dock-right .orbit-card .orbit-release { right: auto; left: -14px; }
.orbit-dock-right .orbit-release > svg:not(.smooth-ring) { transform: scaleX(-1); }
.orbit-structure { position: absolute; inset: 0; z-index: 1; }
.orbit-scroll { height: 100%; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--muted) 14%, transparent) transparent; pointer-events: none; display: flex; flex-direction: column; }
.orbit-card { pointer-events: auto; }
.orbit-chain-active { opacity: .16; border-color: var(--accent) !important; box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 25%, transparent), 0 0 22px color-mix(in srgb, var(--accent) 24%, transparent); }
.orbit-graph-drag .orbit-card { pointer-events: none; }
.orbit-rail { position: relative; flex: 0 0 700px; width: 210px; margin: auto 0; }
.orbit-curve { position: absolute; inset: 0; width: 210px; height: 700px; overflow: visible; pointer-events: none; }
.orbit-line, .orbit-halo { fill: none; stroke: var(--accent); transition: opacity 350ms; }
.orbit-line { stroke-width: 1; opacity: .22; }
.orbit-halo { stroke-width: 8; opacity: .025; filter: blur(4px); }
.orbit-breathing .orbit-curve { animation: orbit-breathe 6s ease-in-out infinite; }
.orbit-active .orbit-line { opacity: .58; stroke-width: 1.4; }
.orbit-active .orbit-halo { opacity: .09; }
.orbit-rocks { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 500ms; }
.orbit-active .orbit-rocks { opacity: .48; }
.orbit-rocks i { position: absolute; width: var(--rock-size); height: calc(var(--rock-size) * .75); background: var(--muted); border-radius: 35% 65% 45% 28%; offset-path: var(--orbit-path); offset-rotate: auto; translate: var(--rock-offset) 0; animation: orbit-rock-travel linear infinite alternate paused; }
.orbit-active .orbit-rocks i { animation-play-state: running; }
.orbit-anchor { position: absolute; width: 154px; height: 110px; transform: translate(-50%, -50%); display: grid; place-items: center; }
.orbit-empty { display: grid; place-items: center; width: 16px; height: 16px; border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); border-radius: 50%; background: color-mix(in srgb, var(--canvas) 35%, transparent); opacity: .55; transition: all 200ms; }
.orbit-active .orbit-empty { opacity: .7; }
.orbit-hover .orbit-empty { width: 32px; height: 32px; opacity: 1; background: color-mix(in srgb, var(--accent) 14%, var(--canvas)); border-color: var(--accent); box-shadow: 0 0 24px color-mix(in srgb, var(--accent) 18%, transparent); }
.orbit-card { position: relative; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 146px; height: 52px; padding: 8px 10px; border: 2px solid var(--node-border); border-radius: 26px; background: color-mix(in srgb, var(--note-fill) 85%, transparent); color: var(--text); font: inherit; font-size: 12px; cursor: grab; touch-action: none; user-select: none; box-shadow: 0 3px 20px #0002; transition: border-color 200ms, opacity 200ms; }
.orbit-topic { width: 92px; height: 92px; border-radius: 50%; background: color-mix(in srgb, var(--topic) 85%, transparent); border-color: var(--topic-open-border); }
.orbit-topic { --ring-color: var(--node-border, var(--border)); border-color: transparent !important; }
.orbit-topic.orbit-completed { --ring-color: var(--success); }
.orbit-topic.orbit-chain-active { --ring-color: var(--accent); }
.orbit-empty { position: relative; --ring-color: color-mix(in srgb, var(--accent) 35%, transparent); border-color: transparent !important; }
.orbit-hover .orbit-empty { --ring-color: var(--accent); }
.orbit-note-content { position: relative; display: flex; flex: 0 0 32px; align-items: center; justify-content: center; gap: 0; width: 100%; min-width: 0; height: 32px; }
.orbit-content-icon { display: grid; place-items: center; flex: none; width: 0; height: 14px; margin-right: 0; overflow: hidden; opacity: 0; transform: scale(.72); transform-origin: center; transition: width 240ms ease, margin-right 240ms ease, opacity 180ms ease, transform 240ms cubic-bezier(.2,.7,.25,1); }
.orbit-content-icon.is-visible { width: 14px; margin-right: 4px; opacity: 1; transform: scale(1); }
.orbit-content-icon svg { display: block; width: 14px; height: 14px; fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.orbit-card-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; flex: 0 1 auto; width: auto; min-width: 0; max-width: 100%; max-height: 32px; overflow: hidden; overflow-wrap: anywhere; text-align: center; line-height: 16px; }
.orbit-note-content.has-image .orbit-card-title,
.orbit-note-content.has-list .orbit-card-title { max-width: calc(100% - 18px); }
.orbit-note-content.has-image.has-list .orbit-card-title { max-width: calc(100% - 36px); }
.orbit-card-title { transition: max-width 240ms ease; }
.orbit-content-tooltip { display: none; position: absolute; z-index: 6; top: calc(100% + 15px); left: 50%; width: max-content; max-width: min(240px, 70vw); padding: 6px 9px; transform: translateX(-50%); border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); box-shadow: 0 5px 16px #0007; font-size: 11px; line-height: 15px; pointer-events: none; }
.orbit-card:hover .orbit-content-tooltip, .orbit-card:focus-visible .orbit-content-tooltip { display: block; }
.orbit-card small { color: var(--muted); font-size: 10px; }
.orbit-topic .orbit-topic-text { --topic-text-scale: 0.7931034483; flex-shrink: 0; }
.orbit-topic .orbit-topic-text small { font-size: 11.6667px; line-height: 16px; }
.orbit-completed { border-color: var(--success); }
.orbit-card.orbit-completed { background: color-mix(in srgb, var(--success) 12%, var(--canvas)); }
.orbit-completion-badge { position: absolute; right: -5px; bottom: -5px; display: grid; place-items: center; box-sizing: border-box; width: 28px; height: 28px; border: 2px solid currentColor; border-radius: 50%; background: var(--surface); color: var(--success); font-size: 11px; font-weight: 700; line-height: 1; pointer-events: none; z-index: 1; }
.orbit-topic .orbit-completion-badge { right: 0; bottom: 2px; font-size: 14px; background: var(--surface); }
.orbit-completion-badge { --ring-color: currentColor; border-color: transparent; }
.orbit-topic, .orbit-empty, .orbit-completion-badge, .orbit-card .orbit-release { border-width: 0 !important; }
.orbit-hover .orbit-card { border-color: var(--accent); }
.orbit-swap-target .orbit-card {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 45%, transparent),
    0 0 18px color-mix(in srgb, var(--accent) 48%, transparent),
    0 0 34px color-mix(in srgb, var(--accent) 24%, transparent);
}
.orbit-source .orbit-card { opacity: .25; }
.orbit-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
.orbit-card .orbit-release { top: 50%; right: -14px; width: 28px; height: 28px; min-width: 28px; min-height: 28px; transform: translateY(-50%); }
.orbit-card .orbit-release svg:not(.smooth-ring) { width: 14px; height: 14px; }
.orbit-card .orbit-release { --ring-color: var(--border); border-color: transparent !important; }
.orbit-card .orbit-release:hover, .orbit-card .orbit-release:focus-visible { --ring-color: var(--success); }
.orbit-card:hover .orbit-release, .orbit-card:focus-within .orbit-release { opacity: 1; pointer-events: auto; }
.orbit-card .orbit-release:hover, .orbit-card .orbit-release:focus-visible { background: var(--active); border-color: var(--success); color: var(--success); }
.orbit-card .orbit-add-note { top: -15px; left: 50%; right: auto; transform: translateX(-50%); }
.orbit-card .orbit-delete-topic { left: 50%; right: auto; bottom: -12px; transform: translateX(-50%); }
.orbit-card .orbit-delete-note { left: 50%; right: auto; bottom: -12px; transform: translateX(-50%); }
.orbit-card:hover .orbit-add-note, .orbit-card:focus-within .orbit-add-note,
.orbit-card:hover .orbit-delete-topic, .orbit-card:focus-within .orbit-delete-topic,
.orbit-card:hover .orbit-delete-note, .orbit-card:focus-within .orbit-delete-note { opacity: 1; pointer-events: auto; }
.orbit-actions-disabled .orbit-card .orbit-action, .orbit-actions-disabled .orbit-card .orbit-release { opacity: 0 !important; pointer-events: none !important; transition: none !important; }
.orbit-card .orbit-action { z-index: 3; }
.orbit-add-ripple { position: absolute; z-index: 2; inset: -7px; border-radius: 50%; --ring-color: var(--success); opacity: 0; pointer-events: none; animation: topic-link-success-ring 620ms cubic-bezier(.16,1,.3,1) both; }
@keyframes orbit-breathe { 0%, 100% { opacity: .68; } 50% { opacity: 1; } }
@keyframes orbit-rock-travel { from { offset-distance: 0%; opacity: .25; } to { offset-distance: 100%; opacity: .7; } }
.orbit-drag-ghost { position: fixed; z-index: 40; pointer-events: none; transition: none; transform: none; }
@media (prefers-reduced-motion: reduce) {
  .orbit-content-icon, .orbit-card-title { transition: none; }
  .orbit-breathing .orbit-curve, .orbit-rocks i { animation: none; }
}
</style>
