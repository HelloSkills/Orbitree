export type CollapseTarget = { id: string; element: HTMLElement }

/** Animate the original subtree in place: moving a clone outside Vue Flow can
 * change layout, SVG sizing and inherited text metrics. Never reparent it. */
export function prepareGravityCollapse(targets: CollapseTarget[], host: HTMLElement) {
  const bounds = host.getBoundingClientRect()
  const animations: Animation[] = []
  const overlays: HTMLElement[] = []
  const items = targets.flatMap(({ id, element }) => {
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height || !element.offsetWidth) return []
    const style = getComputedStyle(element)
    const transform = style.transform === 'none' ? '' : style.transform
    const opacity = style.opacity
    const effect = document.createElement('canvas')
    const radius = Math.max(rect.width, rect.height) * .8 + 30
    const size = radius * 2, density = Math.min(devicePixelRatio || 1, 2)
    effect.width = Math.ceil(size * density); effect.height = Math.ceil(size * density)
    Object.assign(effect.style, { position: 'absolute', left: `${rect.left - bounds.left + rect.width / 2 - radius}px`,
      top: `${rect.top - bounds.top + rect.height / 2 - radius}px`, width: `${size}px`, height: `${size}px`,
      zIndex: '12', pointerEvents: 'none' })
    const ctx = effect.getContext('2d')
    ctx?.scale(density, density)
    const color = getComputedStyle(element).getPropertyValue('--accent').trim() || '#b8a5fc'
    overlays.push(effect)
    return [{ id, element, transform, opacity, effect, ctx, radius, size, color }]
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
        animations.push(item.element.animate([
          { transform: `${item.transform} scale(1)`, opacity: item.opacity },
          { transform: `${item.transform} scale(.001)`, opacity: '0', offset: .8 },
          { transform: `${item.transform} scale(.001)`, opacity: '0' },
        ], { duration: 750, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' }))
      })
      const started = performance.now()
      function tick(now: number) {
        const t = Math.min(1, (now - started) / 750)
        const q = 1 - (1 - Math.min(1, t / .8)) ** 3
        for (const { ctx, radius: r, size, color } of items) {
          if (!ctx) continue
          ctx.clearRect(0, 0, size, size)
          ctx.fillStyle = color; ctx.strokeStyle = color
          for (let i = 0; i < 32; i++) {
            const a = i * 2.39996 + q * 5, d = r * .65 * (1 - q)
            ctx.globalAlpha = Math.sin(Math.PI * q) * .7
            ctx.beginPath(); ctx.arc(r + Math.cos(a) * d, r + Math.sin(a) * d * .6, 1.1, 0, Math.PI * 2); ctx.fill()
          }
          const wave = Math.min(1, Math.max(0, (t - .54) / .46))
          if (wave > 0) {
            ctx.globalAlpha = (1 - wave) * .65; ctx.lineWidth = 1
            ctx.beginPath(); ctx.ellipse(r, r, 4 + wave * r * .8, 2 + wave * r * .28, -.3, 0, Math.PI * 2); ctx.stroke()
            ctx.beginPath(); ctx.arc(r, r, Math.max(.1, 3 * (1 - wave)), 0, Math.PI * 2); ctx.fill()
          }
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
      items.forEach(({ element }) => element.classList.remove('gravity-collapsing'))
      finished?.(); finished = undefined
    },
  }
}
