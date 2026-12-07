<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Position, useVueFlow, type Edge, type GraphNode, type XYPosition } from '@vue-flow/core'
import { standardEdgeStrokes } from './standardEdgeStrokes'
import type { AppearanceBackground, AppearancePalette, AppearanceTheme, ChainAnimation } from './useAppearance'

const props = defineProps<{
  edges: Edge[]
  nodeOffset: (id: string) => XYPosition | undefined
  animation: ChainAnimation
  duration: number
  cameraMoving: boolean
  unlinking: ReadonlySet<string>
  theme: AppearanceTheme
  palette: AppearancePalette
  background: AppearanceBackground
}>()
const { findNode, viewport, dimensions } = useVueFlow('orbitree-workspace')
const container = ref<HTMLDivElement>()
const baseCanvas = ref<HTMLCanvasElement>()
const motionCanvas = ref<HTMLCanvasElement>()
const fadeInMs = 340
const unlinkMs = 480

// Vue Flow measures each handle relative to its node. The line touches its outward edge.
function endpoint(node: GraphNode, side: 'source' | 'target', handleId?: string | null): XYPosition {
  const handles = node.handleBounds[side]
  const handle = handleId ? handles?.find(h => h.id === handleId) : handles?.[0]
  const position = handle?.position ?? (side === 'source' ? Position.Bottom : Position.Top)
  const { width, height } = handle ?? node.dimensions
  const offset = props.nodeOffset(node.id)
  let x = node.computedPosition.x + (handle?.x ?? 0) + (offset?.x ?? 0)
  let y = node.computedPosition.y + (handle?.y ?? 0) + (offset?.y ?? 0)
  if (position === Position.Top || position === Position.Bottom) x += width / 2
  if (position === Position.Left || position === Position.Right) y += height / 2
  if (position === Position.Right) x += width
  if (position === Position.Bottom) y += height
  return { x, y }
}

interface Curve {
  id: string
  target: string
  sourceX: number
  sourceY: number
  controlX: number
  controlY: number
  targetX: number
  targetY: number
  path?: Path2D
}

function append(path: Path2D, curve: Curve) {
  path.moveTo(curve.sourceX, curve.sourceY)
  path.quadraticCurveTo(curve.controlX, curve.controlY, curve.targetX, curve.targetY)
}

function singlePath(curve: Curve) {
  if (!curve.path) {
    curve.path = new Path2D()
    append(curve.path, curve)
  }
  return curve.path
}

// A pan or zoom moves the camera, while the curves keep their world coordinates.
const graphCurves = computed(() => {
  const cache = { source: new Map<string, XYPosition>(), target: new Map<string, XYPosition>() }
  const getEndpoint = (id: string, side: 'source' | 'target', handleId?: string | null) => {
    const cached = !handleId && cache[side].get(id)
    if (cached) return cached
    const node = findNode(id)
    if (!node || node.hidden) return
    // Orbitree uses a single unnamed handle per side. Share the group endpoint among its notes.
    const result = endpoint(node, side, handleId)
    if (!handleId) cache[side].set(id, result)
    return result
  }
  const curves: Curve[] = []
  for (const edge of props.edges) {
    if (edge.hidden) continue
    // A delayed child is still inside its group. Its connection appears with it,
    // rather than stretching back to the child's initial position during flight.
    const targetNode = findNode(edge.target)
    if (typeof targetNode?.style === 'object' && Number(targetNode.style.opacity) === 0) continue
    const source = getEndpoint(edge.source, 'source', edge.sourceHandle)
    const target = getEndpoint(edge.target, 'target', edge.targetHandle)
    if (!source || !target) continue
    const dx = target.x - source.x
    const dy = target.y - source.y
    const bend = (edge.data?.direction ?? 1) * 0.23 / (1 + Math.hypot(dx, dy) / 370)
    const controlX = source.x + dx * 0.52 - dy * bend
    const controlY = source.y + dy * 0.52 + dx * bend
    curves.push({
      id: edge.id,
      target: edge.target,
      sourceX: source.x,
      sourceY: source.y,
      controlX,
      controlY,
      targetX: target.x,
      targetY: target.y,
    })
  }
  return curves
})

