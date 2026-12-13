export type CollapseTarget = { id: string; element: HTMLElement; drift?: () => { x: number; y: number } }
export const deletionAnimations = [
  { id: 'collapse', label: 'Коллапс' },
  { id: 'wormhole', label: 'Червоточина' },
  { id: 'nova', label: 'Звёздный взрыв' },
] as const
export type DeletionKind = typeof deletionAnimations[number]['id']
const duration = 750
const tau = Math.PI * 2
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3

function motion(kind: DeletionKind, base: string, opacity: string, direction: number): Keyframe[] {
  const start = { transform: base + ' scale(1)', opacity }
  if (kind === 'wormhole') {
    const shift = (percent: number, x: number, y: number) =>
      base + ' translateX(' + direction * percent + '%) scale(' + x + ',' + y + ')'
    return [
      { ...start, easing: 'ease-out' },
      { transform: shift(-4, .94, 1.02), offset: .19, opacity, easing: 'ease-in' },
      { transform: shift(35, .59, .69), offset: .49, opacity, easing: 'ease-out' },
      { transform: shift(68, .01, .1), offset: .67, opacity: 0 },
      { transform: shift(68, .01, .1), opacity: 0 },
    ]
  }
  if (kind === 'nova') {
    return [
      { ...start, easing: 'ease-in' },
      { transform: base + ' scale(.76)', offset: .19, opacity, easing: 'ease-out' },
      { transform: base + ' scale(1.09)', offset: .36, opacity: 0 },
      { transform: base + ' scale(1.09)', opacity: 0 },
    ]
  }
  return [
    { ...start, easing: 'cubic-bezier(.52,0,.32,1)' },
    { transform: base + ' scale(.001)', opacity: '0', offset: .57 },
    { transform: base + ' scale(.001)', opacity: '0' },
  ]
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, tau)
  ctx.fill()
}

function collapse(ctx: CanvasRenderingContext2D, r: number, t: number, unit: number) {
  const pull = clamp(t / .59)
  for (let i = 0; i < 36; i++) {
    const angle = i * 2.39996 + pull ** 2 * 5
    const d = r * (.58 + (i % 7) * .047) * (1 - pull ** 1.5)
    ctx.globalAlpha = Math.sin(Math.PI * pull) * .9
    dot(ctx, r + Math.cos(angle) * d, r + Math.sin(angle) * d * .68, unit * (1 + i % 3 * .35))
  }
  const wave = clamp((t - .52) / .48)
  if (wave > 0) {
    ctx.globalAlpha = (1 - wave) ** 2 * .9
    ctx.lineWidth = unit * 1.6
    ctx.beginPath()
    ctx.ellipse(r, r, r * (.04 + easeOut(wave) * .85), r * (.02 + easeOut(wave) * .31), -.3, 0, tau)
    ctx.stroke()
    dot(ctx, r, r, unit * 4 * (1 - wave))
  }
}

function wormhole(ctx: CanvasRenderingContext2D, r: number, t: number, unit: number, offset: number, height: number) {
  const x = r + offset
  const open = easeOut(t / .25) * (1 - clamp((t - .66) / .34) ** 2)
  const span = Math.min(r * .82, height * .78) * open
  const gap = Math.min(r * .1, height * .1) * open * (.22 + .78 * Math.sin(Math.PI * t))
  ctx.save()
  ctx.shadowColor = ctx.fillStyle as string
  ctx.shadowBlur = unit * 9
  ctx.globalAlpha = open
  ctx.lineWidth = 1.6 * unit
  ctx.beginPath()
  ctx.moveTo(x, r - span)
  ctx.bezierCurveTo(x + gap, r - span * .32, x + gap, r + span * .32, x, r + span)
  ctx.bezierCurveTo(x - gap, r + span * .32, x - gap, r - span * .32, x, r - span)
  ctx.fillStyle = '#090614'
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  for (let i = 0; i < 26; i++) {
    const p = clamp((t - (i % 9) * .045) / .45)
    const y = Math.sin(i * 2.4) * span * .9
    ctx.globalAlpha = Math.sin(p * Math.PI) * open
    dot(ctx, x - offset * (1 - p ** 2) * (1 + i % 4 * .2), r + y * (1 - p ** 3), unit * (1 + i % 2 * .6))
  }
}

