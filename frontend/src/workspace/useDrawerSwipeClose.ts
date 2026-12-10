import { onUnmounted, ref, type Ref } from 'vue'

type DrawerSide = 'left' | 'right'

export function useDrawerSwipeClose(
  element: Ref<HTMLElement | undefined>,
  side: DrawerSide,
  onClose: () => void,
  canStart: () => boolean,
) {
  const offset = ref(0)
  const settling = ref(false)
  const dismissing = ref(false)
  let pointer: { id: number; x: number; y: number; width: number; dragging: boolean } | undefined
  let timer: number | undefined
  let suppressClick = false

  const direction = side === 'left' ? -1 : 1
  const duration = 210

  function reset() {
    window.clearTimeout(timer)
    pointer = undefined
    offset.value = 0
    settling.value = false
    dismissing.value = false
  }

  function start(event: PointerEvent) {
    if (!window.matchMedia('(max-width: 1020px), (pointer: coarse)').matches
      || !canStart() || pointer || !event.isPrimary || event.button !== 0) return
    const target = event.target
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="tablist"]')) return
    const panel = element.value
    if (!panel) return
    suppressClick = false
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, width: panel.getBoundingClientRect().width, dragging: false }
  }

  function move(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return
    const deltaX = event.clientX - pointer.x
    const deltaY = event.clientY - pointer.y

    if (!pointer.dragging) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 9) return
      if (Math.abs(deltaY) >= Math.abs(deltaX)) {
        pointer = undefined
        return
      }
      if (deltaX * direction <= 0) {
        pointer = undefined
        return
      }
      pointer.dragging = true
    }

    event.preventDefault()
    offset.value = direction * Math.min(pointer.width, Math.max(0, Math.abs(deltaX)))
  }

  function release(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return
    const current = pointer
    pointer = undefined
    if (!current.dragging || event.type !== 'pointerup') return

    const commit = Math.abs(offset.value) >= Math.min(92, current.width * 0.26)
    suppressClick = true
    settling.value = true
    if (commit) {
      dismissing.value = true
      offset.value = direction * current.width
      timer = window.setTimeout(onClose, duration)
      return
    }

    offset.value = 0
    timer = window.setTimeout(() => {
      settling.value = false
      dismissing.value = false
    }, duration)
  }

  function cancel(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return
    if (pointer.dragging) {
      settling.value = true
      offset.value = 0
      timer = window.setTimeout(() => {
        settling.value = false
        dismissing.value = false
      }, duration)
    }
    pointer = undefined
  }

  function preventSwipeClick(event: MouseEvent) {
    if (!suppressClick || !event.detail) return
    suppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }

  onUnmounted(reset)

  return {
    style: () => offset.value || settling.value
      ? { transform: `translate3d(${offset.value}px, 0, 0)`, transition: settling.value ? `transform ${duration}ms cubic-bezier(.22, .75, .25, 1)` : 'none' }
      : undefined,
    dismissing,
    reset,
    preventSwipeClick,
    listeners: {
      pointerdown: start,
      pointermove: move,
      pointerup: release,
      pointercancel: cancel,
      lostpointercapture(event: PointerEvent) {
        if (pointer?.id === event.pointerId) cancel(event)
      },
    },
  }
}
