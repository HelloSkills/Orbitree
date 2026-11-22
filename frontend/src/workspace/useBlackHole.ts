import { computed, onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import type { XYPosition } from '@vue-flow/core'
import { gsap } from 'gsap'
import type { GraphBox } from './graphCollision'

const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
const absorptionTime = 5.45
const childInitialSpeed = 0.22
const childPulledSpeed = 0.82
const contactAcceleration = 0.34
type BlackHoleNodeOffset = XYPosition & { absorption: number; contact: number }

export function useBlackHole(
  enabled: Readonly<Ref<boolean>>,
  project: (screen: XYPosition) => XYPosition,
  onActivate: () => void,
  onAbsorbed: () => void,
) {
  const center = shallowRef<{ screen: XYPosition; world: XYPosition }>()
  const elapsed = ref(0)
  const visibility = ref(0)
  const pull = computed(() => smooth(elapsed.value / 0.8) * visibility.value)
  const suctionProgress = computed(() => smooth(elapsed.value / absorptionTime))
  const active = computed(() => center.value !== undefined)
  let holding = false
  let tween: gsap.core.Tween | undefined

  function release() {
    if (!holding) return
    holding = false
    tween?.kill()
    const fade = { value: visibility.value }
    tween = gsap.to(fade, {
      value: 0, duration: 0.95, ease: 'sine.inOut',
      onUpdate: () => { visibility.value = fade.value },
      onComplete: () => { center.value = undefined },
    })
  }

  function press(event: PointerEvent, surface: HTMLElement) {
    if (!enabled.value || event.pointerType !== 'mouse' || event.button !== 1 || holding) return
    event.preventDefault()
    event.stopPropagation()
    if (active.value) return
    onActivate()
    const bounds = surface.getBoundingClientRect()
    const screen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    center.value = { screen, world: project({ x: event.clientX, y: event.clientY }) }
    holding = true
    elapsed.value = 0
    visibility.value = 1
    const clock = { seconds: 0 }
    tween = gsap.to(clock, {
      seconds: absorptionTime, duration: absorptionTime, ease: 'none',
      onUpdate: () => { elapsed.value = clock.seconds },
      onComplete: () => { if (holding) onAbsorbed() },
    })
  }

  function handleMouseup(event: MouseEvent) {
    if (event.button === 1) release()
  }

  function handleMousemove(event: MouseEvent) {
    if (holding && !(event.buttons & 4)) release()
  }

  function blockAuxClick(event: MouseEvent) {
    if (enabled.value && event.button === 1) event.preventDefault()
  }

  function offset(
    box: GraphBox, index: number, count: number, zoom: number,
    groupBox?: GraphBox, groupIndex = index, groupCount = count, childIndex = -1,
  ): BlackHoleNodeOffset | undefined {
    const world = center.value?.world
    if (!world || !pull.value) return

    const root = groupBox ?? box
    const rootX = root.x + root.width / 2
    const rootY = root.y + root.height / 2
    const rootDx = rootX - world.x
    const rootDy = rootY - world.y
    const rootDistance = Math.hypot(rootDx, rootDy)
    const safeZoom = Math.max(0.02, zoom)
    const groupRadius = (112 + (groupIndex % 3) * 13) / safeZoom
    const groupContact = rootDistance > 0 ? Math.max(0, Math.min(1, 1 - groupRadius / rootDistance)) : 0
    const directionX = rootDistance > 0 ? rootDx / rootDistance : Math.cos(groupIndex * 2 * Math.PI / Math.max(1, groupCount))
    const directionY = rootDistance > 0 ? rootDy / rootDistance : Math.sin(groupIndex * 2 * Math.PI / Math.max(1, groupCount))
    const boxCenterX = box.x + box.width / 2
    const boxCenterY = box.y + box.height / 2
    const noteDx = boxCenterX - rootX
    const noteDy = boxCenterY - rootY
    const forwardOffset = Math.max(0, -(noteDx * directionX + noteDy * directionY))
    const overtakeProgress = childIndex >= 0 && rootDistance > 0
      ? Math.min(0.82, forwardOffset / (rootDistance * (1 - childInitialSpeed)))
      : 0
    const progress = suctionProgress.value
    let nodeProgress = progress
    if (childIndex >= 0 && overtakeProgress < 1) {
      const childAtEnd = childInitialSpeed * overtakeProgress + childPulledSpeed * (1 - overtakeProgress)
      const childProgress = progress <= overtakeProgress
        ? childInitialSpeed * progress
        : childInitialSpeed * overtakeProgress + childPulledSpeed * (progress - overtakeProgress)
      nodeProgress = Math.min(1, childProgress / Math.max(0.01, childAtEnd))
    }
    const nodeDistance = Math.hypot(boxCenterX - world.x, boxCenterY - world.y)
    const nodeRadius = (112 + (index % 3) * 13) / safeZoom
    const nodeContact = nodeDistance > 0 ? Math.max(0, Math.min(1, 1 - nodeRadius / nodeDistance)) : 0
    const contact = nodeProgress > nodeContact
      ? Math.max(0, Math.min(1, (nodeProgress - nodeContact) / Math.max(0.01, 1 - nodeContact)))
      : 0
    if (contact > 0) {
      const accelerated = contact + contactAcceleration * contact * (1 - contact)
      nodeProgress = nodeContact + (1 - nodeContact) * accelerated
    }
    // Fade a whole group on one shared timeline so none of its links can linger.
    const sink = smooth((progress - groupContact) / Math.max(0.01, 1 - groupContact)) * visibility.value
    return {
      x: (world.x - boxCenterX) * nodeProgress * visibility.value,
      y: (world.y - boxCenterY) * nodeProgress * visibility.value,
      absorption: sink,
      contact,
    }
  }

  watch(enabled, value => { if (!value) release() })
  onMounted(() => {
    window.addEventListener('mouseup', handleMouseup, true)
    window.addEventListener('mousemove', handleMousemove, true)
    window.addEventListener('blur', release)
    window.addEventListener('pointercancel', release)
  })
  onUnmounted(() => {
    tween?.kill()
    window.removeEventListener('mouseup', handleMouseup, true)
    window.removeEventListener('mousemove', handleMousemove, true)
    window.removeEventListener('blur', release)
    window.removeEventListener('pointercancel', release)
  })

  return { center, pull, active, press, blockAuxClick, offset }
}
