export const linkAnimations = [
  { id: 'dash', label: 'Бегущий пунктир' },
  { id: 'comet', label: 'Световой бегунок' },
  { id: 'wave', label: 'Живая нить' },
  { id: 'arrows', label: 'Направляющие стрелки' },
  { id: 'scan', label: 'Сканер' },
  { id: 'helix', label: 'Двойная спираль' },
] as const
export type LinkAnimationKind = typeof linkAnimations[number]['id']
type Point = { x: number; y: number }
export type LinkMotion = { time: number; seed: number; strength?: number }
export function linkAnimationRate(speed: number) {
  return 0.3 + Math.max(1, Math.min(100, Number.isFinite(speed) ? speed : 30)) / 100 * 2.7
}
export function linkCurve(from: Point, to: Point, motion?: LinkMotion) {
  const dx = to.x - from.x, dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  const bend = 0.18 / (1 + length / 360)
  // A fixed random phase and two slow, incommensurate waves give organic
  // breathing without random frame-to-frame jumps or a physics simulation.
  const amplitude = Math.min(48, length * .14) * (motion?.strength ?? 1)
  const drift = motion ? amplitude * (Math.sin(motion.time * 1.05 + motion.seed) * .6
    + Math.sin(motion.time * .62 + motion.seed * 1.73) * .4) : 0
  const control = {
    x: from.x + dx * .52 - dy * bend - dy / Math.max(1, length) * drift,
    y: from.y + dy * .52 + dx * bend + dx / Math.max(1, length) * drift,
  }
  return {
    point(t: number): Point {
      const u = 1 - t
      return { x: u * u * from.x + 2 * u * t * control.x + t * t * to.x, y: u * u * from.y + 2 * u * t * control.y + t * t * to.y }
    },
    angle(t: number) { return Math.atan2(2 * (1 - t) * (control.y - from.y) + 2 * t * (to.y - control.y), 2 * (1 - t) * (control.x - from.x) + 2 * t * (to.x - control.x)) },
    control,
  }
}

export function linkPaintBounds(from: Point, to: Point, motion?: LinkMotion) {
  const control = linkCurve(from, to, motion).control
  const left = Math.floor(Math.min(from.x, to.x, control.x) - 12)
  const top = Math.floor(Math.min(from.y, to.y, control.y) - 12)
  return {
    x: left, y: top,
    width: Math.ceil(Math.max(from.x, to.x, control.x) + 12) - left,
    height: Math.ceil(Math.max(from.y, to.y, control.y) + 12) - top,
  }
}

export function paintLinkAnimation(ctx: CanvasRenderingContext2D, from: Point, to: Point, kind: LinkAnimationKind, time: number, color: string, miniature = false, motion?: LinkMotion) {
  const curve = linkCurve(from, to, motion)
  const path = () => { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(curve.control.x, curve.control.y, to.x, to.y) }
  ctx.save()
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.lineWidth = kind === 'comet' ? 2.4 : 1; ctx.globalAlpha = .25
  path(); ctx.stroke(); ctx.globalAlpha = 1
  if (kind === 'dash') {
    ctx.lineWidth = 2.4; ctx.setLineDash([6, 9]); ctx.lineDashOffset = -time * 38; path(); ctx.stroke(); ctx.setLineDash([])
  } else if (kind === 'comet') {
    const head = time * .43 % 1
    for (let i = 11; i >= 0; i--) {
      const t = (head - i * .009 + 1) % 1, a = curve.point(t), b = curve.point(Math.min(1, t + .012))
      ctx.globalAlpha = (1 - i / 12) * .9; ctx.strokeStyle = i === 0 ? '#ffffff' : color; ctx.lineWidth = 4.8 * (1 - i / 17)
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
  } else if (kind === 'wave') {
    ctx.lineWidth = 2.4; ctx.beginPath()
    for (let i = 0; i <= 36; i++) {
      const t = i / 36, a = curve.point(t), angle = curve.angle(t)
      const wave = Math.sin(t * Math.PI) * Math.sin(t * 12 - time * 4) * (miniature ? 2 : 4.5)
      const x = a.x - Math.sin(angle) * wave, y = a.y + Math.cos(angle) * wave
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
    }
    ctx.stroke()
  } else if (kind === 'scan') {
    const head = time * .28 % 1
    const center = curve.point(head), angle = curve.angle(head)
    const radius = Math.max(12, Math.hypot(to.x - from.x, to.y - from.y) * .19)
    const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius
    const gradient = ctx.createLinearGradient(center.x - dx, center.y - dy, center.x + dx, center.y + dy)
    gradient.addColorStop(0, 'transparent')
    gradient.addColorStop(.3, color)
    gradient.addColorStop(.5, '#ffffff')
    gradient.addColorStop(.7, color)
    gradient.addColorStop(1, 'transparent')
    ctx.strokeStyle = gradient
    ctx.globalAlpha = .9 * Math.min(1, head / .12, (1 - head) / .12)
    ctx.lineWidth = 2.8
    path(); ctx.stroke()
  } else if (kind === 'helix') {
    for (let side = 0; side < 2; side++) {
      ctx.beginPath(); ctx.lineWidth = 1.6; ctx.strokeStyle = side ? '#eee8ff' : color; ctx.globalAlpha = side ? .65 : .9
      for (let i = 0; i <= 48; i++) {
        const t = i / 48, a = curve.point(t), angle = curve.angle(t)
        const bend = Math.sin(t * Math.PI) * Math.sin(t * 22 - time * 3.5 + side * Math.PI) * (miniature ? 2 : 4)
        const x = a.x - Math.sin(angle) * bend, y = a.y + Math.cos(angle) * bend
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
      }
      ctx.stroke()
    }
  } else {
    const count = Math.max(3, Math.min(12, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 35)))
    ctx.lineWidth = 2.4
    for (let i = 0; i < count; i++) {
      const t = ((i + time * 1.45) % count) / count, a = curve.point(t)
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(curve.angle(t)); ctx.globalAlpha = .25 + .75 * Math.sin(Math.PI * t)
      ctx.beginPath(); ctx.moveTo(-4, -3.5); ctx.lineTo(1, 0); ctx.lineTo(-4, 3.5); ctx.stroke(); ctx.restore()
    }
  }
  ctx.globalAlpha = 1; ctx.fillStyle = color
  for (const point of [from, to]) { ctx.beginPath(); ctx.arc(point.x, point.y, miniature ? 2 : 4, 0, Math.PI * 2); ctx.fill() }
  ctx.restore()
}
