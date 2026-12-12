export type CleanupDustTarget = { id: string; element: HTMLElement; drift?: () => { x: number; y: number } }

type DustSprite = {
  id: string
  image: HTMLCanvasElement
  x: number
  y: number
  width: number
  height: number
}

type DustParticle = {
  movement: { x: number; y: number }
  image: HTMLCanvasElement
  sx: number
  sy: number
  sw: number
  sh: number
  x: number
  y: number
  width: number
  height: number
  start: number
  life: number
  dx: number
  dy: number
  phase: number
  spin: number
  curl: number
  peel: number
  ash: string
}

export type CleanupDustAnimation = {
  ids: Set<string>
  play: (retainSources?: boolean) => Promise<void>
  dispose: () => void
}

const random = (min: number, max: number) => min + Math.random() * (max - min)
const handoffDuration = 140

export function cleanupTextBaseline(top: number, height: number, ascent: number, descent: number) {
  return top + height / 2 + (ascent - descent) / 2
}

export function prepareCleanupDecorations(targets: CleanupDustTarget[]) {
  const animations: Animation[] = []
  const decorations = '.node-delete-action, .note-link-action, .topic-add-note, .topic-completion-ring, .topic-link-success-ring, .node-sheen'
  for (const { element } of targets) {
    for (const decoration of Array.from(element.querySelectorAll<HTMLElement>(decorations))) {
      const opacity = getComputedStyle(decoration).opacity
      if (Number(opacity) <= 0) continue
      animations.push(decoration.animate([{ opacity }, { opacity: '0' }], {
        duration: 180, easing: 'ease-out', fill: 'forwards',
      }))
    }
    const card = element.querySelector<HTMLElement>('.note-node, .topic-node')
    if (!card) continue
    const boxShadow = getComputedStyle(card).boxShadow
    if (boxShadow && boxShadow !== 'none') {
      animations.push(card.animate([{ boxShadow }, { boxShadow: 'none' }], {
        duration: 180, easing: 'ease-out', fill: 'forwards',
      }))
    }
  }
  return {
    finished: Promise.all(animations.map(animation => animation.finished.catch(() => {}))).then(() => {}),
    // Keep the final appearance until the corresponding nodes leave Vue Flow.
    dispose: () => animations.forEach(animation => animation.cancel()),
  }
}