const appearedAt = new Map<string, number>()
const unlinkStartedAt = new Map<string, number>()

function syncTimes(map: Map<string, number>, ids: Iterable<string>) {
  const next = new Set(ids)
  const now = performance.now()
  for (const id of next) {
    if (!map.has(id)) map.set(id, now)
  }
  for (const id of map.keys()) {
    if (!next.has(id)) map.delete(id)
  }
}
watch(() => props.edges.map(edge => edge.id), ids => syncTimes(appearedAt, ids), { immediate: true })

let base: CanvasRenderingContext2D | null = null
let motion: CanvasRenderingContext2D | null = null
let track = ''
let edgeColor = ''
let glow = ''
let highlight = ''
let stops: Array<[number, string]> = []

function readColors() {
  if (!container.value) return
  // Resolve theme tokens (including light-dark and color-mix) in the graph's CSS context.
  const probe = document.createElement('span')
  container.value.append(probe)
  const color = (value: string) => {
    probe.style.color = value
    return getComputedStyle(probe).color
  }
  edgeColor = color('var(--edge)')
  track = props.background === 'space' ? color('var(--image-edge, var(--secondary))') : edgeColor
  glow = color('var(--orbit-edge-glow)')
  highlight = color('color-mix(in srgb, var(--edge) 48%, var(--secondary))')
  const stop = (token: string, percent: number) => color('color-mix(in srgb, ' + token + ' ' + percent + '%, transparent)')
  if (props.palette === 'aqua') {
    stops = [
      [0, stop('var(--edge)', 30)], [0.23, stop('var(--edge)', 40)],
      [0.29, stop('white', 88)], [0.3333, stop('white', 100)],
      [0.37, stop('white', 88)], [0.44, stop('var(--edge)', 38)],
      [1, stop('var(--edge)', 30)],
    ]
  } else if (props.palette === 'scarlet') {
    stops = [
      [0, stop('var(--edge)', 30)], [0.23, stop('var(--edge)', 45)],
      [0.29, stop('var(--accent)', 80)], [0.3333, stop('var(--accent)', 100)],
      [0.37, stop('var(--accent)', 82)], [0.44, stop('var(--edge)', 40)],
      [1, stop('var(--edge)', 30)],
    ]
  } else {
  stops = [
    [0, stop('var(--edge)', 42)],
    [0.24, stop('var(--edge)', 48)],
    [0.30, stop('var(--secondary)', 66)],
    [0.3333, stop('white', 95)],
    [0.37, stop('var(--accent)', 72)],
    [0.43, stop('var(--edge)', 46)],
    [1, stop('var(--edge)', 42)],
  ]
  }
  probe.remove()
}

const pixelRatio = ref(1)
const reduced = ref(false)
let ratioQuery: MediaQueryList | undefined
let motionQuery: MediaQueryList | undefined
let observer: IntersectionObserver | undefined
let inView = true
let request = 0
let animationStart = 0

let steady = new Path2D()
let hasSteady = false
let animated: Curve[] = []
// Connections added by the same graph edit fade in together.
const entering = new Map<number, { path: Path2D; pulses: Curve[] }>()
let leaving: Curve[] = []
let nextTransitionEnd = Infinity
let paintedMotion = false
let panAnchor: XYPosition | undefined
let frozenAt: number | undefined
let baseMargin = 0

function prepare(ctx: CanvasRenderingContext2D, margin = 0) {
  const width = dimensions.value.width + 2 * margin
  const height = dimensions.value.height + 2 * margin
  const pixelWidth = Math.round(width * pixelRatio.value)
  const pixelHeight = Math.round(height * pixelRatio.value)
  if (ctx.canvas.width !== pixelWidth) ctx.canvas.width = pixelWidth
  if (ctx.canvas.height !== pixelHeight) ctx.canvas.height = pixelHeight
  const scaleX = pixelWidth / width
  const scaleY = pixelHeight / height
  const camera = viewport.value
  ctx.setTransform(scaleX * camera.zoom, 0, 0, scaleY * camera.zoom, scaleX * (camera.x + margin), scaleY * (camera.y + margin))
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
}
function translateBase(x: number, y: number) {
  base!.canvas.style.transform = `translate3d(${x}px, ${y}px, 0)`
}