function nova(ctx: CanvasRenderingContext2D, r: number, t: number, unit: number, accent: string, secondary: string) {
  const burst = clamp((t - .21) / .79)
  const flash = Math.sin(Math.PI * clamp((t - .12) / .35))
  const glow = ctx.createRadialGradient(r, r, 0, r, r, r * .66)
  glow.addColorStop(0, '#fff')
  glow.addColorStop(.24, accent)
  glow.addColorStop(1, 'transparent')
  ctx.globalAlpha = flash * .84
  ctx.fillStyle = glow
  dot(ctx, r, r, r * .66)
  if (!burst) return
  ctx.lineCap = 'round'
  const colors = [accent, secondary, accent, '#fff']
  for (let i = 0; i < 48; i++) {
    const a = i * 2.39996
    const p = clamp(burst * (1 + i % 5 * .09))
    const d = (.48 + (i * 13 % 19) * .025) * r
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d
    const head = easeOut(p), tail = easeOut(p * .83)
    ctx.strokeStyle = ctx.fillStyle = colors[i % 4]
    ctx.globalAlpha = (1 - p ** 1.5) * .96
    ctx.lineWidth = unit * (1 + i % 3 * .45)
    ctx.beginPath()
    ctx.moveTo(r + dx * tail, r + dy * tail)
    ctx.lineTo(r + dx * head, r + dy * head)
    ctx.stroke()
    dot(ctx, r + dx * head, r + dy * head, ctx.lineWidth * .78)
  }
}

/** Animate the original subtree in place: moving a clone outside Vue Flow can
 * change layout, SVG sizing and inherited text metrics. Never reparent it. */
export function prepareDeletion(targets: CollapseTarget[], host: HTMLElement, kind: DeletionKind = 'collapse', zoom = 1) {
  const bounds = host.getBoundingClientRect()
  const animations: Animation[] = []
  const overlays: HTMLElement[] = []
  const items = targets.flatMap(({ id, element, drift }) => {
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height || !element.offsetWidth) return []
    // A bulk delete may include hundreds of nodes outside the viewport.
    if (rect.right < bounds.left || rect.left > bounds.right || rect.bottom < bounds.top || rect.top > bounds.bottom) return []
    const style = getComputedStyle(element)
    const transform = style.transform === 'none' ? '' : style.transform
    const opacity = style.opacity
    const effect = document.createElement('canvas')
    const extent = Math.max(rect.width, rect.height)
    const unit = Math.min(2, Math.max(.58, extent / 120))
    const radius = extent * .86 + Math.min(24, extent * .26)
    const direction = rect.right + rect.width * .32 > bounds.right ? -1 : 1
    const size = radius * 2, density = Math.min(devicePixelRatio || 1, 2, 1024 / size)
    effect.width = Math.ceil(size * density); effect.height = Math.ceil(size * density)
    Object.assign(effect.style, { position: 'absolute', left: `${rect.left - bounds.left + rect.width / 2 - radius}px`,
      top: `${rect.top - bounds.top + rect.height / 2 - radius}px`, width: `${size}px`, height: `${size}px`,
      zIndex: '12', pointerEvents: 'none' })
    const ctx = effect.getContext('2d')
    ctx?.scale(density, density)
    const color = style.getPropertyValue('--graph-accent').trim() || style.getPropertyValue('--accent').trim() || '#b8a5fc'
    const secondary = style.getPropertyValue('--graph-secondary').trim() || style.getPropertyValue('--secondary').trim() || color
    overlays.push(effect)
    return [{ id, element, drift, effect, ctx, radius, size, color, secondary, unit,
      offset: direction * rect.width * .68, height: rect.height, frames: motion(kind, transform, opacity, direction) }]
  })
  let frame = 0, finished: (() => void) | undefined
  let disposed = false
  return {
    ids: new Set(items.map(item => item.id)),
    play: () => new Promise<void>(resolve => {
      if (disposed || !items.length) { resolve(); return }
      finished = resolve
      items.forEach(item => {
        host.append(item.effect)
        item.element.classList.add('gravity-collapsing')
        animations.push(item.element.animate(item.frames, { duration, fill: 'forwards' }))
      })
      const started = performance.now()
      function tick(now: number) {
        const t = clamp((now - started) / duration)
        for (const { ctx, radius: r, size, color, secondary, unit, offset, height, drift, element, effect } of items) {
          if (drift) {
            const { x, y } = drift()
            // The deletion keyframes own transform. Translate independently in
            // graph units for the node and screen pixels for its canvas.
            element.style.translate = `${x}px ${y}px`
            effect.style.translate = `${x * zoom}px ${y * zoom}px`
          }
          if (!ctx) continue
          ctx.clearRect(0, 0, size, size)
          ctx.fillStyle = color; ctx.strokeStyle = color
          if (kind === 'wormhole') wormhole(ctx, r, t, unit, offset, height)
          else if (kind === 'nova') nova(ctx, r, t, unit, color, secondary)
          else collapse(ctx, r, t, unit)
          ctx.globalAlpha = 1
        }
        if (t < 1) frame = requestAnimationFrame(tick)
        else { finished = undefined; resolve() }
      }
      frame = requestAnimationFrame(tick)
    }),
    dispose: () => {
      disposed = true; cancelAnimationFrame(frame)
      overlays.forEach(element => element.remove())
      animations.forEach(animation => animation.cancel())
      items.forEach(({ element, drift }) => {
        if (drift) element.style.removeProperty('translate')
        element.classList.remove('gravity-collapsing')
      })
      finished?.(); finished = undefined
    },
  }
}

export const prepareGravityCollapse = prepareDeletion