function paintText(ctx: CanvasRenderingContext2D, element: Element, card: DOMRect, scale: number) {
  const textNode = element.firstChild
  if (textNode?.nodeType !== Node.TEXT_NODE || !textNode.textContent) return
  const box = element.getBoundingClientRect()
  if (!box.width || !box.height) return

  const style = getComputedStyle(element)
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.left - card.left, box.top - card.top, box.width, box.height)
  ctx.clip()
  ctx.fillStyle = style.color
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${parseFloat(style.fontSize) * scale}px ${style.fontFamily}`
  ctx.textBaseline = 'alphabetic'
  if (style.letterSpacing && style.letterSpacing !== 'normal') ctx.letterSpacing = style.letterSpacing

  const text = textNode.textContent
  const range = document.createRange()
  let begin = 0
  const end = Math.min(text.length, 512)
  for (let line = 0; line < 4 && begin < end; line++) {
    range.setStart(textNode, begin)
    range.setEnd(textNode, begin + 1)
    const first = range.getBoundingClientRect()
    if (first.top >= box.bottom - 1) break
    let low = begin + 1
    let high = end
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      range.setEnd(textNode, mid)
      const rects = range.getClientRects()
      if (rects.length && rects[rects.length - 1].top > first.top + 1) high = mid - 1
      else low = mid
    }
    range.setEnd(textNode, low)
    const rect = range.getBoundingClientRect()
    const lineText = text.slice(begin, low).trimEnd()
    if (lineText && rect.width > 0) {
      const metrics = ctx.measureText(lineText)
      const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent
      const descent = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent
      ctx.fillText(lineText, rect.left - card.left, cleanupTextBaseline(rect.top - card.top, rect.height, ascent, descent))
    }
    begin = low
  }
  ctx.restore()
}

function captureSprite(target: CleanupDustTarget, graphRect: DOMRect, density: number): DustSprite | undefined {
  const element = target.element.querySelector<HTMLElement>('.note-node, .topic-node')
  if (!element) return
  const box = element.getBoundingClientRect()
  if (!box.width || !box.height || box.right <= graphRect.left || box.left >= graphRect.right || box.bottom <= graphRect.top || box.top >= graphRect.bottom) return

  const style = getComputedStyle(element)
  const scale = box.width / (element.offsetWidth || box.width)
  const badges = Array.from(target.element.querySelectorAll<HTMLElement>('.note-completion-action, .topic-completion-badge, .note-completion-badge'))
    .map(element => ({ element, box: element.getBoundingClientRect(), style: getComputedStyle(element) }))
    .filter(badge => badge.box.width && badge.box.height && Number(badge.style.opacity) > 0
      && badge.style.visibility !== 'hidden' && badge.style.display !== 'none')
  // Completion circles extend outside the card. Include their full bounds in
  // the sprite so they travel and dissolve with the same particles.
  const left = Math.min(box.left, ...badges.map(badge => badge.box.left))
  const top = Math.min(box.top, ...badges.map(badge => badge.box.top))
  const right = Math.max(box.right, ...badges.map(badge => badge.box.right))
  const bottom = Math.max(box.bottom, ...badges.map(badge => badge.box.bottom))
  const spriteWidth = right - left
  const spriteHeight = bottom - top
  const sprite = document.createElement('canvas')
  sprite.width = Math.max(1, Math.round(spriteWidth * density))
  sprite.height = Math.max(1, Math.round(spriteHeight * density))
  const ctx = sprite.getContext('2d', { willReadFrequently: true })
  if (!ctx) return

  ctx.scale(sprite.width / spriteWidth, sprite.height / spriteHeight)
  ctx.translate(box.left - left, box.top - top)
  const border = Math.min(parseFloat(style.borderTopWidth) * scale || 0, box.width / 2, box.height / 2)
  const radiusValue = style.borderTopLeftRadius
  const radius = radiusValue.includes('%')
    ? Math.min(box.width, box.height) * parseFloat(radiusValue) / 100
    : parseFloat(radiusValue) * scale
  const inset = border / 2
  const width = Math.max(0, box.width - border)
  const height = Math.max(0, box.height - border)
  const corner = Math.max(0, (radius || 0) - inset)
  ctx.beginPath()
  const roundRect = (ctx as CanvasRenderingContext2D & { roundRect?: (x: number, y: number, width: number, height: number, radius: number) => void }).roundRect
  if (roundRect) roundRect.call(ctx, inset, inset, width, height, corner)
  else ctx.rect(inset, inset, width, height)
  ctx.fillStyle = style.backgroundColor
  ctx.fill()
  if (border) {
    ctx.lineWidth = border
    ctx.strokeStyle = style.borderTopColor
    ctx.stroke()
  }

  // Completed groups use a separate green ::before fill. Omitting it makes
  // their colour flash back to the ordinary group colour during hand-off.
  if (element.classList?.contains('topic-node')) {
    const overlay = getComputedStyle(element, '::before')
    if (Number(overlay.opacity) > 0 && overlay.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      const offset = border + scale
      ctx.save()
      ctx.globalAlpha = Number(overlay.opacity)
      ctx.beginPath()
      const w = Math.max(0, box.width - offset * 2)
      const h = Math.max(0, box.height - offset * 2)
      if (roundRect) roundRect.call(ctx, offset, offset, w, h, Math.max(0, radius - offset))
      else ctx.rect(offset, offset, w, h)
      ctx.fillStyle = overlay.backgroundColor
      ctx.fill()
      ctx.restore()
    }
  }

  for (const label of Array.from(element.querySelectorAll('.node-label, .note-symbol, .topic-label, .topic-node small'))) {
    paintText(ctx, label, box, scale)
  }

  for (const badge of badges) {
    ctx.save()
    ctx.globalAlpha = Number(badge.style.opacity)
    const x = badge.box.left - box.left
    const y = badge.box.top - box.top
    const w = badge.box.width
    const h = badge.box.height
    const stroke = parseFloat(badge.style.borderTopWidth) * scale || 0
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h / 2, (w - stroke) / 2, (h - stroke) / 2, 0, 0, Math.PI * 2)
    ctx.fillStyle = badge.style.backgroundColor
    ctx.fill()
    ctx.lineWidth = stroke
    ctx.strokeStyle = badge.style.borderTopColor
    if (stroke) ctx.stroke()
    if (badge.element.querySelector('svg')) {
      // The note button uses the same 24-unit check path as Workspace.vue.
      const size = 12 * scale
      ctx.translate(x + (w - size) / 2, y + (h - size) / 2)
      ctx.scale(size / 24, size / 24)
      ctx.beginPath()
      ctx.moveTo(5, 12.5); ctx.lineTo(9.5, 17); ctx.lineTo(19, 7)
      ctx.lineWidth = 2.25
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      ctx.strokeStyle = badge.style.color
      ctx.stroke()
    } else {
      ctx.fillStyle = badge.style.color
      ctx.font = `${badge.style.fontWeight} ${parseFloat(badge.style.fontSize) * scale}px ${badge.style.fontFamily}`
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText('✓', x + w / 2, y + h / 2)
    }
    ctx.restore()
  }

  return {
    id: target.id,
    image: sprite,
    x: left - graphRect.left,
    y: top - graphRect.top,
    width: spriteWidth,
    height: spriteHeight,
  }
}

export function prepareCleanupDust(targets: CleanupDustTarget[], graph: HTMLElement, zoom = 1): CleanupDustAnimation | undefined {
  if (!targets.length) return
  const graphRect = graph.getBoundingClientRect()
  const visible = targets.flatMap(target => {
    const node = target.element.querySelector<HTMLElement>('.note-node, .topic-node')
    const box = node?.getBoundingClientRect()
    return box && box.width && box.height && box.right > graphRect.left && box.left < graphRect.right && box.bottom > graphRect.top && box.top < graphRect.bottom
      ? [{ target, box }]
      : []
  })
  if (!visible.length) return

  const stride = Math.max(1, Math.ceil(visible.length / 640))
  const sampled = visible.filter((_, index) => index % stride === 0)
  const area = sampled.reduce((sum, item) => sum + item.box.width * item.box.height, 0)
  const density = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(4_000_000 / Math.max(1, area)))
  const sprites = sampled.map(({ target }) => captureSprite(target, graphRect, density)).filter((sprite): sprite is DustSprite => !!sprite)
  if (!sprites.length) return

  const ids = new Set(sprites.map(sprite => sprite.id))
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const sources = targets.filter(target => ids.has(target.id)).map(target => target.element)
  let canvas: HTMLCanvasElement | undefined
  let frame = 0
  const dispose = () => {
    cancelAnimationFrame(frame)
    canvas?.remove()
    sources.forEach(element => element.style.removeProperty('--cleanup-source-opacity'))
  }

  return {
    ids,
    dispose,
    play: (retainSources = true) => new Promise<void>(resolve => {
      const width = Math.max(1, graph.clientWidth)
      const height = Math.max(1, graph.clientHeight)
      canvas = document.createElement('canvas')
      canvas.className = 'cleanup-dust-canvas'
      canvas.setAttribute('aria-hidden', 'true')
      canvas.width = Math.max(1, Math.round(width * density))
      canvas.height = Math.max(1, Math.round(height * density))
      const ctx = canvas.getContext('2d')
      if (!ctx) { resolve(); return }
      ctx.scale(canvas.width / width, canvas.height / height)

      const limit = 3200
      const budget = Math.max(1, Math.floor(limit / sprites.length))
      const particles: DustParticle[] = []
      const movements = new Map(targets.map(({ id, drift }) => [id, { drift, x: 0, y: 0 }]))
      for (const sprite of sprites) {
        const movement = movements.get(sprite.id)!
        const columns = Math.min(sprite.image.width, budget, Math.max(1, Math.round(Math.min(sprite.width / 4, Math.sqrt(budget * sprite.width / sprite.height)))))
        const rows = Math.min(sprite.image.height, Math.max(1, Math.min(Math.round(sprite.height / 4), Math.floor(budget / columns))))
        const data = sprite.image.getContext('2d')!.getImageData(0, 0, sprite.image.width, sprite.image.height).data
        const alpha = (x: number, y: number) => data[(y * sprite.image.width + x) * 4 + 3]
        const wake = random(0, Math.PI * 2)
        for (let row = 0; row < rows; row++) {
          const sy = Math.floor(row * sprite.image.height / rows)
          const sh = Math.floor((row + 1) * sprite.image.height / rows) - sy
          for (let col = 0; col < columns; col++) {
            const sx = Math.floor(col * sprite.image.width / columns)
            const sw = Math.floor((col + 1) * sprite.image.width / columns) - sx
            const cx = sx + Math.floor(sw / 2)
            const cy = sy + Math.floor(sh / 2)
            if (!alpha(cx, cy) && !alpha(sx, sy) && !alpha(sx + sw - 1, sy) && !alpha(sx, sy + sh - 1) && !alpha(sx + sw - 1, sy + sh - 1)) continue

            const u = cx / sprite.image.width
            const v = cy / sprite.image.height
            const patch = Math.sin(9 * u + wake) * Math.cos(8 * v + wake)
            const release = u * 205 + (1 + patch) * 135 + random(0, 130)
            particles.push({
              movement,
              image: sprite.image, sx, sy, sw, sh,
              x: sprite.x + sx * sprite.width / sprite.image.width,
              y: sprite.y + sy * sprite.height / sprite.image.height,
              width: sw * sprite.width / sprite.image.width,
              height: sh * sprite.height / sprite.image.height,
              start: release * (reducedMotion ? 0.1 : 1),
              life: reducedMotion ? random(170, 250) : random(890, 1550),
              dx: reducedMotion ? -random(2, 7) : -random(115, 260),
              dy: reducedMotion ? random(-4, 1) : -40 + patch * 35 + random(-38, 22),
              phase: wake + v * 4 + random(-0.5, 0.5),
              spin: random(3, 10),
              curl: reducedMotion ? 1 : random(7, 25),
              peel: random(0.09, 0.36),
              ash: Math.random() < 0.3 ? '#cab9a7' : '#a196a8',
            })
          }
        }
      }

      const start = performance.now()
      const firstRelease = particles.length ? Math.min(...particles.map(particle => particle.start)) : 0
      particles.forEach(particle => { particle.start += start + handoffDuration - firstRelease })
      let lastReveal = -1
      const draw = (now: number) => {
        // Keep the live rendering until the dust is ready, then blend away
        // differences in text, shadows and decorations instead of flashing.
        // Immediate archive commits remove the DOM cards in this frame. Their
        // replacement must already be opaque; there is no live layer to blend.
        const reveal = retainSources ? Math.min(1, Math.max(0, (now - start) / handoffDuration)) : 1
        if (reveal !== lastReveal) {
          lastReveal = reveal
          // Keep one opaque layer throughout the hand-off. Fading both layers
          // at once reduces their combined coverage to 75% halfway through.
          canvas!.style.opacity = String(Math.min(1, reveal * 2))
          const sourceOpacity = Math.min(1, (1 - reveal) * 2)
          sources.forEach(element => element.style.setProperty('--cleanup-source-opacity', String(sourceOpacity)))
        }
        ctx.clearRect(0, 0, width, height)
        for (const movement of movements.values()) {
          if (!movement.drift) continue
          const point = movement.drift()
          movement.x = point.x * zoom
          movement.y = point.y * zoom
        }
        let live = 0
        for (const particle of particles) {
          const t = Math.max(0, (now - particle.start) / particle.life)
          if (t >= 1) continue
          particles[live++] = particle
          if (t === 0) {
            ctx.globalAlpha = 1
            ctx.drawImage(particle.image, particle.sx, particle.sy, particle.sw, particle.sh, particle.x + particle.movement.x, particle.y + particle.movement.y, particle.width, particle.height)
            continue
          }
          const gust = t * (0.35 + 0.65 * t)
          const curl = Math.sin(t * 8 + particle.phase) - Math.sin(particle.phase)
          const x = particle.x + particle.movement.x + particle.width / 2 + particle.dx * gust
          const y = particle.y + particle.movement.y + particle.height / 2 + particle.dy * t + curl * particle.curl * t
          const shrink = 1 - t * t * (3 - 2 * t) * 0.91
          const w = particle.width * shrink
          const h = particle.height * shrink * (0.7 + 0.3 * Math.cos(t * particle.spin))
          ctx.globalAlpha = 1 - t * t
          ctx.drawImage(particle.image, particle.sx, particle.sy, particle.sw, particle.sh, x - w / 2, y - h / 2, w, h)

          const spread = Math.max(0, t - particle.peel)
          if (spread > 0) {
            const dustSize = Math.max(0.65, Math.min(3, particle.width * 0.36)) * (1 - 0.4 * t)
            ctx.globalAlpha = Math.min(0.8, spread * 6) * (1 - t * t)
            ctx.fillStyle = particle.ash
            ctx.fillRect(x + particle.dx * spread * 0.18, y + particle.curl * spread, dustSize, dustSize)
            ctx.fillRect(x - particle.dx * spread * 0.13, y - particle.curl * spread, dustSize * 0.66, dustSize * 0.9)
          }
        }
        particles.length = live
        if (live) frame = requestAnimationFrame(draw)
        else {
          resolve()
        }
      }
      // Paint before attaching the canvas: no empty frame between DOM and dust.
      draw(start)
      graph.append(canvas)
    }),
  }
}