function positionBase(margin: number) {
  const style = base!.canvas.style
  if (margin !== baseMargin) {
    // Both dimensions grow by the same CSS distance, including on high-DPI screens.
    const size = margin ? `calc(100% + ${2 * margin}px)` : ''
    style.width = size
    style.height = size
    baseMargin = margin
  }
  if (margin) translateBase(-margin, -margin)
  else if (style.transform) style.removeProperty('transform')
}
function clear(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.resetTransform()
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.restore()
}
function releaseBuffer(ctx: CanvasRenderingContext2D) {
  if (ctx.canvas.width !== 1) ctx.canvas.width = 1
  if (ctx.canvas.height !== 1) ctx.canvas.height = 1
}
function stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string | CanvasGradient, width: number, alpha: number) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.globalAlpha = alpha
  ctx.stroke(path)
}

function paintTrack(ctx: CanvasRenderingContext2D, path: Path2D, alpha: number) {
  // These shared strokes approximate the SVG shadow directly in the bitmap.
  if (props.animation === 'standard') {
    for (const layer of standardEdgeStrokes) {
      stroke(ctx, path, layer.color === 'track' ? track : edgeColor, layer.width, alpha * layer.opacity)
    }
  } else {
    stroke(ctx, path, glow, 6, alpha * 0.055)
    stroke(ctx, path, glow, 3.5, alpha * 0.13)
    stroke(ctx, path, track, 1.5, alpha)
  }
}

function pulse(ctx: CanvasRenderingContext2D, curve: Curve, phase: number, alpha: number) {
  const dx = curve.targetX - curve.sourceX
  const dy = curve.targetY - curve.sourceY
  if (!dx && !dy) return
  const x = curve.sourceX + phase * dx
  const y = curve.sourceY + phase * dy
  const gradient = ctx.createLinearGradient(x - dx, y - dy, x + 2 * dx, y + 2 * dy)
  for (const [at, color] of stops) gradient.addColorStop(at, color)
  if (props.palette === 'aqua' || props.palette === 'scarlet') {
    ctx.save()
    ctx.shadowColor = props.palette === 'scarlet' ? 'rgba(255, 48, 56, 0.92)' : 'rgba(255, 255, 255, 0.95)'
    ctx.shadowBlur = 9
    stroke(ctx, singlePath(curve), gradient, 2.6, Math.min(1, alpha * 1.2))
    ctx.restore()
  } else {
    stroke(ctx, singlePath(curve), gradient, 2.6, alpha)
  }
}
function dashed(ctx: CanvasRenderingContext2D, path: Path2D, phase: number, sheen: number, alpha: number) {
  ctx.setLineDash([5, 6])
  ctx.lineDashOffset = -11 * phase
  stroke(ctx, path, glow, 4, alpha * (0.12 + 0.12 * sheen))
  stroke(ctx, path, edgeColor, 1.5, alpha)
  stroke(ctx, path, highlight, 1.5, sheen * alpha)
  ctx.setLineDash([])
  ctx.lineDashOffset = 0
}

function active() {
  return base && motion && inView && !document.hidden && dimensions.value.width > 0 && dimensions.value.height > 0
}

function needsMotionLayer() {
  return entering.size > 0 || leaving.length > 0 || (hasSteady && props.animation !== 'standard')
}

