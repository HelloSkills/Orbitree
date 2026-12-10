import { onUnmounted, ref, type Ref } from 'vue'

interface PanelSwipe {
  index: number
  width: number
  offset: number
  destination?: number
}

export function useAppearanceTabSwipe(
  activeTab: Ref<number>,
  tabCount: number,
  onStart: () => void,
  onSelect: (index: number) => void,
) {
  const swipe = ref<PanelSwipe>()
  const settleDuration = 220
  let pointer: { id: number; x: number; y: number } | undefined
  let settleTimer: number | undefined
  let suppressClick = false

  function reset() {
    window.clearTimeout(settleTimer)
    pointer = undefined
    swipe.value = undefined
  }

  function finish() {
    const destination = swipe.value?.destination
    reset()
    if (destination !== undefined && destination !== activeTab.value) onSelect(destination)
  }

  function start(event: PointerEvent) {
    if (pointer || swipe.value || !event.isPrimary || event.button !== 0) return
    suppressClick = false
    if (!window.matchMedia('(max-width: 600px)').matches
      && !(event.currentTarget instanceof Element && event.currentTarget.matches('.appearance-tabs'))) return
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function move(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return
    const distance = event.clientX - pointer.x
    const index = activeTab.value + (distance < 0 ? 1 : -1)
    const hasNeighbor = index >= 0 && index < tabCount

    if (!swipe.value) {
      const verticalDistance = Math.abs(event.clientY - pointer.y)
      if (Math.max(Math.abs(distance), verticalDistance) < 10) return
      if (verticalDistance >= Math.abs(distance)) {
        pointer = undefined
        return
      }
      if (!hasNeighbor) return
      const viewport = event.currentTarget as HTMLElement
      viewport.setPointerCapture(event.pointerId)
      suppressClick = true
      onStart()
      swipe.value = { index, width: viewport.clientWidth, offset: 0 }
    }

    event.preventDefault()
    const gesture = swipe.value
    if (hasNeighbor) gesture.index = index
    gesture.offset = hasNeighbor ? Math.min(gesture.width, Math.max(-gesture.width, distance)) : 0
  }

  function release(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return
    pointer = undefined
    const gesture = swipe.value
    if (!gesture) return

    const commits = event.type === 'pointerup' && Math.abs(gesture.offset) >= Math.min(100, gesture.width / 4)
    const destination = commits ? gesture.index : activeTab.value
    const offset = commits ? Math.sign(activeTab.value - gesture.index) * gesture.width : 0
    gesture.destination = destination
    if (gesture.offset === offset || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    gesture.offset = offset
    settleTimer = window.setTimeout(finish, settleDuration + 50)
  }

  function transform(index: number) {
    const gesture = swipe.value
    if (!gesture || (index !== activeTab.value && index !== gesture.index)) return
    const panelOffset = Math.sign(index - activeTab.value) * gesture.width
    return `translate3d(${panelOffset + gesture.offset}px, 0, 0)`
  }

  function settled(event: TransitionEvent) {
    if (swipe.value?.destination !== undefined && event.propertyName === 'transform'
      && event.target instanceof Element && event.target.classList.contains('appearance-panel')) finish()
  }

  function preventSwipeClick(event: MouseEvent) {
    if (!suppressClick || !event.detail) return
    suppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }

  onUnmounted(reset)

  return {
    swipe,
    reset,
    transform,
    settleDuration,
    preventSwipeClick,
    listeners: {
      pointerdown: start,
      pointermove: move,
      pointerup: release,
      pointercancel: release,
      lostpointercapture(event: PointerEvent) {
        if (event.target === event.currentTarget) release(event)
      },
      pointerleave(event: PointerEvent) {
        if (!swipe.value && pointer?.id === event.pointerId) pointer = undefined
      },
      transitionend: settled,
    },
  }
}