function paintMotion(ctx: CanvasRenderingContext2D, now: number) {
  const cycles = (now - animationStart) / (Math.max(props.duration, 0.01) * 1000)
  const phase = reduced.value ? 0.5 : cycles % 1
  const sheen = reduced.value ? 0 : (1 - Math.cos(cycles / 1.6 * Math.PI * 2)) / 2
  // Fade the moving highlight at both ends so the phase wrap is invisible.
  const loopFade = reduced.value ? 1 : Math.sin(phase * Math.PI) ** 0.7
  const energyAlpha = (0.72 - 0.16 * Math.cos(phase * Math.PI * 2)) * loopFade

  if (props.animation === 'pulse') {
    for (const curve of animated) pulse(ctx, curve, phase, energyAlpha)
  } else if (props.animation === 'dashed' && hasSteady) {
    dashed(ctx, steady, phase, sheen, 1)
  }
  for (const [end, batch] of entering) {
    const progress = Math.max(0, Math.min(1, 1 - (end - now) / fadeInMs))
    const opacity = 1 - (1 - progress) ** 3
    if (props.animation === 'dashed') {
      dashed(ctx, batch.path, phase, sheen, opacity)
    } else {
      paintTrack(ctx, batch.path, props.animation === 'pulse' ? opacity * 0.6 : opacity)
      for (const curve of batch.pulses) pulse(ctx, curve, phase, opacity * energyAlpha)
    }
  }
  for (const curve of leaving) {
    const progress = Math.max(0, Math.min(1, (now - unlinkStartedAt.get(curve.target)!) / unlinkMs))
    ctx.setLineDash([5 - 4 * progress, 2 + 10 * progress])
    ctx.lineDashOffset = -76 * progress
    const width = 2.2 + Math.sin(progress * Math.PI) - 1.4 * progress
    stroke(ctx, singlePath(curve), highlight, width, 1 - progress * progress)
  }
  ctx.setLineDash([])
  ctx.lineDashOffset = 0
}

function drawMotion(now: number) {
  if (!active() || !motion) return
  if (paintedMotion) clear(motion)
  paintedMotion = needsMotionLayer()
  if (!paintedMotion) return
  paintMotion(motion, now)
  if (!reduced.value && !request) request = requestAnimationFrame(tick)
}

function tick(now: number) {
  request = 0
  if (now >= nextTransitionEnd) repaint(now)
  else drawMotion(now)
}

function repaint(now = performance.now(), margin = 0) {
  panAnchor = undefined
  if (!active() || !base || !motion) {
    cancelAnimationFrame(request)
    request = 0
    return
  }

  steady = new Path2D()
  hasSteady = false
  animated = []
  entering.clear()
  leaving = []
  nextTransitionEnd = Infinity
  const { x, y, zoom } = viewport.value
  const { width, height } = dimensions.value
  const left = (-x - margin) / zoom - 12
  const top = (-y - margin) / zoom - 12
  const right = (width - x + margin) / zoom + 12
  const bottom = (height - y + margin) / zoom + 12
  for (const curve of graphCurves.value) {
    if (Math.max(curve.sourceX, curve.controlX, curve.targetX) < left ||
        Math.min(curve.sourceX, curve.controlX, curve.targetX) > right ||
        Math.max(curve.sourceY, curve.controlY, curve.targetY) < top ||
        Math.min(curve.sourceY, curve.controlY, curve.targetY) > bottom) continue
    const unlinkTime = unlinkStartedAt.get(curve.target)
    if (unlinkTime !== undefined) {
      const end = unlinkTime + unlinkMs
      if (!reduced.value && now < end) {
        leaving.push(curve)
        nextTransitionEnd = Math.min(nextTransitionEnd, end)
      }
      continue
    }
    const end = (appearedAt.get(curve.id) ?? -Infinity) + fadeInMs
    if (!reduced.value && now < end) {
      let batch = entering.get(end)
      if (!batch) {
        batch = { path: new Path2D(), pulses: [] }
        entering.set(end, batch)
      }
      append(batch.path, curve)
      if (props.animation === 'pulse') batch.pulses.push(curve)
      nextTransitionEnd = Math.min(nextTransitionEnd, end)
      continue
    }
    append(steady, curve)
    hasSteady = true
    if (props.animation === 'pulse') animated.push(curve)
  }

  // Capture tracks and their current pulse/dash phase in one movable bitmap.
  // Structural transitions still paint live so expanding or unlinking finishes on time.
  const snapshot = margin > 0 && nextTransitionEnd === Infinity
  if (snapshot) {
    frozenAt ??= now
    panAnchor = { x, y }
  } else if (frozenAt !== undefined) {
    animationStart += now - frozenAt
    frozenAt = undefined
  }
  positionBase(margin)
  if (hasSteady && (snapshot || props.animation !== 'dashed')) {
    prepare(base, margin)
    clear(base)
    if (props.animation !== 'dashed') paintTrack(base, steady, props.animation === 'pulse' ? 0.6 : 1)
    if (snapshot && needsMotionLayer()) paintMotion(base, frozenAt ?? now)
  } else {
    releaseBuffer(base)
  }
  if (!snapshot && needsMotionLayer()) {
    prepare(motion)
    drawMotion(now)
  } else {
    cancelAnimationFrame(request)
    request = 0
    releaseBuffer(motion)
    paintedMotion = false
  }
}

function pan(x: number, y: number) {
  if (!active() || nextTransitionEnd !== Infinity || !graphCurves.value.length) return false
  if (panAnchor) {
    const dx = x - panAnchor.x
    const dy = y - panAnchor.y
    // Leave one CSS pixel for filtering when the composited bitmap moves by a fractional pixel.
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= baseMargin - 1) {
      translateBase(dx - baseMargin, dy - baseMargin)
      return true
    }
  }
  // Only a gesture allocates overscan: at most 128 device pixels per side, less on small screens.
  const { width, height } = dimensions.value
  const margin = Math.floor(Math.min(width / 8, height / 8, 128 / pixelRatio.value))
  repaint(performance.now(), margin)
  return true
}

const drawingInputs = computed(() => ({
  curves: graphCurves.value,
  width: dimensions.value.width,
  height: dimensions.value.height,
  ratio: pixelRatio.value,
  reduced: reduced.value,
  animation: props.animation,
  duration: props.duration,
  unlinking: Array.from(props.unlinking),
  theme: props.theme,
  palette: props.palette,
  background: props.background,
}))

// Post-flush paints include Vue Flow's handle measurements and run before the browser paints
// the corresponding node positions. A second RAF here would leave lines behind during drag.
watch([drawingInputs, () => viewport.value.x, () => viewport.value.y, () => viewport.value.zoom, () => props.cameraMoving],
  ([inputs, x, y, zoom, moving], [previous, previousX, previousY, previousZoom]) => {
    if (moving && inputs === previous && zoom === previousZoom && pan(x, y)) return
    if (!panAnchor && inputs === previous && x === previousX && y === previousY && zoom === previousZoom) return
    if (inputs.theme !== previous.theme || inputs.palette !== previous.palette || inputs.background !== previous.background) readColors()
    if (inputs !== previous) syncTimes(unlinkStartedAt, inputs.unlinking)
    repaint()
  }, { flush: 'post' })

function updateRatio() {
  ratioQuery?.removeEventListener('change', updateRatio)
  pixelRatio.value = window.devicePixelRatio || 1
  ratioQuery = matchMedia('(resolution: ' + pixelRatio.value + 'dppx)')
  ratioQuery.addEventListener('change', updateRatio)
}
function updateMotionPreference() {
  reduced.value = Boolean(motionQuery?.matches)
}

function resume() {
  repaint()
}

onMounted(() => {
  base = baseCanvas.value!.getContext('2d')
  motion = motionCanvas.value!.getContext('2d')
  animationStart = performance.now()
  syncTimes(unlinkStartedAt, props.unlinking)
  readColors()
  updateRatio()

  motionQuery = matchMedia('(prefers-reduced-motion: reduce)')
  updateMotionPreference()
  motionQuery.addEventListener('change', updateMotionPreference)
  document.addEventListener('visibilitychange', resume)
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      repaint()
    })
    observer.observe(container.value!)
  }
  repaint()
})

onBeforeUnmount(() => {
  panAnchor = undefined
  cancelAnimationFrame(request)
  observer?.disconnect()
  ratioQuery?.removeEventListener('change', updateRatio)
  motionQuery?.removeEventListener('change', updateMotionPreference)
  document.removeEventListener('visibilitychange', resume)
})
</script>

<template>
  <div ref="container" class="canvas-edges" aria-hidden="true">
    <canvas ref="baseCanvas" class="canvas-edges__base" @contextrestored="resume" />
    <canvas ref="motionCanvas" class="canvas-edges__motion" @contextrestored="resume" />
  </div>
</template>

<style scoped>
.canvas-edges, .canvas-edges canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.canvas-edges { z-index: 1; overflow: hidden; }
</style>
